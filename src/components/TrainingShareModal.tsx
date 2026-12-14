import React, { useRef, useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Share2,
  Download,
  Copy,
  Check,
  X,
  Sparkles,
  Sliders,
  CheckSquare,
  Square,
  Heart,
  Cloud,
  CloudRain,
  CloudSnow,
  Sun,
  CloudSun,
  Thermometer,
  Clock,
  Map as MapIcon,
  Upload,
  Loader2,
  Trash2,
} from 'lucide-react';
import { TrainingSession, TrainingRouteMeta, TrainingWeather } from '../types';
import { parseGpx, resampleRoute, buildRouteMap, haversineM } from '../lib/gpx';
import { parseTcx } from '../lib/tcx';
import { verifyRunnerSecurityKey } from '../lib/security';

// ─────────────────────────────────────────────────────────────────────────────
// 공유 카드 렌더러 (Canvas 2D) — RuNN.M
//   · 1080px 폭 기준. 폰에서 축소해 봐도 크고 또렷하게 (큰 제목 · 큰 숫자)
//   · 헤더: RuNN.M + 날짜 · 날씨 아이콘 · 기온 / 그 아래 큰 훈련 제목
//   · 몸통: 지도를 넓게 깔고, 좌측 하단에 데이터 3행
//       (거리 히어로 → 시간·페이스 → 평균심박·러닝화)
//   · 테마: editorial(오프화이트 페이퍼·오렌지) / street(매트 차콜·애시드 라임)
// ─────────────────────────────────────────────────────────────────────────────

// 한글 텍스트는 Gmarket Sans (지마켓 산스) — index.html @font-face + FontFace API 로 확실히 로드한다.
const SHARE_FONT_KR = 'GmarketSans';
const GMARKET_WOFF2_SOURCES: { weight: '500' | '700'; url: string }[] = [
  {
    weight: '500',
    url: 'https://cdn.jsdelivr.net/gh/fonts-archive/GmarketSans/GmarketSansMedium.woff2',
  },
  {
    weight: '700',
    url: 'https://cdn.jsdelivr.net/gh/fonts-archive/GmarketSans/GmarketSansBold.woff2',
  },
];
const FONT_KR =
  "'GmarketSans','Gmarket Sans','Pretendard','IBM Plex Sans KR',-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif";
const FONT_DISPLAY = "'Archivo','GmarketSans','Helvetica Neue',Arial,sans-serif";
const FONT_NUM =
  "'Barlow Condensed','Archivo','GmarketSans','Pretendard','IBM Plex Sans KR','Helvetica Neue',Arial,sans-serif";

const registeredGmarketWeights = new Set<string>();
let shareCardFontsInFlight: Promise<boolean> | null = null;

/**
 * Canvas 는 폰트가 로드되기 전에 그리면 시스템 고딕으로 굳어 버린다.
 * FontFace API 로 GmarketSans 500/700 woff2 를 직접 로드해 document.fonts 에 등록하고,
 * 실패해도 카드 생성은 계속되도록 try/catch 로 감싼다.
 */
async function ensureShareCardFonts(): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) return false;
  if (shareCardFontsInFlight) return shareCardFontsInFlight;

  const task = (async () => {
    const sample = '거리 시간 페이스 평균심박 러닝화 회복런 월화수목금토일';
    try {
      if (typeof FontFace !== 'undefined') {
        await Promise.all(
          GMARKET_WOFF2_SOURCES.map(async ({ weight, url }) => {
            if (registeredGmarketWeights.has(weight)) return;
            try {
              const face = new FontFace(
                SHARE_FONT_KR,
                `url('${url}') format('woff2')`,
                { weight, style: 'normal' }
              );
              const loaded = await face.load();
              document.fonts.add(loaded);
              registeredGmarketWeights.add(weight);
            } catch {
              // 네트워크/CORS 실패 시에도 @font-face 및 폴백으로 카드 생성을 계속한다
            }
          })
        );
      }

      await Promise.all([
        document.fonts.load(`500 24px "${SHARE_FONT_KR}"`, sample).catch(() => [] as FontFace[]),
        document.fonts.load(`700 48px "${SHARE_FONT_KR}"`, sample).catch(() => [] as FontFace[]),
      ]);
      await document.fonts.ready;

      const boldReady = document.fonts.check(`700 48px "${SHARE_FONT_KR}"`, sample);
      const mediumReady = document.fonts.check(`500 24px "${SHARE_FONT_KR}"`, sample);
      return boldReady && mediumReady;
    } catch {
      return false;
    } finally {
      shareCardFontsInFlight = null;
    }
  })();

  shareCardFontsInFlight = task;
  return task;
}

const ED = {
  paper: '#F6F4EF',
  ink: '#141414',
  inkSoft: '#46423B',
  muted: '#8B8578',
  hair: '#DEDAD0',
  accent: '#FF4D1C',
};

const ST = {
  bg: '#111214',
  ink: '#F4F4F0',
  muted: '#8B9099',
  hair: '#26292D',
  acid: '#D4FF00',
};

interface ShareRouteData {
  /** 지도 배경 이미지 (그레이스케일 data URL) */
  mapUrl?: string;
  /** 패널 안 정규화 좌표 (0~1) */
  pts: { x: number; y: number }[];
  kmMarks: { x: number; y: number; km: number }[];
  start: { x: number; y: number };
  finish: { x: number; y: number };
  looped: boolean;
  /** 코스 폭(동서) 실거리 m */
  widthM: number;
  elev?: number[];
  eleMin: number;
  eleMax: number;
  gainM: number;
  attribution: string;
  distanceKm: number;
  points: number;
}

interface ShareStat {
  label: string;
  value: string;
  unit: string;
  /** 숫자가 아닌 텍스트(러닝화 이름 등) — 작은 글씨·본문 폰트로 */
  text?: boolean;
}

interface ShareCardData {
  title: string;
  /** 2026.12.05 토 */
  dateMeta: string;
  /** 시작 시각 09:15 (Asia/Seoul) */
  startTime?: string;
  weather: TrainingWeather | null;
  temperatureC: number | null;
  /** 첫 줄 히어로 지표 (거리) — 다른 지표보다 확연히 크게 */
  hero: ShareStat;
  /** 그 아래 2열 한 줄씩 쌓는 지표 (시간·페이스 / 평균심박·러닝화) */
  rows: ShareStat[][];
  route?: ShareRouteData;
  /** JOYFUL RUN 크루 로고 스탬프 */
  showLogo: boolean;
}
interface CardPalette {
  dark: boolean;
  bg: string;
  ink: string;
  inkSoft: string;
  muted: string;
  hair: string;
  accent: string;
  accentSoft: string;
  mapStroke: string;
  mapCasing: string;
  mapWash: string;
  mapBase: string;
  track: string;
}

const ED_PALETTE: CardPalette = {
  dark: false,
  bg: ED.paper,
  ink: ED.ink,
  inkSoft: ED.inkSoft,
  muted: ED.muted,
  hair: ED.hair,
  accent: ED.accent,
  accentSoft: 'rgba(255,77,28,0.14)',
  mapStroke: ED.accent,
  mapCasing: 'rgba(255,255,255,0.95)',
  mapWash: 'rgba(246,244,239,0.66)',
  mapBase: '#EFECE3',
  track: 'rgba(20,20,20,0.10)',
};

const ST_PALETTE: CardPalette = {
  dark: true,
  bg: ST.bg,
  ink: ST.ink,
  inkSoft: '#C7CAC4',
  muted: ST.muted,
  hair: ST.hair,
  accent: ST.acid,
  accentSoft: 'rgba(212,255,0,0.14)',
  mapStroke: ST.acid,
  mapCasing: 'rgba(17,18,20,0.9)',
  mapWash: 'rgba(17,18,20,0.72)',
  mapBase: '#15171A',
  track: 'rgba(255,255,255,0.10)',
};

function mercY(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}

function setFont(
  ctx: CanvasRenderingContext2D,
  weight: string | number,
  size: number,
  family: string,
  letterSpacing = 0
): void {
  ctx.font = `${weight} ${size}px ${family}`;
  try {
    ctx.letterSpacing = `${letterSpacing}px`;
  } catch {
    /* letterSpacing unsupported — ignore */
  }
}

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  size: number,
  weight: string | number,
  family: string,
  letterSpacing = 0,
  minSize = 12
): number {
  let s = size;
  setFont(ctx, weight, s, family, letterSpacing);
  while (s > minSize && ctx.measureText(text).width > maxW) {
    s -= 1;
    setFont(ctx, weight, s, family, letterSpacing);
  }
  return s;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxLines: number
): string[] {
  const src = text.replace(/\s+/g, ' ').trim();
  if (!src) return [];
  const lines: string[] = [];
  let rest = src;
  while (rest && lines.length < maxLines) {
    let cut = rest.length;
    while (cut > 0 && ctx.measureText(rest.slice(0, cut)).width > maxW) cut -= 1;
    if (cut <= 0) break;
    if (cut < rest.length) {
      const spaceIdx = rest.lastIndexOf(' ', cut);
      if (spaceIdx > cut * 0.55) cut = spaceIdx;
    }
    let line = rest.slice(0, cut).trim();
    rest = rest.slice(cut).trim();
    if (rest && lines.length === maxLines - 1) line = `${line.replace(/[,\s]+$/, '')}…`;
    if (line) lines.push(line);
  }
  return lines;
}

function hairline(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color: string,
  width = 1
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y + 0.5);
  ctx.lineTo(x2, y + 0.5);
  ctx.stroke();
  ctx.restore();
}

function rrPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

// Deterministic fine grain so every export looks identical
function grain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: string,
  alpha: number
): void {
  let seed = 20261205;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  const count = Math.round((w * h) / 900);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const s = rnd() < 0.75 ? 1 : 1.5;
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * 스트릿 크루 테마용 반전 로고 오프스크린 캔버스 생성 (로고 로드 후 1회만 호출하여 캐시).
 * 알파(가장자리 안티앨리어싱)는 그대로 유지하고,
 * 어두운 브러시 픽셀은 #FFFFFF, 밝은 JOYFUL RUN 글씨 픽셀은 ST.bg(#111214)로 변환한다.
 */
function createInvertedStreetLogo(logoImg: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const w = logoImg.naturalWidth;
  const h = logoImg.naturalHeight;
  if (w <= 0 || h <= 0) return null;

  const offscreen = document.createElement('canvas');
  offscreen.width = w;
  offscreen.height = h;
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) return null;

  try {
    offCtx.drawImage(logoImg, 0, 0, w, h);
    const imgData = offCtx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const [bgR, bgG, bgB] = hexToRgbTuple(ST.bg);

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // 어두운 픽셀(브러시) -> 0(#FFFFFF), 밝은 픽셀(글씨) -> 1(ST.bg #111214), 경계는 부드럽게 보간
      const t = clampNum((lum - 16) / 223, 0, 1);
      data[i] = Math.round(255 + (bgR - 255) * t);
      data[i + 1] = Math.round(255 + (bgG - 255) * t);
      data[i + 2] = Math.round(255 + (bgB - 255) * t);
    }

    offCtx.putImageData(imgData, 0, 0);
    return offscreen;
  } catch {
    return null;
  }
}

/** 코스 — 라벨 없이 선과 점만 (카드처럼 깔끔하게) */
function drawRouteOn(
  ctx: CanvasRenderingContext2D,
  map: (p: { x: number; y: number }) => { x: number; y: number },
  route: ShareRouteData,
  P: CardPalette,
  unit: number
): void {
  const pts = route.pts.map(map);
  if (pts.length < 2) return;

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  };

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  trace();
  ctx.strokeStyle = P.mapCasing;
  ctx.lineWidth = 9.5 * unit;
  ctx.stroke();

  trace();
  ctx.strokeStyle = P.accent;
  ctx.lineWidth = 5.6 * unit;
  ctx.stroke();

  // 1km 마커
  route.kmMarks.forEach((m) => {
    const p = map(m);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.6 * unit, 0, Math.PI * 2);
    ctx.fillStyle = P.dark ? P.accent : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.9 * unit;
    ctx.strokeStyle = P.accent;
    ctx.stroke();
  });

  // 출발 / 도착 (원형 핀만)
  const start = map(route.start);
  ctx.beginPath();
  ctx.arc(start.x, start.y, 9 * unit, 0, Math.PI * 2);
  ctx.fillStyle = P.accent;
  ctx.fill();
  ctx.lineWidth = 3.4 * unit;
  ctx.strokeStyle = P.dark ? '#111214' : '#FFFFFF';
  ctx.stroke();

  if (!route.looped) {
    const fin = map(route.finish);
    ctx.beginPath();
    ctx.arc(fin.x, fin.y, 9 * unit, 0, Math.PI * 2);
    ctx.fillStyle = P.dark ? P.bg : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 4 * unit;
    ctx.strokeStyle = P.accent;
    ctx.stroke();
  }

  ctx.restore();
}

/** 지도 타일이 없을 때의 조용한 바탕 — 가민처럼 은은한 등고선 + 격자 */
function drawContourFallback(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  scale: number,
  P: CardPalette
): void {
  ctx.save();
  ctx.fillStyle = P.mapBase;
  ctx.fillRect(0, 0, W, H);

  // 등고선 (완만하게 일그러진 동심 타원)
  const cx = W * 0.62;
  const cy = H * 0.3;
  const rx = W * 0.66;
  const ry = H * 0.52;
  const rings = 18;
  for (let i = 0; i < rings; i++) {
    const r = 0.06 + i * 0.055;
    const phase = i * 0.7;
    ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.06; a += 0.07) {
      const wob =
        1 +
        0.085 * Math.sin(a * 3 + phase) +
        0.045 * Math.sin(a * 5 - phase * 1.7) +
        0.06 * Math.cos(a * 2 + i * 0.3);
      const x = cx + Math.cos(a) * rx * r * wob;
      const y = cy + Math.sin(a) * ry * r * wob;
      if (a === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = P.dark ? 'rgba(255,255,255,0.075)' : 'rgba(20,20,20,0.075)';
    ctx.lineWidth = Math.max(1, 1.1 * scale);
    ctx.stroke();
  }

  // 미세 격자
  ctx.strokeStyle = P.dark ? 'rgba(255,255,255,0.04)' : 'rgba(20,20,20,0.04)';
  ctx.lineWidth = 1;
  const step = Math.round(90 * scale);
  for (let gx = step; gx < W; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx + 0.5, 0);
    ctx.lineTo(gx + 0.5, H);
    ctx.stroke();
  }
  for (let gy = step; gy < H; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy + 0.5);
    ctx.lineTo(W, gy + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 가민 공유 이미지식 지도 배경 — 카드 전체를 지도로 채우고,
 * 코스는 정보 스택 위 stage 영역에 앉힌다. (지도는 cover 배율로 그려 빈 곳이 없게)
 */
function drawMapBackground(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  stage: { x: number; y: number; w: number; h: number },
  route: ShareRouteData | undefined,
  P: CardPalette,
  mapImg: HTMLImageElement | null,
  scale: number
): void {
  const hasImg = !!mapImg && mapImg.naturalWidth > 0;

  if (!route) {
    drawContourFallback(ctx, W, H, scale, P);
    return;
  }

  // 코스가 차지하는 이미지 내 영역 (0~1)
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  route.pts.forEach((p) => {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  });
  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    maxX = 1;
    minY = 0;
    maxY = 1;
  }

  if (!hasImg || !mapImg) {
    // 지도 타일이 없을 때: 등고선 바탕 위에 코스만
    drawContourFallback(ctx, W, H, scale, P);
    const s = Math.min(
      (stage.w * 0.96) / Math.max(1, (maxX - minX) * 1000),
      (stage.h * 0.96) / Math.max(1, (maxY - minY) * 1000)
    );
    const ox = stage.x + stage.w / 2 - ((minX + maxX) / 2) * 1000 * s;
    const oy = stage.y + stage.h / 2 - ((minY + maxY) / 2) * 1000 * s;
    const mapPt = (p: { x: number; y: number }) => ({ x: ox + p.x * 1000 * s, y: oy + p.y * 1000 * s });
    drawRouteOn(ctx, mapPt, route, P, clampNum((1000 * s) / 1100, 0.95, 1.9));
    return;
  }

  const iw = mapImg.naturalWidth;
  const ih = mapImg.naturalHeight;

  // cover 배율 (지도가 카드 밖으로 나가는 만큼 여유)
  const cov = Math.max(W / iw, H / ih);
  const dw = iw * cov;
  const dh = ih * cov;

  // 코스 중심이 정보 스택 위 stage 한가운데 오도록 옮기고, 빈 곳이 생기지 않게 클램프
  const targetCx = stage.x + stage.w / 2;
  const targetCy = stage.y + stage.h / 2;
  let ox = targetCx - ((minX + maxX) / 2) * dw;
  let oy = targetCy - ((minY + maxY) / 2) * dh;
  ox = Math.min(0, Math.max(W - dw, ox));
  oy = Math.min(0, Math.max(H - dh, oy));

  ctx.drawImage(mapImg, ox, oy, dw, dh);

  const mapPt = (p: { x: number; y: number }) => ({ x: ox + p.x * dw, y: oy + p.y * dh });
  drawRouteOn(ctx, mapPt, route, P, clampNum(dw / 1100, 0.78, 1.9));
}

/** 날씨 아이콘 — 선 없이 단순한 도형 (맑음/구름조금/흐림/비/눈) */
function drawWeatherIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  kind: TrainingWeather,
  P: CardPalette
): void {
  const s = size;
  const ink = P.ink;
  const acc = P.accent;

  const cloud = (oy: number, cs: number) => {
    const cw = 0.86 * cs;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(cx - 0.21 * cs, cy + oy + 0.055 * cs, 0.185 * cs, 0, Math.PI * 2);
    ctx.arc(cx + 0.02 * cs, cy + oy - 0.07 * cs, 0.255 * cs, 0, Math.PI * 2);
    ctx.arc(cx + 0.25 * cs, cy + oy + 0.06 * cs, 0.18 * cs, 0, Math.PI * 2);
    ctx.fill();
    rrPath(ctx, cx - cw / 2, cy + oy + 0.01 * cs, cw, 0.2 * cs, 0.1 * cs);
    ctx.fill();
  };

  const sun = (sx: number, sy: number, r: number, rays: boolean) => {
    ctx.fillStyle = acc;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    if (!rays) return;
    ctx.strokeStyle = acc;
    ctx.lineWidth = 0.075 * s;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * r * 1.45, sy + Math.sin(a) * r * 1.45);
      ctx.lineTo(sx + Math.cos(a) * r * 1.95, sy + Math.sin(a) * r * 1.95);
      ctx.stroke();
    }
  };

  ctx.save();
  if (kind === 'sunny') {
    sun(cx, cy, 0.24 * s, true);
  } else if (kind === 'partly_cloudy') {
    sun(cx - 0.17 * s, cy - 0.15 * s, 0.17 * s, true);
    cloud(0.12 * s, 0.94 * s);
  } else if (kind === 'cloudy') {
    cloud(0.02 * s, 1.0 * s);
  } else if (kind === 'rain') {
    cloud(-0.09 * s, 0.95 * s);
    ctx.strokeStyle = acc;
    ctx.lineWidth = 0.075 * s;
    ctx.lineCap = 'round';
    [-0.17, 0.0, 0.17].forEach((ox) => {
      ctx.beginPath();
      ctx.moveTo(cx + ox * s + 0.02 * s, cy + 0.25 * s);
      ctx.lineTo(cx + ox * s - 0.03 * s, cy + 0.42 * s);
      ctx.stroke();
    });
  } else if (kind === 'snow') {
    cloud(-0.09 * s, 0.95 * s);
    ctx.fillStyle = acc;
    [-0.17, 0.0, 0.17].forEach((ox) => {
      ctx.beginPath();
      ctx.arc(cx + ox * s, cy + 0.33 * s, 0.045 * s, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}

/** 공유 카드 렌더러 — 가민 공유 이미지 스타일 (지도 풀배경 + 한쪽 세로 정렬 지표) */
function renderShareCard(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  baseH: number,
  d: ShareCardData,
  format: ShareFormat,
  theme: 'editorial' | 'street',
  mapImg: HTMLImageElement | null,
  logoImg: HTMLImageElement | null,
  streetLogoCanvas: HTMLCanvasElement | null = null
): void {
  const street = theme === 'street';
  const P = street ? ST_PALETTE : ED_PALETTE;
  const compact = format === 'square';
  const scale = compact ? 0.8 : format === 'portrait' ? 1 : 1.03;
  const pad = Math.round(74 * scale);
  const bottomPad = Math.round(60 * scale);
  const avail = width - pad * 2;
  // 데이터 블록은 좌측 하단, JOYFUL RUN 로고(우측 하단)와 부딪히지 않게 폭을 줄인다
  const logoStampW = Math.round(258 * scale);
  const logoStampGap = Math.round(34 * scale);
  const infoW = width - pad * 2 - logoStampW - logoStampGap;

  // ── 타입 크기
  const brandSize = Math.round(56 * scale);
  const metaSize = Math.round(29 * scale);
  const tempSize = Math.round(40 * scale);
  const iconSize = Math.round(44 * scale);
  const titleSize = Math.round(82 * scale);
  // 거리 히어로는 고정 크기 — 카드에서 가장 큰 숫자
  const heroValue = Math.round(168 * scale);
  const heroLabel = Math.round(27 * scale);
  const heroUnitRatio = 0.32;
  let rowValue = Math.round(56 * scale);
  let rowLabel = Math.round(23 * scale);
  let textValue = Math.round(36 * scale);
  const sepGap = Math.round(20 * scale);
  let blockGap = Math.round(26 * scale);

  // ── 제목
  const titleFit = fitFont(ctx, d.title, avail, titleSize, 700, FONT_KR, -2 * scale, 40);
  setFont(ctx, 700, titleFit, FONT_KR, -2 * scale);
  const titleLines =
    ctx.measureText(d.title).width > avail ? wrapLines(ctx, d.title, avail, 2) : [d.title];
  const titleLineH = Math.round(titleFit * 1.12);
  const titleH = titleLines.length * titleLineH;

  const brandTop = Math.round(pad * 0.92);
  const brandCenter = brandTop + Math.round(brandSize * 0.54);
  const titleTop = brandTop + brandSize + Math.round(26 * scale);
  const metaTop = titleTop + titleH + Math.round(10 * scale);
  const headerEnd = metaTop + Math.round(metaSize * 1.6);

  // ── 데이터 블록: 1행 거리(히어로) / 2행 시간·페이스 / 3행 평균심박·러닝화
  const dataRows = d.rows.filter((r) => r.length > 0);
  const rowAscent = (r: ShareStat[]) =>
    Math.max(...r.map((m) => Math.round((m.text ? textValue : rowValue) * 0.8)));
  const blockHeight = (ascent: number) =>
    sepGap + ascent + Math.round(rowLabel * 1.4) + blockGap;
  const stackHeight = () =>
    blockHeight(Math.round(heroValue * 0.8)) +
    dataRows.reduce((a, r) => a + blockHeight(rowAscent(r)), 0);

  const minStage = Math.round(300 * scale);
  for (let i = 0; i < 16; i++) {
    if (headerEnd + minStage + stackHeight() + bottomPad <= baseH) break;
    rowValue = Math.round(rowValue * 0.94);
    textValue = Math.round(textValue * 0.95);
    rowLabel = Math.max(Math.round(16 * scale), Math.round(rowLabel * 0.97));
    blockGap = Math.max(Math.round(10 * scale), Math.round(blockGap * 0.9));
  }

  const stackH = stackHeight();
  const H = Math.max(baseH, headerEnd + minStage + stackH + bottomPad);
  canvas.width = width;
  canvas.height = H;

  const stackTop = H - bottomPad - stackH;
  const stageTop = headerEnd + Math.round(16 * scale);
  const stageBottom = stackTop - Math.round(24 * scale);

  // ── 배경 (지도)
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = P.bg;
  ctx.fillRect(0, 0, width, H);

  drawMapBackground(
    ctx,
    width,
    H,
    {
      x: Math.round(pad * 0.4),
      y: stageTop,
      w: width - Math.round(pad * 0.8),
      h: Math.max(Math.round(150 * scale), stageBottom - stageTop),
    },
    d.route,
    P,
    mapImg,
    scale
  );

  // ── 스크림 (헤더 · 지표 가독성)
  if (!street) {
    // 종이 카드의 따뜻한 톤으로 지도를 살짝 눌러 준다
    ctx.fillStyle = hexToRgba(P.bg, 0.16);
    ctx.fillRect(0, 0, width, H);
  }
  const topScrimH = headerEnd + Math.round(64 * scale);
  const topG = ctx.createLinearGradient(0, 0, 0, topScrimH);
  topG.addColorStop(0, hexToRgba(P.bg, street ? 0.86 : 0.9));
  topG.addColorStop(0.55, hexToRgba(P.bg, street ? 0.45 : 0.5));
  topG.addColorStop(1, hexToRgba(P.bg, 0));
  ctx.fillStyle = topG;
  ctx.fillRect(0, 0, width, topScrimH);

  const stackScrimTop = Math.max(topScrimH, stackTop - Math.round(150 * scale));
  const botG = ctx.createLinearGradient(0, stackScrimTop, 0, H);
  botG.addColorStop(0, hexToRgba(P.bg, 0));
  botG.addColorStop(0.35, hexToRgba(P.bg, street ? 0.72 : 0.8));
  botG.addColorStop(1, hexToRgba(P.bg, street ? 0.92 : 0.95));
  ctx.fillStyle = botG;
  ctx.fillRect(0, stackScrimTop, width, H - stackScrimTop);

  const leftG = ctx.createLinearGradient(0, 0, width * 0.62, 0);
  leftG.addColorStop(0, hexToRgba(P.bg, street ? 0.34 : 0.22));
  leftG.addColorStop(1, hexToRgba(P.bg, 0));
  ctx.fillStyle = leftG;
  ctx.fillRect(0, 0, width * 0.62, H);

  if (!street) grain(ctx, width, H, '#3B3226', 0.04);

  // ── 헤더 : RuNN.M · 날씨 · 기온
  setFont(ctx, 800, brandSize, FONT_DISPLAY, -1.4 * scale);
  let wx = pad;
  ([['RuNN', P.ink], ['.', P.accent], ['M', P.ink]] as [string, string][]).forEach(([t, c]) => {
    ctx.fillStyle = c;
    ctx.fillText(t, wx, brandCenter);
    wx += ctx.measureText(t).width;
  });

  let rx = width - pad;
  if (d.temperatureC !== null) {
    const tempText = `${Math.round(d.temperatureC)}°C`;
    setFont(ctx, 700, tempSize, FONT_DISPLAY, -0.4 * scale);
    ctx.fillStyle = P.ink;
    ctx.textAlign = 'right';
    ctx.fillText(tempText, rx, brandCenter);
    rx -= ctx.measureText(tempText).width + Math.round(14 * scale);
  }
  if (d.weather) {
    drawWeatherIcon(
      ctx,
      rx - iconSize * 0.5,
      brandCenter - Math.round(metaSize * 0.32),
      iconSize,
      d.weather,
      P
    );
  }
  ctx.textAlign = 'left';

  // ── 제목
  setFont(ctx, 700, titleFit, FONT_KR, -2 * scale);
  ctx.fillStyle = P.ink;
  const titleBase = titleTop + Math.round(titleLineH * 0.8);
  titleLines.forEach((ln, i) => ctx.fillText(ln, pad, titleBase + i * titleLineH));

  // ── 날짜 · 시작 시각 (한글 요일이 GmarketSans Bold 700 으로 매칭되도록 700 요청)
  const meta = d.startTime ? `${d.dateMeta} · ${d.startTime}` : d.dateMeta;
  setFont(ctx, 700, metaSize, FONT_DISPLAY, 0.6 * scale);
  ctx.fillStyle = P.inkSoft;
  ctx.fillText(meta, pad, metaTop + Math.round(metaSize * 0.95));

  // ── 데이터 블록 (지도 위 좌측 하단): 거리 히어로 → 시간·페이스 → 평균심박·러닝화
  const colW = infoW / 2;

  const hairline = (yy: number) => {
    ctx.save();
    ctx.strokeStyle = street ? 'rgba(255,255,255,0.22)' : hexToRgba(P.ink, 0.16);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, yy + 0.5);
    ctx.lineTo(pad + infoW, yy + 0.5);
    ctx.stroke();
    ctx.restore();
  };

  const drawStat = (m: ShareStat, x: number, top: number, valueSize: number, labelSize: number) => {
    const valueBase = top + Math.round(valueSize * 0.8);
    const maxW = Math.round(colW - 18 * scale);
    if (m.text) {
      const fit = fitFont(ctx, m.value, maxW, valueSize, 700, FONT_KR, -0.4 * scale, 18);
      setFont(ctx, 700, fit, FONT_KR, -0.4 * scale);
      ctx.fillStyle = P.ink;
      ctx.fillText(m.value, x, valueBase);
    } else {
      setFont(ctx, 800, valueSize, FONT_NUM, -0.6 * scale);
      ctx.fillStyle = P.ink;
      ctx.fillText(m.value, x, valueBase);
      if (m.unit) {
        const vw = ctx.measureText(m.value).width;
        setFont(ctx, 500, Math.round(valueSize * (valueSize > 100 ? heroUnitRatio : 0.42)), FONT_KR, 0);
        ctx.fillStyle = P.muted;
        ctx.fillText(m.unit, x + vw + Math.round(8 * scale), valueBase);
      }
    }

    // 라벨 (Gmarket Sans Medium — 600 은 없어 700 으로 굵어지므로 500 사용)
    setFont(ctx, 500, labelSize, FONT_KR, 0.8 * scale);
    ctx.fillStyle = P.muted;
    ctx.fillText(m.label, x, valueBase + Math.round(labelSize * 1.4));
  };

  let y = stackTop;
  hairline(y);
  drawStat(d.hero, pad, y + sepGap, heroValue, heroLabel);
  y += blockHeight(Math.round(heroValue * 0.8));

  dataRows.forEach((r) => {
    hairline(y);
    r.forEach((m, ci) => {
      drawStat(
        m,
        pad + ci * colW,
        y + sepGap,
        m.text ? textValue : rowValue,
        rowLabel
      );
    });
    y += blockHeight(rowAscent(r));
  });

  // ── JOYFUL RUN 크루 로고 (지도 위 우측 하단 스탬프)
  const hasLogo = d.showLogo && !!logoImg && logoImg.naturalWidth > 0;
  let logoH = 0;
  if (hasLogo && logoImg) {
    const logoW = logoStampW;
    logoH = Math.round((logoImg.naturalHeight / logoImg.naturalWidth) * logoW);
    // 좌측 데이터 블록과 균형: 로고 세로 중앙을 데이터 스택의 중앙~살짝 아래(55%)에 두고,
    // 바닥에 처지지 않도록 아래 여백을 남긴다. (1:1 · 9:13 · 9:16 공통)
    const logoCenterY = stackTop + stackH * 0.55;
    const logoTop = Math.round(
      clampNum(logoCenterY - logoH / 2, headerEnd, H - bottomPad - logoH)
    );
    const logoSource: CanvasImageSource =
      street && streetLogoCanvas ? streetLogoCanvas : logoImg;
    ctx.save();
    ctx.globalAlpha = street ? 1 : 0.92;
    ctx.drawImage(logoSource, width - pad - logoW, logoTop, logoW, logoH);
    ctx.restore();
  }

  // ── 지도 출처 (지표 위, 오른쪽 정렬)
  if (d.route?.mapUrl) {
    setFont(ctx, 500, Math.round(14 * scale), FONT_KR, 0);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.globalAlpha = 0.75;
    ctx.fillText(d.route.attribution, pad + infoW, stackTop - Math.round(14 * scale));
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

interface TrainingShareModalProps {
  session: TrainingSession;
  vdot?: number;
  runnerTierName?: string;
  /** GPS 코스 등 세션 필드 저장 (없으면 화면에만 반영) */
  onUpdateSession?: (updates: Partial<TrainingSession>) => Promise<void> | void;
  onClose: () => void;
}

export type ShareFormat = 'square' | 'portrait' | 'story';
export type LapDisplayMode = 'all' | 'first5' | 'none';

export const TrainingShareModal: React.FC<TrainingShareModalProps> = ({
  session,
  onUpdateSession,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [theme, setTheme] = useState<'editorial' | 'street'>('editorial');
  // 모바일 세로형(9:13)을 기본값으로 — 폰에서 한 화면에 들어오는 비율
  const [format, setFormat] = useState<ShareFormat>('portrait'); // portrait (1080x1560), square (1080x1080), story (1080x1920)
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [shareSupported, setShareSupported] = useState(false);
  // Gmarket Sans 로드 완료 및 document.fonts.ready 이후 반드시 카드를 다시 그린다
  const [fontRevision, setFontRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    ensureShareCardFonts().then(() => {
      if (alive) setFontRevision((n) => n + 1);
    });
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (alive) setFontRevision((n) => n + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  // 날씨 · 기온 (공유 카드 헤더) — 세션에 저장된 값을 불러오고, 고르면 세션에 저장
  const [weather, setWeather] = useState<TrainingWeather | null>(
    session.weather ?? null
  );
  const [temperature, setTemperature] = useState<string>(
    typeof session.temperatureC === 'number' ? String(session.temperatureC) : ''
  );
  const [weatherMsg, setWeatherMsg] = useState('');

  // 시작 시각 (공유 카드 헤더) — GPX/가민 기록에서 자동으로 들어오고, 직접 고칠 수 있다
  const [startTime, setStartTime] = useState<string>(session.startTime ?? '');
  const [timeMsg, setTimeMsg] = useState('');

  const saveStartTime = async (next: string) => {
    const value = next.trim();
    setStartTime(value);
    if (onUpdateSession) {
      try {
        await onUpdateSession({ startTime: value === '' ? undefined : value });
        setTimeMsg('세션에 저장했습니다.');
      } catch {
        setTimeMsg('이 화면에는 반영했지만 저장은 실패했습니다.');
      }
      setTimeout(() => setTimeMsg(''), 2400);
    }
  };

  // JOYFUL RUN 크루 로고 (기본 ON) — public/joyful-run-logo.png (배경 투명)
  const [showLogo, setShowLogo] = useState(true);
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive) setLogoImg(img);
    };
    img.onerror = () => {
      if (alive) setLogoImg(null);
    };
    img.src = '/joyful-run-logo.png';
    return () => {
      alive = false;
    };
  }, []);

  // 스트릿 크루 테마용 반전 로고 캐시 (로고 로드 후 1회 생성)
  const streetLogoCanvas = useMemo(
    () => (logoImg ? createInvertedStreetLogo(logoImg) : null),
    [logoImg]
  );

  const saveWeather = async (
    nextWeather: TrainingWeather | null,
    nextTemp: string
  ) => {
    const parsedTemp = nextTemp.trim() === '' ? null : Number(nextTemp);
    const temperatureC =
      parsedTemp !== null && Number.isFinite(parsedTemp) ? Math.round(parsedTemp) : undefined;
    setWeather(nextWeather);
    setTemperature(temperatureC === undefined ? '' : String(temperatureC));
    if (onUpdateSession) {
      try {
        await onUpdateSession({ weather: nextWeather ?? undefined, temperatureC });
        setWeatherMsg('세션에 저장했습니다.');
      } catch {
        setWeatherMsg('이 화면에는 반영했지만 저장은 실패했습니다.');
      }
      setTimeout(() => setWeatherMsg(''), 2400);
    }
  };

  // GPS 코스 (GPX) — 세션에 저장된 경로를 불러오고, 새 파일을 붙일 수 있다
  const [routeData, setRouteData] = useState<{
    route?: number[];
    elevation?: number[];
    meta?: TrainingRouteMeta;
  }>({
    route: session.route,
    elevation: session.routeElevation,
    meta: session.routeMeta,
  });
  const [mapImg, setMapImg] = useState<HTMLImageElement | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [routeMsg, setRouteMsg] = useState('');

  useEffect(() => {
    const url = routeData.meta?.mapUrl;
    if (!url) {
      setMapImg(null);
      return;
    }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive) setMapImg(img);
    };
    img.onerror = () => {
      if (alive) setMapImg(null);
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [routeData.meta?.mapUrl]);

  // Clean training title by removing duplicate/redundant distance in parenthesis like (10.05km) or (10km)
  const cleanTitle = useMemo(() => {
    return session.title
      .replace(/\(\s*[\d.]+\s*(?:km|k|m)?\s*\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || session.title;
  }, [session.title]);

  // 보조 지표 선택 (거리·시간·페이스는 카드의 핵심이라 항상 포함)
  const [selectedMetrics, setSelectedMetrics] = useState({
    hr: true, // 평균심박
    shoe: !!session.shoeName, // 착용 러닝화
  });

  const toggleMetric = (key: keyof typeof selectedMetrics) => {
    setSelectedMetrics((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleGpxFile = async (file: File) => {
    setRouteMsg('');
    setMapLoading(true);
    try {
      const allowed = await verifyRunnerSecurityKey('GPS 코스 저장');
      if (!allowed) return;
      const text = await file.text();
      const isTcx =
        file.name.toLowerCase().endsWith('.tcx') || text.includes('<TrainingCenterDatabase');
      const idMatch = /activity[_-]?(\d{5,})/i.exec(file.name);

      let flatRoute: number[];
      let elevation: number[];
      let meta: TrainingRouteMeta;
      let fileStartTime: string | undefined;
      let map: Awaited<ReturnType<typeof buildRouteMap>>;

      if (isTcx) {
        const parsedTcx = parseTcx(text);
        const pairPoints: [number, number][] = [];
        for (let i = 0; i + 1 < parsedTcx.route.length; i += 2) {
          pairPoints.push([parsedTcx.route[i], parsedTcx.route[i + 1]]);
        }
        map = await buildRouteMap(pairPoints);
        flatRoute = parsedTcx.route;
        elevation = parsedTcx.routeElevation;
        fileStartTime = parsedTcx.startTime;
        meta = {
          ...parsedTcx.routeMeta,
          source: 'tcx',
          activityId: idMatch ? idMatch[1] : undefined,
          name: parsedTcx.title,
          distanceKm: parsedTcx.totalDistanceKm,
          mapUrl: map?.dataUrl,
          mapBBox: map?.bbox,
          attribution: map?.attribution || '© OpenStreetMap contributors',
          importedAt: new Date().toISOString(),
        };
      } else {
        const parsed = parseGpx(text);
        const simplified = resampleRoute(parsed.points, parsed.elevation, 160);
        map = await buildRouteMap(simplified.points);
        // Firestore는 배열 안의 배열을 저장할 수 없어 [lat, lng, lat, lng, ...] 로 평탄화
        flatRoute = simplified.points.flat();
        elevation = simplified.elevation;
        fileStartTime = parsed.startTime;
        meta = {
          source: 'garmin',
          activityId: idMatch ? idMatch[1] : undefined,
          name: parsed.name,
          distanceKm: Math.round(parsed.distanceKm * 100) / 100,
          elevationGainM: parsed.elevationGainM,
          minElevM: parsed.minElevM,
          maxElevM: parsed.maxElevM,
          points: simplified.points.length,
          mapUrl: map?.dataUrl,
          mapBBox: map?.bbox,
          attribution: map?.attribution || '© OpenStreetMap contributors',
          importedAt: new Date().toISOString(),
        };
      }

      setRouteData({ route: flatRoute, elevation, meta });
      // GPX/TCX에 찍힌 실제 시작 시각(Asia/Seoul)도 함께 저장
      if (fileStartTime) setStartTime(fileStartTime);
      if (onUpdateSession) {
        await onUpdateSession({
          route: flatRoute,
          routeElevation: elevation,
          routeMeta: meta,
          ...(fileStartTime ? { startTime: fileStartTime } : {}),
        });
      }
      setRouteMsg(
        map
          ? `코스와 지도를 저장했습니다.${fileStartTime ? ` 시작 시각 ${fileStartTime}도 함께 저장.` : ''}`
          : '코스를 저장했습니다. (지도 타일을 받지 못해 벡터 코스로 표시)'
      );
    } catch (err) {
      setRouteMsg(err instanceof Error ? err.message : 'GPX/TCX 파일을 읽지 못했습니다.');
    } finally {
      setMapLoading(false);
    }
  };

  const handleRemoveRoute = async () => {
    const allowed = await verifyRunnerSecurityKey('GPS 코스 제거');
    if (!allowed) return;
    const next = { route: undefined, elevation: undefined, meta: undefined };
    setRouteData(next);
    if (onUpdateSession) await onUpdateSession(next);
    setRouteMsg('코스를 제거했습니다.');
  };

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !!navigator.share) {
      setShareSupported(true);
    }
  }, []);

  // 디자인 테마 (2026-12: 사이버 네온 → 클린 에디토리얼 / 스트릿 크루)
  const THEMES = {
    editorial: {
      name: '클린 에디토리얼',
      desc: '오프화이트 · 오렌지 포인트',
      swatch: ['#F6F4EF', '#FF4D1C'],
    },
    street: {
      name: '스트릿 크루',
      desc: '매트 블랙 · 애시드 라임',
      swatch: ['#111214', '#D4FF00'],
    },
  };

  // 카드 헤더 날씨 선택지
  const WEATHER_OPTIONS: {
    key: TrainingWeather;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { key: 'sunny', label: '맑음', Icon: Sun },
    { key: 'partly_cloudy', label: '구름조금', Icon: CloudSun },
    { key: 'cloudy', label: '흐림', Icon: Cloud },
    { key: 'rain', label: '비', Icon: CloudRain },
    { key: 'snow', label: '눈', Icon: CloudSnow },
  ];

  const buildCardData = (): ShareCardData => {
    const weekdayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const [yy, mm, dd] = session.date.split('-').map((v) => parseInt(v, 10));
    const dateDot = `${yy}.${String(mm).padStart(2, '0')}.${String(dd).padStart(2, '0')}`;
    const weekday = !isNaN(yy) && !isNaN(mm) && !isNaN(dd)
      ? weekdayNames[new Date(yy, mm - 1, dd).getDay()]
      : '';

    // ── GPS 코스 (경로 → 패널 정규화 좌표)
    let route: ShareRouteData | undefined;
    const flat = routeData.route;
    const routePts: [number, number][] = [];
    if (flat) {
      for (let i = 0; i + 1 < flat.length; i += 2) routePts.push([flat[i], flat[i + 1]]);
    }
    if (routePts.length > 1) {
      let minLat: number;
      let maxLat: number;
      let minLon: number;
      let maxLon: number;
      const mb = routeData.meta?.mapBBox;
      // 저장된 지도 bbox 가 코스를 감싸는지 확인 (깨진 값이면 코스 기준으로 재계산)
      const bboxCoversRoute =
        !!mb &&
        mb[0] < mb[2] &&
        mb[1] < mb[3] &&
        routePts.every(
          (p) =>
            p[0] >= mb[0] - 0.02 &&
            p[0] <= mb[2] + 0.02 &&
            p[1] >= mb[1] - 0.02 &&
            p[1] <= mb[3] + 0.02
        );
      if (mb && bboxCoversRoute) {
        [minLat, minLon, maxLat, maxLon] = mb;
      } else {
        const lats = routePts.map((p) => p[0]);
        const lons = routePts.map((p) => p[1]);
        const dLat = Math.max(0.0015, (Math.max(...lats) - Math.min(...lats)) * 0.1);
        const dLon = Math.max(0.0015, (Math.max(...lons) - Math.min(...lons)) * 0.1);
        minLat = Math.min(...lats) - dLat;
        maxLat = Math.max(...lats) + dLat;
        minLon = Math.min(...lons) - dLon;
        maxLon = Math.max(...lons) + dLon;
      }
      const my0 = mercY(minLat);
      const my1 = mercY(maxLat);
      const yOf = (lat: number) => (my1 - mercY(lat)) / (my1 - my0 || 1);
      const xOf = (lng: number) => (lng - minLon) / (maxLon - minLon || 1);
      const pts = routePts.map((p) => ({ x: xOf(p[1]), y: yOf(p[0]) }));

      const kmMarks: { x: number; y: number; km: number }[] = [];
      let cum = 0;
      let nextKm = 1;
      for (let i = 1; i < routePts.length; i++) {
        cum += haversineM(routePts[i - 1], routePts[i]);
        while (pts[i] && cum >= nextKm * 1000) {
          kmMarks.push({ x: pts[i].x, y: pts[i].y, km: nextKm });
          nextKm += 1;
        }
      }

      const ele = routeData.elevation && routeData.elevation.length > 1 ? routeData.elevation : [];
      const eleMin = ele.length ? Math.min(...ele) : routeData.meta?.minElevM ?? 0;
      const eleMax = ele.length ? Math.max(...ele) : routeData.meta?.maxElevM ?? 0;
      const eleSpan = eleMax - eleMin;

      route = {
        mapUrl: routeData.meta?.mapUrl,
        pts,
        kmMarks,
        start: pts[0],
        finish: pts[pts.length - 1],
        looped: haversineM(routePts[0], routePts[routePts.length - 1]) < 150,
        widthM:
          (maxLon - minLon) * 111320 * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180),
        elev: ele.map((v) => (eleSpan > 0 ? (v - eleMin) / eleSpan : 0.5)),
        eleMin: Math.round(eleMin),
        eleMax: Math.round(eleMax),
        gainM: routeData.meta?.elevationGainM || 0,
        attribution: routeData.meta?.attribution || '© OpenStreetMap contributors',
        distanceKm: routeData.meta?.distanceKm || session.totalDistanceKm,
        points: routeData.meta?.points || routePts.length,
      };
    }

    // ── 거리(히어로) → 시간·페이스 한 줄 → 평균심박·러닝화 한 줄
    const hero: ShareStat = {
      label: '거리',
      value: session.totalDistanceKm.toFixed(2),
      unit: 'km',
    };

    const rows: ShareStat[][] = [
      [
        { label: '시간', value: session.totalTime, unit: '' },
        {
          label: '페이스',
          value: session.avgPace.replace(/\s*\/\s*km$/i, ''),
          unit: '/km',
        },
      ],
    ];

    const bottomRow: ShareStat[] = [];
    if (selectedMetrics.hr) {
      bottomRow.push({ label: '평균심박', value: `${session.avgHr}`, unit: 'bpm' });
    }
    if (selectedMetrics.shoe && session.shoeName) {
      // 카드에는 모델명만 (브랜드 앞말·대회 꼬리표는 뺀다)
      const shoeRaw = session.shoeName.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const shoeTokens = shoeRaw.split(/\s+/).filter(Boolean);
      const shoeShort =
        shoeTokens.length > 3 ? shoeTokens.slice(shoeTokens.length - 3).join(' ') : shoeRaw;
      bottomRow.push({ label: '러닝화', value: shoeShort, unit: '', text: true });
    }
    if (bottomRow.length > 0) rows.push(bottomRow);

    const temperatureC =
      temperature.trim() !== '' && Number.isFinite(Number(temperature))
        ? Math.round(Number(temperature))
        : null;

    return {
      title: cleanTitle,
      dateMeta: `${dateDot} ${weekday}`.trim(),
      startTime: startTime.trim() || undefined,
      weather,
      temperatureC,
      hero,
      rows,
      route,
      showLogo,
    };
  };

  // Render Card to Canvas
  const renderCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 1080;
    const baseHeight = format === 'square' ? 1080 : format === 'portrait' ? 1560 : 1920;
    const data = buildCardData();

    if (typeof document !== 'undefined' && document.fonts) {
      const bold700 = document.fonts.check(`700 48px "${SHARE_FONT_KR}"`, '회복런');
      const medium500 = document.fonts.check(`500 24px "${SHARE_FONT_KR}"`, '거리');
      console.warn('[RuNN.M ShareCard] GmarketSans font check:', {
        bold700,
        medium500,
        fontsStatus: document.fonts.status,
      });
    }

    renderShareCard(
      canvas,
      ctx,
      width,
      baseHeight,
      data,
      format,
      theme,
      mapImg,
      logoImg,
      streetLogoCanvas
    );

    setPreviewDataUrl(canvas.toDataURL('image/png'));
  };

  // Helper rounded rect
  function roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number
  ) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  // Render on mount and state changes
  useEffect(() => {
    renderCard();
  }, [theme, format, session, selectedMetrics, cleanTitle, routeData, mapImg, weather, temperature, startTime, showLogo, logoImg, streetLogoCanvas, fontRevision]);

  // Handle Download PNG
  const handleDownload = async () => {
    // 저장 직전에 폰트를 한 번 더 보장하고 다시 그린다(폴백으로 그려진 카드가 저장되지 않게)
    await ensureShareCardFonts();
    renderCard();
    const canvas = canvasRef.current;
    if (!canvas) return;

    const link = document.createElement('a');
    const safeTitle = cleanTitle.replace(/[^a-zA-Z0-9가-힣]/g, '_');
    link.download = `${session.date}_${safeTitle}_RuNN.M.png`;
    link.href = canvas.toDataURL('image/png', 1.0);
    link.click();
  };

  // Helper to get Canvas Blob as a Promise
  const getCanvasBlob = (canvas: HTMLCanvasElement): Promise<Blob | null> => {
    return new Promise((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/png', 0.95);
      } catch {
        resolve(null);
      }
    });
  };

  // Handle Web Share API (Mobile / Native Share)
  const handleShare = async () => {
    await ensureShareCardFonts();
    renderCard();
    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsGenerating(true);
    try {
      const blob = await getCanvasBlob(canvas);
      if (!blob) {
        setIsGenerating(false);
        return;
      }

      const safeTitle = cleanTitle.replace(/[^a-zA-Z0-9가-힣]/g, '_');
      const file = new File([blob], `${session.date}_${safeTitle}_PaceMaster.png`, {
        type: 'image/png',
      });

      // SNS 공유 시에는 이미지 파일만 전달한다.
      // (카카오톡 등에서 title/text 요약 문구가 메시지로 함께 붙는 것을 막기 위함)
      const shareData: ShareData = { files: [file] };

      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          if (navigator.canShare && navigator.canShare(shareData)) {
            await navigator.share(shareData);
          } else {
            // 파일 공유를 지원하지 않는 환경에서는 텍스트가 붙은 공유 시트를 띄우지 않고
            // 이미지 저장으로 대체한다.
            handleDownload();
          }
        } catch (shareErr: unknown) {
          const err = shareErr as { name?: string; message?: string };
          if (
            err?.name === 'AbortError' ||
            err?.message?.toLowerCase().includes('cancel') ||
            err?.message?.toLowerCase().includes('abort')
          ) {
            return;
          }
          handleDownload();
        }
      } else {
        await handleCopyText();
      }
    } catch {
      handleDownload();
    } finally {
      setIsGenerating(false);
    }
  };

  // Copy Summary Text to Clipboard
  const handleCopyText = async () => {
    const parts = [
      `🏃‍♂️ [PaceMaster : Go FASTER]`,
      `🏷️ 훈련: ${cleanTitle}`,
      `📅 날짜: ${session.date}${(startTime || session.startTime) ? ` ${startTime || session.startTime}` : ''}`,
      `📍 거리: ${session.totalDistanceKm} km`,
      `⏱️ 소요 시간: ${session.totalTime}`,
      `⚡ 평균 페이스: ${session.avgPace} /km`,
      selectedMetrics.hr ? `❤️ 평균/최고 심박: ${session.avgHr} / ${session.maxHr} bpm` : '',
      selectedMetrics.shoe && session.shoeName ? `👟 착용 러닝화: ${session.shoeName}` : '',
      weather ? `☁️ 날씨: ${WEATHER_OPTIONS.find((w) => w.key === weather)?.label ?? ''}${
        temperature ? ` ${temperature}°C` : ''
      }` : '',
      `PaceMaster Club`,
      `#PaceMaster #GoFASTER #러닝 #마라톤`,
    ].filter(Boolean);

    const text = parts.join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error(err);
    }
  };

  // Lock body scroll and handle ESC key
  useEffect(() => {
    const origOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = origOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-stone-900/60 backdrop-blur-sm animate-fadeIn overflow-y-auto"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Hidden high-res canvas for drawing */}
      <canvas ref={canvasRef} className="hidden" />

      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 sm:p-6 w-full max-w-4xl border border-stone-200 dark:border-stone-750 shadow-2xl my-auto text-stone-800 dark:text-stone-100">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-gradient-to-br from-rose-800 to-rose-950 text-white rounded-xl shadow-xs">
              <Share2 className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <span>러닝 훈련 기록 이미지 공유 카드 생성</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 font-semibold font-mono">
                  PaceMaster
                </span>
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                원하는 훈련 데이터만 골라 담아 감각적인 고화질 인증샷을 생성하고 저장/공유하세요.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-white rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Content Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Image Preview */}
          <div className="lg:col-span-7 flex flex-col items-center justify-center bg-stone-100 dark:bg-stone-950/80 p-4 rounded-xl border border-stone-200 dark:border-stone-800 shadow-inner">
            <div className="text-[11px] text-stone-600 dark:text-stone-300 mb-2 flex items-center justify-between w-full px-2">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>
                  미리보기 ({format === 'square' ? '1:1 피드 1080x1080' : format === 'portrait' ? '9:13 모바일 세로 1080x1560' : '9:16 스토리 1080x1920'})
                </span>
              </span>
              <span className="text-emerald-800 dark:text-emerald-400 font-mono font-semibold">실시간 미리보기</span>
            </div>

            <div className="relative max-h-[480px] w-full overflow-hidden rounded-xl border border-stone-300 dark:border-stone-700 shadow-2xl flex items-center justify-center bg-stone-950 p-2">
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Training Share Preview"
                  className="object-contain max-h-[440px] w-auto max-w-full rounded-lg shadow-lg"
                />
              ) : (
                <div className="p-12 text-center text-stone-400 text-xs">
                  카드를 렌더링하고 있습니다...
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Controls & Share Options */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
            <div className="space-y-4 max-h-[440px] overflow-y-auto pr-1">
              {/* 1. Format Select */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  1️⃣ 카드 규격 (비율 선택)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFormat('square')}
                    className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      format === 'square'
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-500 shadow-2xs'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <span>1:1 피드</span>
                    <span className="text-[10px] font-normal opacity-80">(정사각형)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('portrait')}
                    className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      format === 'portrait'
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-500 shadow-2xs'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <span>9:13 세로</span>
                    <span className="text-[10px] font-normal opacity-80">(모바일 최적)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('story')}
                    className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      format === 'story'
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-500 shadow-2xs'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <span>9:16 스토리</span>
                    <span className="text-[10px] font-normal opacity-80">(세로형)</span>
                  </button>
                </div>
              </div>

              {/* 2. Theme Select */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  2️⃣ 디자인 테마 컬러
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((tKey) => {
                    const t = THEMES[tKey];
                    const isSelected = theme === tKey;
                    return (
                      <button
                        key={tKey}
                        type="button"
                        onClick={() => setTheme(tKey)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500 text-stone-900 dark:text-white shadow-2xs font-bold'
                            : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:border-stone-300 dark:hover:border-stone-600'
                        }`}
                      >
                        <span className="flex flex-col gap-0.5">
                          <span className="text-xs font-semibold">{t.name}</span>
                          <span className="text-[10px] font-normal opacity-70">{t.desc}</span>
                        </span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <span
                            className="w-4 h-4 rounded-full border border-stone-300 dark:border-stone-600"
                            style={{ backgroundColor: t.swatch[0] }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-stone-300 dark:border-stone-600"
                            style={{ backgroundColor: t.swatch[1] }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. GPS 코스 (GPX) */}
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750">
                <label className="block text-xs font-bold text-stone-800 dark:text-stone-200 mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <MapIcon className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                    <span>3️⃣ GPS 코스 (지도)</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-bold whitespace-nowrap">
                    {routeData.route
                      ? `코스 ${(routeData.meta?.distanceKm ?? session.totalDistanceKm).toFixed(2)}km · ${Math.round(routeData.route.length / 2)}점`
                      : '미연결'}
                  </span>
                </label>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mb-2">
                  가민 커넥트에서 내보낸 .gpx 파일을 열면 카드에 코스 지도가 그려집니다. (.tcx도 가능)
                </p>
                <div className="flex gap-1.5">
                  <label
                    className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold border text-center cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
                      mapLoading
                        ? 'bg-stone-100 dark:bg-stone-800 text-stone-400 border-stone-200 dark:border-stone-700 pointer-events-none'
                        : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-300 dark:border-stone-600 hover:border-emerald-500'
                    }`}
                  >
                    <input
                      type="file"
                      accept=".gpx,.tcx,application/gpx+xml,application/xml,text/xml"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleGpxFile(f);
                        e.target.value = '';
                      }}
                    />
                    {mapLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {mapLoading
                        ? '지도 생성 중…'
                        : routeData.route
                        ? 'GPX/TCX 다시 불러오기'
                        : 'GPX/TCX 파일 불러오기'}
                    </span>
                  </label>
                  {routeData.route && (
                    <button
                      type="button"
                      onClick={handleRemoveRoute}
                      title="코스 제거"
                      className="px-3 py-2 rounded-xl text-xs font-bold border bg-white dark:bg-stone-800 text-stone-500 dark:text-stone-400 border-stone-300 dark:border-stone-600 hover:text-rose-700 hover:border-rose-400 transition-all cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {routeMsg && (
                  <p className="text-[11px] mt-1.5 text-emerald-800 dark:text-emerald-400">{routeMsg}</p>
                )}
                {routeData.route && !routeData.meta?.mapUrl && (
                  <p className="text-[10px] mt-1 text-amber-800 dark:text-amber-400">
                    지도 배경 타일을 받지 못해 벡터 코스로 표시됩니다.
                  </p>
                )}
              </div>

              {/* 4. 날씨 · 기온 (카드 헤더) */}
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750">
                <label className="block text-xs font-bold text-stone-800 dark:text-stone-200 mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Thermometer className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
                    <span>4️⃣ 카드 헤더 날씨 · 기온 · 시작 시간</span>
                  </span>
                  <span className="text-[10px] font-normal text-stone-500 dark:text-stone-400">
                    {weatherMsg || '비우면 표시 안 함'}
                  </span>
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {WEATHER_OPTIONS.map((opt) => {
                    const IconComp = opt.Icon;
                    const active = weather === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => saveWeather(active ? null : opt.key, temperature)}
                        className={`py-2 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-400 dark:border-sky-700 font-bold'
                            : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                        <span className="text-[10px] leading-none">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-stone-600 dark:text-stone-300">기온</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    onBlur={() => saveWeather(weather, temperature)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveWeather(weather, temperature);
                    }}
                    placeholder="7"
                    className="w-20 px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-sm font-bold text-stone-900 dark:text-white"
                  />
                  <span className="text-xs text-stone-500 dark:text-stone-400">°C</span>
                  {(weather || temperature) && (
                    <button
                      type="button"
                      onClick={() => saveWeather(null, '')}
                      className="ml-auto text-[11px] text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 underline cursor-pointer"
                    >
                      지우기
                    </button>
                  )}
                </div>
                <div className="mt-2 pt-2 border-t border-stone-200 dark:border-stone-750 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-stone-600 dark:text-stone-300 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
                    시작 시간
                  </span>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    onBlur={() => saveStartTime(startTime)}
                    className="w-28 px-2 py-1.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-sm font-bold text-stone-900 dark:text-white"
                  />
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    {timeMsg || 'GPX를 붙이면 자동으로 채워집니다'}
                  </span>
                  {startTime && (
                    <button
                      type="button"
                      onClick={() => saveStartTime('')}
                      className="ml-auto text-[11px] text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 underline cursor-pointer"
                    >
                      지우기
                    </button>
                  )}
                </div>
              </div>

              {/* 5. JOYFUL RUN 크루 로고 */}
              <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750">
                <label className="block text-xs font-bold text-stone-800 dark:text-stone-200 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    <span>5️⃣ JOYFUL RUN 크루 로고</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLogo((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                      showLogo
                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-400 dark:border-amber-700'
                        : 'bg-white dark:bg-stone-800 text-stone-500 dark:text-stone-400 border-stone-300 dark:border-stone-600'
                    }`}
                  >
                    {showLogo ? 'ON' : 'OFF'}
                  </button>
                </label>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1.5">
                  지도 우측 하단에 스탬프처럼 올립니다. (기본 ON)
                </p>
              </div>

              {/* 6. 지표 선택 (거리·시간·페이스는 항상 포함) */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>6️⃣ 아래쪽 지표 선택</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {/* Heart Rate Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('hr')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.hr
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Heart className="w-3.5 h-3.5 text-rose-700 dark:text-rose-400" />
                      <span>평균심박</span>
                    </div>
                    {selectedMetrics.hr ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-stone-400" />
                    )}
                  </button>

                  {/* Shoe Toggle (visible if shoeName exists) */}
                  {session.shoeName && (
                    <button
                      type="button"
                      onClick={() => toggleMetric('shoe')}
                      className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                        selectedMetrics.shoe
                          ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                          : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="text-xs">👟</span>
                        <span className="truncate">러닝화 ({session.shoeName})</span>
                      </div>
                      {selectedMetrics.shoe ? (
                        <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 flex-shrink-0" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-stone-400 flex-shrink-0" />
                      )}
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-1.5">
                  거리는 가장 크게, 시간·페이스와 평균심박·러닝화는 두 줄로 들어갑니다. (케이던스는
                  카드에서 빠졌습니다.)
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2 border-t border-stone-200 dark:border-stone-800">
              <div className="grid grid-cols-2 gap-2">
                {/* Download Button */}
                <button
                  onClick={handleDownload}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>이미지 저장 (PNG)</span>
                </button>

                {/* Mobile / Web Share Button */}
                {shareSupported ? (
                  <button
                    onClick={handleShare}
                    disabled={isGenerating}
                    className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-rose-800 to-rose-950 hover:from-rose-700 hover:to-rose-900 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Share2 className="w-4 h-4 text-amber-300" />
                    <span>{isGenerating ? '생성 중...' : 'SNS 바로 공유'}</span>
                  </button>
                ) : (
                  <button
                    onClick={handleCopyText}
                    className="w-full py-2.5 px-3 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-750 text-stone-800 dark:text-stone-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 border border-stone-300 dark:border-stone-700 transition-all cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4 text-stone-500 dark:text-stone-400" />
                    )}
                    <span>{copied ? '복사 완료!' : '텍스트 요약 복사'}</span>
                  </button>
                )}
              </div>

              {/* Extra Copy Summary Text row if shareSupported */}
              {shareSupported && (
                <button
                  onClick={handleCopyText}
                  className="w-full py-2 px-3 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-750 text-stone-700 dark:text-stone-300 text-xs flex items-center justify-center gap-2 border border-stone-200 dark:border-stone-700 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-stone-400" />
                  )}
                  <span>
                    {copied ? '클립보드에 텍스트 복사되었습니다' : 'SNS 피드용 요약 텍스트 복사'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
