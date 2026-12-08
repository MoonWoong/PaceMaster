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
  Footprints,
  Cloud,
  CloudRain,
  CloudSnow,
  Sun,
  CloudSun,
  Thermometer,
  Map as MapIcon,
  Upload,
  Loader2,
  Trash2,
} from 'lucide-react';
import { TrainingSession, TrainingRouteMeta, TrainingWeather } from '../types';
import { parseGpx, resampleRoute, buildRouteMap, haversineM } from '../lib/gpx';
import { verifyRunnerSecurityKey } from '../lib/security';

// ─────────────────────────────────────────────────────────────────────────────
// 공유 카드 렌더러 (Canvas 2D) — RuNN.M
//   · 1080px 폭 기준. 폰에서 축소해 봐도 크고 또렷하게 (큰 제목 · 큰 숫자)
//   · 헤더: RuNN.M + 날짜 · 날씨 아이콘 · 기온 / 그 아래 큰 훈련 제목
//   · 몸통: 지도와 거리·시간·페이스 3지표가 균형, 아래 평균심박·케이던스·러닝화
//   · 테마: editorial(오프화이트 페이퍼·오렌지) / street(매트 차콜·애시드 라임)
// ─────────────────────────────────────────────────────────────────────────────

const FONT_KR =
  "'Pretendard','IBM Plex Sans KR',-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif";
const FONT_DISPLAY = "'Archivo','Helvetica Neue',Arial,sans-serif";
const FONT_NUM =
  "'Barlow Condensed','Archivo','Pretendard','IBM Plex Sans KR','Helvetica Neue',Arial,sans-serif";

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
}

interface ShareCardData {
  title: string;
  dateMeta: string;
  weather: TrainingWeather | null;
  temperatureC: number | null;
  /** 거리 · 시간 · 페이스 */
  keyMetrics: ShareStat[];
  /** 평균심박 · 케이던스 · 러닝화 */
  subMetrics: ShareStat[];
  route?: ShareRouteData;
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

/** 지도 위 코스 — 라벨 없이 선과 점만 (카드처럼 깔끔하게) */
function drawRoutePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  route: ShareRouteData,
  P: CardPalette
): void {
  const px = (p: { x: number; y: number }) => ({ x: x + p.x * w, y: y + p.y * h });
  const pts = route.pts.map(px);
  if (pts.length < 2) return;

  const unit = w / 928;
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
  ctx.lineWidth = 12 * unit;
  ctx.stroke();

  trace();
  ctx.strokeStyle = P.accent;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 16 * unit;
  ctx.stroke();
  ctx.globalAlpha = 1;

  trace();
  ctx.strokeStyle = P.accent;
  ctx.lineWidth = 6 * unit;
  ctx.stroke();

  // 1km 마커
  route.kmMarks.forEach((m) => {
    const p = px(m);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.4 * unit, 0, Math.PI * 2);
    ctx.fillStyle = P.dark ? P.accent : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2.2 * unit;
    ctx.strokeStyle = P.accent;
    ctx.stroke();
  });

  // 출발 / 도착 (원형 핀만)
  const start = px(route.start);
  ctx.beginPath();
  ctx.arc(start.x, start.y, 9 * unit, 0, Math.PI * 2);
  ctx.fillStyle = P.accent;
  ctx.fill();
  ctx.lineWidth = 3.5 * unit;
  ctx.strokeStyle = P.dark ? '#111214' : '#FFFFFF';
  ctx.stroke();

  if (!route.looped) {
    const fin = px(route.finish);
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

/** 코스가 없을 때 — 트랙 모티프만 남긴 조용한 패널 */
function drawCourseFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  P: CardPalette
): void {
  ctx.save();
  rrPath(ctx, x, y, w, h, 26);
  ctx.clip();
  ctx.fillStyle = P.dark ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.55)';
  ctx.fillRect(x, y, w, h);

  const cx = x + w / 2;
  const cy = y + h / 2;
  for (let i = 0; i < 4; i++) {
    const inset = 30 * scale + i * 20 * scale;
    ctx.strokeStyle = P.track;
    ctx.lineWidth = 1;
    rrPath(
      ctx,
      x + inset,
      y + inset * 0.62,
      w - inset * 2,
      h - inset * 1.24,
      Math.min(w, h) * 0.3
    );
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 7 * scale, 0, Math.PI * 2);
  ctx.fillStyle = P.accent;
  ctx.fill();
  ctx.restore();
}

/** 메인 지도 패널 */
function drawMapPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  route: ShareRouteData | undefined,
  scale: number,
  P: CardPalette,
  mapImg: HTMLImageElement | null
): void {
  const radius = 28;
  ctx.save();
  rrPath(ctx, x, y, w, h, radius);
  ctx.clip();

  if (!route) {
    drawCourseFallback(ctx, x, y, w, h, scale, P);
    ctx.restore();
    ctx.save();
    rrPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
    ctx.strokeStyle = P.hair;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.fillStyle = P.mapBase;
  ctx.fillRect(x, y, w, h);

  if (route.mapUrl && mapImg && mapImg.naturalWidth > 0) {
    const s = Math.max(w / mapImg.naturalWidth, h / mapImg.naturalHeight);
    const dw = mapImg.naturalWidth * s;
    const dh = mapImg.naturalHeight * s;
    ctx.globalAlpha = 1;
    ctx.drawImage(mapImg, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.fillStyle = P.mapWash;
    ctx.fillRect(x, y, w, h);
  } else {
    // 벡터 폴백: 은은한 격자 + 등고선 느낌
    ctx.strokeStyle = P.dark ? 'rgba(255,255,255,0.06)' : 'rgba(20,20,20,0.06)';
    ctx.lineWidth = 1;
    const step = 56;
    for (let gx = x + step; gx < x + w; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx + 0.5, y);
      ctx.lineTo(gx + 0.5, y + h);
      ctx.stroke();
    }
    for (let gy = y + step; gy < y + h; gy += step) {
      ctx.beginPath();
      ctx.moveTo(x, gy + 0.5);
      ctx.lineTo(x + w, gy + 0.5);
      ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.strokeStyle = P.dark ? 'rgba(255,255,255,0.045)' : 'rgba(20,20,20,0.05)';
      for (let sx = x - 40; sx <= x + w + 40; sx += 8) {
        const t = (sx - x) / w;
        const py =
          y + h * (0.3 + i * 0.2) + Math.sin(t * Math.PI * 2 + i * 1.7) * h * 0.055;
        if (sx === x - 40) ctx.moveTo(sx, py);
        else ctx.lineTo(sx, py);
      }
      ctx.stroke();
    }
  }

  drawRoutePath(ctx, x, y, w, h, route, P);

  // 지도 출처 (OpenStreetMap 조건)
  if (route.mapUrl) {
    setFont(ctx, 500, Math.round(16 * scale), FONT_KR, 0);
    ctx.fillStyle = P.muted;
    ctx.globalAlpha = P.dark ? 0.72 : 0.85;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(route.attribution, x + w - 18, y + h - 16);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  ctx.restore();
  ctx.save();
  rrPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = P.hair;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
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

/** 공유 카드 렌더러 (모바일 세로 중심) */
function renderShareCard(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  baseH: number,
  d: ShareCardData,
  format: ShareFormat,
  theme: 'editorial' | 'street',
  mapImg: HTMLImageElement | null
): void {
  const street = theme === 'street';
  const P = street ? ST_PALETTE : ED_PALETTE;
  const compact = format === 'square';
  const scale = compact ? 0.8 : format === 'portrait' ? 1 : 1.04;
  const pad = Math.round(76 * scale);
  const avail = width - pad * 2;

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // ── 타입
  const brandSize = Math.round(50 * scale);
  const metaSize = Math.round(25 * scale);
  const tempSize = Math.round(34 * scale);
  const iconSize = Math.round(38 * scale);
  const titleSize = Math.round(98 * scale);
  const keyLabelSize = Math.round(28 * scale);
  const keyUnitSize = Math.round(27 * scale);
  const subLabelSize = Math.round(24 * scale);
  const subValueSize = Math.round(64 * scale);
  const subUnitSize = Math.round(25 * scale);

  // ── 제목
  const titleFit = fitFont(ctx, d.title, avail, titleSize, 800, FONT_KR, -2 * scale, 44);
  setFont(ctx, 800, titleFit, FONT_KR, -2 * scale);
  const titleLines =
    ctx.measureText(d.title).width > avail ? wrapLines(ctx, d.title, avail, 2) : [d.title];
  const titleLineH = Math.round(titleFit * 1.14);
  const titleH = Math.max(titleLineH, titleLines.length * titleLineH);

  // ── 핵심 3지표 (거리·시간·페이스)
  const cols = Math.max(1, d.keyMetrics.length);
  const keyWeights = cols === 3 ? [1, 1.18, 1] : d.keyMetrics.map(() => 1);
  const keyWeightSum = keyWeights.reduce((a, b) => a + b, 0);
  const keyColWs = keyWeights.map((w) => (avail * w) / keyWeightSum);
  const keyColXs: number[] = [];
  let keyAcc = pad;
  keyColWs.forEach((w) => {
    keyColXs.push(keyAcc);
    keyAcc += w;
  });
  const keyTargets = [
    Math.round(138 * scale),
    Math.round(104 * scale),
    Math.round(126 * scale),
  ];
  const keySizes = d.keyMetrics.map((m, i) => {
    const target = keyTargets[Math.min(i, keyTargets.length - 1)];
    const unitRoom = m.unit ? Math.round(keyUnitSize * 2.2) : 0;
    return fitFont(
      ctx,
      m.value,
      keyColWs[i] - Math.round(48 * scale) - unitRoom,
      target,
      800,
      FONT_NUM,
      -1 * scale,
      Math.round(52 * scale)
    );
  });
  const keyMax = Math.max(...keySizes, Math.round(60 * scale));
  const keyLabelH = Math.round(keyLabelSize * 1.5);
  const keyBlockH = keyLabelH + Math.round(keyMax * 0.9);

  // ── 보조 3지표 (평균심박·케이던스·러닝화)
  const subCols = Math.max(1, d.subMetrics.length);
  const subWeights = subCols === 3 ? [0.82, 0.82, 1.36] : d.subMetrics.map(() => 1);
  const subWeightSum = subWeights.reduce((a, b) => a + b, 0);
  const subColWs = subWeights.map((w) => (avail * w) / subWeightSum);
  const subColXs: number[] = [];
  let subAcc = pad;
  subColWs.forEach((w) => {
    subColXs.push(subAcc);
    subAcc += w;
  });
  const subSizes = d.subMetrics.map((m, i) =>
    fitFont(
      ctx,
      m.value,
      subColWs[i] - Math.round(18 * scale) - (m.unit ? Math.round(subUnitSize * 1.7) : 0),
      i === 2 ? Math.round(subValueSize * 0.82) : subValueSize,
      700,
      FONT_NUM,
      -0.5,
      Math.round(28 * scale)
    )
  );
  // 한 줄에 다 들어가지 않는 값(러닝화 이름 등)은 두 줄로
  const subLines: string[][] = d.subMetrics.map((m, i) => {
    const maxW = subColWs[i] - Math.round(18 * scale);
    setFont(ctx, 700, subSizes[i], FONT_NUM, -0.5);
    const parts = m.value.split(' ').filter(Boolean);
    if (ctx.measureText(m.value).width <= maxW || parts.length < 2) return [m.value];
    // 단어 경계에서 한 번 끊는다
    let best = 1;
    let bestDiff = Infinity;
    for (let cut = 1; cut < parts.length; cut++) {
      const l1 = parts.slice(0, cut).join(' ');
      const l2 = parts.slice(cut).join(' ');
      const diff = Math.abs(
        ctx.measureText(l1).width - ctx.measureText(l2).width
      );
      const fits = ctx.measureText(l1).width <= maxW && ctx.measureText(l2).width <= maxW;
      if (fits && diff < bestDiff) {
        bestDiff = diff;
        best = cut;
      }
    }
    return [parts.slice(0, best).join(' '), parts.slice(best).join(' ')];
  });
  const subTwoLine = subLines.some((l) => l.length > 1);
  const subMax = Math.max(...subSizes, Math.round(36 * scale));
  const subRuleGap = Math.round(34 * scale);
  const subLabelH = Math.round(subLabelSize * 1.5);
  const subLineH = subSizes.length ? Math.round(Math.min(...subSizes) * 1.06) : 0;
  const subBlockH =
    subRuleGap + subLabelH + Math.round(subMax * 0.9) + (subTwoLine ? subLineH : 0);

  // ── 지도 높이 (지도가 카드를 압도하지 않게)
  const mapTarget = Math.round(avail * (compact ? 0.38 : 0.58));
  const mapCap =
    format === 'portrait'
      ? Math.round(560 * scale)
      : format === 'story'
      ? Math.round(620 * scale)
      : Math.round(410 * scale);
  let panelH = d.route ? Math.min(mapTarget, mapCap) : Math.round(300 * scale);

  const headerH = Math.round(brandSize * 1.12);
  const baseGaps = [22, 26, 40, 42, 34, 30].map((g) => Math.round(g * scale));

  const compute = (panelHeight: number, gaps: number[]) => {
    let y = Math.round(pad * 0.94);
    const headerTop = y;
    y += headerH;
    const rule1Y = y + gaps[0];
    y = rule1Y + 1 + gaps[1];
    const titleTop = y;
    y += titleH;
    y += gaps[2];
    const keyTop = y;
    y += keyBlockH;
    y += gaps[3];
    const panelTop = y;
    y += panelHeight;
    y += gaps[4];
    const subTop = y;
    y += subBlockH;
    y += gaps[5];
    const height = y + Math.round(pad * 0.94);
    return {
      headerTop,
      rule1Y,
      titleTop,
      keyTop,
      panelTop,
      subTop,
      panelH: panelHeight,
      height,
    };
  };

  let gaps = [...baseGaps];
  let L = compute(panelH, gaps);

  if (L.height > baseH) {
    const minPanel = Math.round(240 * scale);
    const shrink = Math.min(L.height - baseH, Math.max(0, panelH - minPanel));
    panelH -= shrink;
    L = compute(panelH, gaps);
    if (L.height > baseH) {
      const excess = L.height - baseH;
      const total = gaps.reduce((a, b) => a + b, 0) || 1;
      gaps = gaps.map((g) => Math.max(Math.round(8 * scale), g - Math.round((excess * g) / total)));
      L = compute(panelH, gaps);
    }
  } else if (L.height < baseH) {
    const slack = baseH - L.height;
    const per = Math.min(Math.floor(slack / gaps.length), Math.round(68 * scale));
    gaps = gaps.map((g) => g + per);
    L = compute(panelH, gaps);
    if (L.height < baseH) {
      const rest = baseH - L.height;
      const extra = Math.floor(rest / gaps.length);
      gaps = gaps.map((g) => g + extra);
      L = compute(panelH, gaps);
    }
  }

  const height = Math.max(baseH, L.height);
  canvas.width = width;
  canvas.height = height;

  // ── 배경
  ctx.fillStyle = P.bg;
  ctx.fillRect(0, 0, width, height);
  if (!street) {
    const wash = ctx.createLinearGradient(0, 0, width * 0.6, height);
    wash.addColorStop(0, 'rgba(255,255,255,0.62)');
    wash.addColorStop(1, 'rgba(233,227,215,0.4)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);
    grain(ctx, width, height, '#3B3226', 0.045);
    ctx.fillStyle = P.accent;
    ctx.fillRect(0, 0, width, 7);
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.028)';
    ctx.lineWidth = 1;
    for (let gx = pad; gx <= width - pad; gx += 60) {
      ctx.beginPath();
      ctx.moveTo(gx + 0.5, 0);
      ctx.lineTo(gx + 0.5, height);
      ctx.stroke();
    }
    ctx.restore();
    grain(ctx, width, height, '#FFFFFF', 0.03);
  }

  // ── 헤더 : RuNN.M · 날짜 · 날씨 · 기온
  const headerCenter = L.headerTop + Math.round(headerH * 0.56);
  ctx.textBaseline = 'alphabetic';
  let rightX = width - pad;

  if (d.temperatureC !== null) {
    const tempText = `${Math.round(d.temperatureC)}°C`;
    setFont(ctx, 700, tempSize, FONT_DISPLAY, -0.6 * scale);
    ctx.fillStyle = P.ink;
    ctx.textAlign = 'right';
    ctx.fillText(tempText, rightX, headerCenter);
    rightX -= ctx.measureText(tempText).width + Math.round(14 * scale);
  }
  if (d.weather) {
    drawWeatherIcon(ctx, rightX - iconSize * 0.5, headerCenter - Math.round(metaSize * 0.28), iconSize, d.weather, P);
    rightX -= iconSize + Math.round(16 * scale);
  }
  if (d.dateMeta) {
    setFont(ctx, 600, metaSize, FONT_DISPLAY, 0.4 * scale);
    ctx.fillStyle = P.inkSoft;
    ctx.textAlign = 'right';
    ctx.fillText(d.dateMeta, rightX, headerCenter);
    ctx.textAlign = 'left';
  }

  // 워드마크
  setFont(ctx, 800, brandSize, FONT_DISPLAY, -1.4 * scale);
  const wm1 = 'RuNN';
  const wm2 = '.';
  const wm3 = 'M';
  ctx.fillStyle = P.ink;
  ctx.fillText(wm1, pad, headerCenter);
  const w1 = ctx.measureText(wm1).width;
  ctx.fillStyle = P.accent;
  ctx.fillText(wm2, pad + w1, headerCenter);
  const w2 = ctx.measureText(wm2).width;
  ctx.fillStyle = P.ink;
  ctx.fillText(wm3, pad + w1 + w2, headerCenter);

  // 헤어라인
  hairline(ctx, pad, L.rule1Y, width - pad, P.hair, 1);
  ctx.fillStyle = P.accent;
  ctx.fillRect(pad, L.rule1Y - 1, Math.round(64 * scale), Math.round(4 * scale));

  // ── 제목
  setFont(ctx, 800, titleFit, FONT_KR, -2 * scale);
  ctx.fillStyle = P.ink;
  ctx.textBaseline = 'alphabetic';
  const titleBase = L.titleTop + Math.round(titleLineH * 0.78);
  titleLines.forEach((ln, i) =>
    ctx.fillText(ln, pad, titleBase + i * titleLineH)
  );

  // ── 거리 · 시간 · 페이스
  const keyBase = L.keyTop + keyLabelH + Math.round(keyMax * 0.79);
  const keyDivH = Math.round(keyBlockH * 0.94);
  d.keyMetrics.forEach((m, i) => {
    const cx = keyColXs[i] + keyColWs[i] / 2;
    setFont(ctx, 600, keyLabelSize, FONT_KR, 0.3 * scale);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(m.label, cx, L.keyTop);

    setFont(ctx, 800, keySizes[i], FONT_NUM, -1 * scale);
    const vw = ctx.measureText(m.value).width;
    setFont(ctx, 600, keyUnitSize, FONT_KR, 0);
    const uw = m.unit ? ctx.measureText(m.unit).width : 0;
    const gap = m.unit ? Math.round(9 * scale) : 0;
    const startX = cx - (vw + gap + uw) / 2;

    setFont(ctx, 800, keySizes[i], FONT_NUM, -1 * scale);
    ctx.fillStyle = P.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(m.value, startX, keyBase);
    if (m.unit) {
      setFont(ctx, 600, keyUnitSize, FONT_KR, 0);
      ctx.fillStyle = P.muted;
      ctx.fillText(m.unit, startX + vw + gap, keyBase);
    }

    if (i < d.keyMetrics.length - 1) {
      ctx.save();
      ctx.strokeStyle = P.hair;
      ctx.lineWidth = 1;
      const dx = keyColXs[i + 1] + 0.5;
      ctx.beginPath();
      ctx.moveTo(dx, L.keyTop + Math.round(keyLabelH * 0.15));
      ctx.lineTo(dx, L.keyTop + keyDivH);
      ctx.stroke();
      ctx.restore();
    }
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // ── 지도
  drawMapPanel(ctx, pad, L.panelTop, avail, L.panelH, d.route, scale, P, mapImg);

  // ── 평균심박 · 케이던스 · 러닝화
  hairline(ctx, pad, L.subTop, width - pad, P.hair, 1);
  const subLabelTop = L.subTop + subRuleGap;
  const subBase = subLabelTop + subLabelH + Math.round(subMax * 0.79);
  d.subMetrics.forEach((m, i) => {
    const cx = subColXs[i] + subColWs[i] / 2;
    setFont(ctx, 600, subLabelSize, FONT_KR, 0.3 * scale);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(m.label, cx, subLabelTop);

    const lines = subLines[i];
    setFont(ctx, 700, subSizes[i], FONT_NUM, -0.5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = P.ink;
    if (lines.length > 1) {
      lines.forEach((ln, li) => ctx.fillText(ln, cx, subBase + li * subLineH));
    } else {
      const vw = ctx.measureText(m.value).width;
      setFont(ctx, 600, subUnitSize, FONT_KR, 0);
      const uw = m.unit ? ctx.measureText(m.unit).width : 0;
      const gap = m.unit ? Math.round(7 * scale) : 0;
      const startX = cx - (vw + gap + uw) / 2;

      setFont(ctx, 700, subSizes[i], FONT_NUM, -0.5);
      ctx.textAlign = 'left';
      ctx.fillStyle = P.ink;
      ctx.fillText(m.value, startX, subBase);
      if (m.unit) {
        setFont(ctx, 600, subUnitSize, FONT_KR, 0);
        ctx.fillStyle = P.muted;
        ctx.fillText(m.unit, startX + vw + gap, subBase);
      }
    }
  });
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

  // 날씨 · 기온 (공유 카드 헤더) — 세션에 저장된 값을 불러오고, 고르면 세션에 저장
  const [weather, setWeather] = useState<TrainingWeather | null>(
    session.weather ?? null
  );
  const [temperature, setTemperature] = useState<string>(
    typeof session.temperatureC === 'number' ? String(session.temperatureC) : ''
  );
  const [weatherMsg, setWeatherMsg] = useState('');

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
    cadence: true, // 케이던스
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
      const parsed = parseGpx(text);
      const simplified = resampleRoute(parsed.points, parsed.elevation, 160);
      const map = await buildRouteMap(simplified.points);
      const idMatch = /activity[_-]?(\d{5,})/i.exec(file.name);
      const meta: TrainingRouteMeta = {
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
      // Firestore는 배열 안의 배열을 저장할 수 없어 [lat, lng, lat, lng, ...] 로 평탄화
      const flatRoute = simplified.points.flat();
      const next = { route: flatRoute, elevation: simplified.elevation, meta };
      setRouteData(next);
      if (onUpdateSession) await onUpdateSession(next);
      setRouteMsg(
        map
          ? '코스와 지도를 저장했습니다.'
          : '코스를 저장했습니다. (지도 타일을 받지 못해 벡터 코스로 표시)'
      );
    } catch (err) {
      setRouteMsg(err instanceof Error ? err.message : 'GPX 파일을 읽지 못했습니다.');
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

  // Cadence estimate from average pace (kept in sync with the text summary)
  const cadenceSpm = useMemo(() => {
    const paceParts = session.avgPace.split("'");
    const min = parseInt(paceParts[0], 10) || 5;
    const sec = parseInt(paceParts[1]?.replace('"', '') || '0', 10) || 0;
    const totalSec = min * 60 + sec;
    return Math.min(192, Math.max(168, Math.round(184 - (totalSec - 270) * 0.05)));
  }, [session.avgPace]);

  const cadenceLabel = `${cadenceSpm} spm`;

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

    // ── 거리 · 시간 · 페이스 (카드의 핵심 3지표)
    const keyMetrics: ShareStat[] = [
      { label: '거리', value: session.totalDistanceKm.toFixed(2), unit: 'km' },
      { label: '시간', value: session.totalTime, unit: '' },
      {
        label: '페이스',
        value: session.avgPace.replace(/\s*\/\s*km$/i, ''), 
        unit: '/km',
      },
    ];

    // ── 평균심박 · 케이던스 · 러닝화 (보조 3지표)
    const subMetrics: ShareStat[] = [];
    if (selectedMetrics.hr) {
      subMetrics.push({ label: '평균심박', value: `${session.avgHr}`, unit: 'bpm' });
    }
    if (selectedMetrics.cadence) {
      subMetrics.push({ label: '케이던스', value: `${cadenceSpm}`, unit: 'spm' });
    }
    if (selectedMetrics.shoe && session.shoeName) {
      // 카드에는 모델명만 (브랜드 앞말·대회 꼬리표는 뺀다)
      const shoeRaw = session.shoeName.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const shoeTokens = shoeRaw.split(/\s+/).filter(Boolean);
      const shoeShort =
        shoeTokens.length > 3 ? shoeTokens.slice(shoeTokens.length - 3).join(' ') : shoeRaw;
      subMetrics.push({ label: '러닝화', value: shoeShort, unit: '' });
    }

    const temperatureC =
      temperature.trim() !== '' && Number.isFinite(Number(temperature))
        ? Math.round(Number(temperature))
        : null;

    return {
      title: cleanTitle,
      dateMeta: `${dateDot} ${weekday}`.trim(),
      weather,
      temperatureC,
      keyMetrics,
      subMetrics,
      route,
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

    renderShareCard(canvas, ctx, width, baseHeight, data, format, theme, mapImg);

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
  }, [theme, format, session, selectedMetrics, cleanTitle, routeData, mapImg, weather, temperature]);

  // Handle Download PNG
  const handleDownload = () => {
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

      const shareData: ShareData = {
        title: `[PaceMaster] ${cleanTitle}`,
        text: `🏃‍♂️ ${session.date} 러닝 훈련 요약\n거리: ${session.totalDistanceKm}km | 시간: ${session.totalTime} | 페이스: ${session.avgPace}/km | 심박: ${session.avgHr}bpm\nPaceMaster Club #PaceMaster #GoFASTER`,
        files: [file],
      };

      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          if (navigator.canShare && navigator.canShare(shareData)) {
            await navigator.share(shareData);
          } else {
            await navigator.share({
              title: shareData.title,
              text: shareData.text,
            });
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
          await handleCopyText();
        }
      } else {
        await handleCopyText();
      }
    } catch {
      await handleCopyText();
    } finally {
      setIsGenerating(false);
    }
  };

  // Copy Summary Text to Clipboard
  const handleCopyText = async () => {
    const parts = [
      `🏃‍♂️ [PaceMaster : Go FASTER]`,
      `🏷️ 훈련: ${cleanTitle}`,
      `📅 날짜: ${session.date}`,
      `📍 거리: ${session.totalDistanceKm} km`,
      `⏱️ 소요 시간: ${session.totalTime}`,
      `⚡ 평균 페이스: ${session.avgPace} /km`,
      selectedMetrics.hr ? `❤️ 평균/최고 심박: ${session.avgHr} / ${session.maxHr} bpm` : '',
      selectedMetrics.cadence ? `케이던스: ${cadenceLabel}（추정）` : '',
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
                  가민 커넥트에서 내보낸 .gpx 파일을 열면 카드에 코스 지도가 그려집니다.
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
                      accept=".gpx,application/gpx+xml"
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
                        ? 'GPX 다시 불러오기'
                        : 'GPX 파일 불러오기'}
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
                    <span>4️⃣ 카드 헤더 날씨 · 기온</span>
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
              </div>

              {/* 5. 보조 지표 선택 (거리·시간·페이스는 항상 포함) */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>5️⃣ 아래쪽 보조 지표 선택</span>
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

                  {/* Cadence Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('cadence')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.cadence
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Footprints className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>케이던스</span>
                    </div>
                    {selectedMetrics.cadence ? (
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
                  거리 · 시간 · 페이스는 카드 상단에 항상 들어갑니다.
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
