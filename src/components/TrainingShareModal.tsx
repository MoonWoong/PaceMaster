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
  Timer,
  Zap,
  Heart,
  Footprints,
  Flame,
  Calendar,
  BarChart2,
  FileText,
  Map as MapIcon,
  Upload,
  Loader2,
  Trash2,
} from 'lucide-react';
import { TrainingSession, TrainingRouteMeta } from '../types';
import { parseGpx, resampleRoute, buildRouteMap, haversineM } from '../lib/gpx';
import { verifyRunnerSecurityKey } from '../lib/security';

// ─────────────────────────────────────────────────────────────────────────────
// 공유 카드 렌더러 (Canvas 2D)
//   · editorial : 클린 에디토리얼 — 오프화이트 페이퍼 · 헤어라인 · 인터내셔널 오렌지
//   · street    : 스트릿 크루 — 매트 차콜 · 모노 라벨 · 애시드 라임
// ─────────────────────────────────────────────────────────────────────────────

const FONT_SANS =
  "'IBM Plex Sans KR','Pretendard',-apple-system,BlinkMacSystemFont,'Segoe UI','Malgun Gothic',sans-serif";
const FONT_DISPLAY = "'Archivo','Helvetica Neue',Arial,sans-serif";
const FONT_MONO =
  "'IBM Plex Mono',ui-monospace,SFMono-Regular,Consolas,'Liberation Mono',monospace";
const FONT_SERIF = "Georgia,'Times New Roman',serif";

const ED = {
  paper: '#F6F4EF',
  ink: '#141414',
  inkSoft: '#46423B',
  muted: '#8B8578',
  hair: '#DEDAD0',
  accent: '#FF4D1C',
  track: '#E7E2D7',
};

const ST = {
  bg: '#111214',
  ink: '#F4F4F0',
  muted: '#8B9099',
  dim: '#5C6168',
  hair: '#26292D',
  acid: '#D4FF00',
  bar: '#4A4F55',
};

interface ShareMetricData {
  key: string;
  label: string;
  labelEn: string;
  value: string;
  unit: string;
  note?: string;
}

interface ShareRouteData {
  /** 지도 배경 이미지 (그레이스케일 data URL) */
  mapUrl?: string;
  /** 패널 안 정규화 좌표 (0~1) */
  pts: { x: number; y: number }[];
  kmMarks: { x: number; y: number; km: number }[];
  start: { x: number; y: number };
  finish: { x: number; y: number };
  looped: boolean;
  /** 코스 폭(동서) 실거리 m — 축척 막대 계산용 */
  widthM: number;
  elev?: number[];
  eleMin: number;
  eleMax: number;
  gainM: number;
  attribution: string;
  distanceKm: number;
  points: number;
}

interface ShareCardData {
  title: string;
  dateMeta: string;
  distance: string;
  time: string;
  pace: string;
  avgHr: number;
  maxHr: number;
  cadence: string;
  shoe: string;
  calories: string;
  notes: string;
  heroRows: { labelEn: string; value: string }[];
  metrics: ShareMetricData[];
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

/** 지도 배경 이미지의 가로:세로 비율 (lib/gpx.ts 의 캔버스와 동일) */
const MAP_ASPECT = 1120 / 700;

function mercY(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}

/** 지도 위 코스 그리기 */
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
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, alpha: number): void {
  let seed = 20261205;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  const count = Math.round((w * h) / 700);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const s = rnd() < 0.75 ? 1 : 1.5;
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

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

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  };

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // casing (지도 위에서 코스가 또렷하게)
  trace();
  ctx.strokeStyle = P.mapCasing;
  ctx.lineWidth = 11;
  ctx.stroke();

  // soft glow
  trace();
  ctx.strokeStyle = P.accent;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 16;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // main line
  trace();
  ctx.strokeStyle = P.accent;
  ctx.lineWidth = 5;
  ctx.stroke();

  // 1km 마커
  route.kmMarks.forEach((m) => {
    const p = px(m);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = P.dark ? P.accent : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = P.accent;
    ctx.stroke();
  });

  // 출발/도착
  const drawPin = (p: { x: number; y: number }, filled: boolean) => {
    const c = px(p);
    ctx.beginPath();
    ctx.arc(c.x, c.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = filled ? P.accent : P.dark ? '#111214' : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = filled ? (P.dark ? '#111214' : '#FFFFFF') : P.accent;
    ctx.stroke();
  };
  drawPin(route.start, true);
  if (!route.looped) drawPin(route.finish, false);

  // 핀 라벨
  const label = route.looped ? 'START · FINISH' : 'START';
  const anchor = px(route.start);
  setFont(ctx, 600, 10, FONT_MONO, 1.8);
  const lw = ctx.measureText(label).width;
  const right = anchor.x < x + w * 0.5;
  const lx = right ? anchor.x + 14 : anchor.x - 14 - lw;
  const ly = anchor.y - 30 > y + 8 ? anchor.y - 24 : anchor.y + 14;
  ctx.textAlign = 'left';
  ctx.strokeStyle = P.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 3;
  if ('strokeText' in ctx) ctx.strokeText(label, lx, ly);
  ctx.fillStyle = P.ink;
  ctx.fillText(label, lx, ly);

  if (!route.looped) {
    const f = px(route.finish);
    setFont(ctx, 600, 10, FONT_MONO, 1.8);
    const fw = ctx.measureText('FINISH').width;
    const fr = f.x < x + w * 0.5;
    const fx = fr ? f.x + 14 : f.x - 14 - fw;
    const fy = f.y - 30 > y + 8 ? f.y - 24 : f.y + 14;
    ctx.strokeStyle = P.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    if ('strokeText' in ctx) ctx.strokeText('FINISH', fx, fy);
    ctx.fillStyle = P.ink;
    ctx.fillText('FINISH', fx, fy);
  }

  ctx.restore();
}

/** 방위 표시 · 축척 막대 · 출처 */
function drawMapChrome(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  route: ShareRouteData,
  P: CardPalette
): void {
  ctx.save();

  // 북쪽 화살표
  const nx = x + w - 26;
  const ny = y + 26;
  ctx.beginPath();
  ctx.moveTo(nx, ny - 12);
  ctx.lineTo(nx - 6, ny + 3);
  ctx.lineTo(nx, ny);
  ctx.lineTo(nx + 6, ny + 3);
  ctx.closePath();
  ctx.fillStyle = P.ink;
  ctx.fill();
  setFont(ctx, 600, 9, FONT_MONO, 1.6);
  ctx.fillStyle = P.muted;
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny + 7);
  ctx.textAlign = 'left';

  // 축척 막대 (실거리 기준)
  const targetPx = Math.round(w * 0.15);
  const metersPerPx = route.widthM / w;
  const raw = targetPx * metersPerPx;
  const nice = [100, 200, 250, 500, 1000, 2000, 5000].reduce((best, v) =>
    Math.abs(v - raw) < Math.abs(best - raw) ? v : best
  );
  const barPx = Math.max(28, Math.round(nice / metersPerPx));
  const bx = x + 26;
  const by = y + h - 26;
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.moveTo(bx, by - 4);
  ctx.lineTo(bx, by + 4);
  ctx.moveTo(bx + barPx, by - 4);
  ctx.lineTo(bx + barPx, by + 4);
  ctx.stroke();
  setFont(ctx, 500, 9, FONT_MONO, 1.2);
  ctx.fillStyle = P.muted;
  ctx.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, bx, by + 8);

  // 출처
  if (route.mapUrl) {
    setFont(ctx, 500, 8.5, FONT_MONO, 0.6);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(route.attribution, x + w - 20, y + h - 22);
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

/** 코스가 없을 때의 우아한 폴백 (스타디움 트랙 모티프) */
function drawCourseFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  P: CardPalette
): void {
  ctx.save();
  rrPath(ctx, x, y, w, h, 16);
  ctx.clip();
  ctx.fillStyle = P.dark ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.5)';
  ctx.fillRect(x, y, w, h);

  const cx = x + w / 2;
  const cy = y + h / 2;
  for (let i = 0; i < 5; i++) {
    const inset = 26 + i * 18;
    ctx.strokeStyle = P.track;
    ctx.lineWidth = 1;
    rrPath(ctx, x + inset, y + inset * 0.6, w - inset * 2, h - inset * 1.2, Math.min(w, h) * 0.32);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy - 16, 4, 0, Math.PI * 2);
  ctx.fillStyle = P.accent;
  ctx.fill();

  setFont(ctx, 600, 11, FONT_MONO, 3);
  ctx.fillStyle = P.muted;
  ctx.textAlign = 'center';
  ctx.fillText('GPS COURSE', cx, cy + 6);
  setFont(ctx, 500, 10, FONT_MONO, 0.6);
  ctx.fillStyle = P.muted;
  ctx.globalAlpha = 0.75;
  ctx.fillText('코스 데이터 없음', cx, cy + 24);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.restore();
}

/** 메인 코스 맵 패널 */
function drawMapPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  route: ShareRouteData | undefined,
  P: CardPalette,
  mapImg: HTMLImageElement | null
): void {
  ctx.save();
  rrPath(ctx, x, y, w, h, 16);
  ctx.clip();

  if (!route) {
    drawCourseFallback(ctx, x, y, w, h, P);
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
    // 벡터 폴백: 그리드 + 등고선 느낌
    ctx.strokeStyle = P.dark ? 'rgba(255,255,255,0.06)' : 'rgba(20,20,20,0.07)';
    ctx.lineWidth = 1;
    const step = 44;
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
        const py = y + h * (0.28 + i * 0.2) + Math.sin(t * Math.PI * 2 + i * 1.7) * h * 0.06;
        if (sx === x - 40) ctx.moveTo(sx, py);
        else ctx.lineTo(sx, py);
      }
      ctx.stroke();
    }
  }

  drawRoutePath(ctx, x, y, w, h, route, P);
  drawMapChrome(ctx, x, y, w, h, route, P);

  // 패널 테두리
  ctx.restore();
  ctx.save();
  rrPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 16);
  ctx.strokeStyle = P.hair;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** 고도 프로파일 */
function drawElevation(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  route: ShareRouteData,
  P: CardPalette
): void {
  const vals = route.elev || [];
  if (vals.length < 2) return;

  setFont(ctx, 500, 9, FONT_MONO, 2);
  ctx.fillStyle = P.muted;
  ctx.fillText('ELEVATION', x, y);
  setFont(ctx, 500, 9, FONT_MONO, 0.8);
  ctx.textAlign = 'right';
  ctx.fillText(`${route.eleMin}–${route.eleMax} m`, x + w, y);
  ctx.textAlign = 'left';

  const top = y + 18;
  const base = y + h;
  const drawPts = vals.map((v, i) => ({
    x: x + (i / (vals.length - 1)) * w,
    y: base - 4 - v * (base - top - 6),
  }));

  ctx.beginPath();
  drawPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineTo(x + w, base);
  ctx.lineTo(x, base);
  ctx.closePath();
  ctx.fillStyle = P.accentSoft;
  ctx.fill();

  ctx.beginPath();
  drawPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.strokeStyle = P.accent;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  hairline(ctx, x, base, x + w, P.hair, 1);
}

/** 공유 카드 렌더러 (세로형 모바일 중심) */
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
  const scale = compact ? 1 : format === 'portrait' ? 1.04 : 1.1;
  const pad = Math.round(compact ? 64 : 76);
  const avail = width - pad * 2;

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // ── 타이포 측정
  const titleSize = Math.round((compact ? 44 : street ? 60 : 56) * scale);
  const titleFit = fitFont(ctx, d.title, avail, titleSize, street ? 800 : 700, FONT_DISPLAY, -1.6, 20);
  const titleH = Math.round(titleFit * 1.04);

  const heroSize = Math.round((compact ? 112 : street ? 160 : 144) * scale);
  const heroNumH = Math.round(heroSize * 0.78);
  setFont(ctx, street ? 800 : 700, heroSize, FONT_DISPLAY, -heroSize * 0.04);
  const distW = ctx.measureText(d.distance).width;
  const sideValue = Math.round((compact ? 22 : 29) * scale);
  const sideRowH = 11 + 8 + Math.round(sideValue * 0.8);
  const sideH = d.heroRows.length
    ? d.heroRows.length * sideRowH + (d.heroRows.length - 1) * 12
    : 0;
  const heroH = Math.max(12 + 12 + heroNumH + 6, sideH);

  // ── 지표
  const cols = d.metrics.length >= 4 ? 2 : Math.max(1, d.metrics.length);
  const rows = Math.ceil(d.metrics.length / cols);
  const valueSize = Math.round((compact ? 24 : 32) * scale);
  const hasNote = d.metrics.some((m) => !!m.note);
  const cellH = 12 + 9 + Math.round(valueSize * 0.82) + (hasNote ? 16 : 0);
  const rowGap = Math.round(20 * scale);
  const metricsH = rows ? rows * cellH + (rows - 1) * rowGap : 0;

  // ── 메모
  let noteLines: string[] = [];
  if (d.notes && !compact) {
    setFont(ctx, 400, 19, FONT_SERIF, 0);
    noteLines = wrapLines(ctx, d.notes, avail - 2, format === 'story' ? 3 : 2);
  }
  const noteH = noteLines.length ? 18 + noteLines.length * 27 : 0;

  const showElev = !!(
    d.route &&
    d.route.elev &&
    d.route.elev.length > 1 &&
    d.route.eleMax - d.route.eleMin >= 4 &&
    !compact
  );
  const elevH = showElev ? 50 : 0;

  const baseGaps = [26, 28, 26, 24, 18, 24, 28, 24, 22].map((g) =>
    Math.round(g * (compact ? 0.72 : 1))
  );
  const captionH = 24;
  const maxPanelH = d.route
    ? Math.min(
        Math.round(avail / MAP_ASPECT),
        format === 'portrait' ? 640 : format === 'story' ? 760 : 430
      )
    : Math.min(Math.round(avail / MAP_ASPECT), 360);

  const compute = (panelH: number, gaps: number[]) => {
    let y = Math.round(pad * 0.66);
    const headerTop = y;
    y += 17;
    const rule1Y = y;
    y = rule1Y + 1 + gaps[0];
    const titleTop = y;
    y += titleH;
    y += gaps[1];
    const heroTop = y;
    y += heroH;
    y += gaps[2];
    const rule2Y = y;
    y = rule2Y + 1 + gaps[3];
    const captionTop = y;
    y += captionH;
    const panelTop = y;
    y += panelH;
    let elevTop = 0;
    if (showElev) {
      y += gaps[4];
      elevTop = y;
      y += elevH;
    }
    y += gaps[5];
    const rule3Y = y;
    y = rule3Y + 1 + gaps[6];
    const metricsTop = y;
    y += metricsH;
    let memoTop = 0;
    if (noteH) {
      y += gaps[7];
      memoTop = y;
      y += noteH;
    }
    y += gaps[8];
    const footerRuleY = y;
    const footerTextY = footerRuleY + 15;
    const height = footerTextY + 14 + Math.round(pad * 0.62);
    return {
      headerTop,
      rule1Y,
      titleTop,
      heroTop,
      rule2Y,
      captionTop,
      panelTop,
      elevTop,
      rule3Y,
      metricsTop,
      memoTop,
      footerRuleY,
      footerTextY,
      panelH,
      height,
    };
  };

  let gaps = [...baseGaps];
  let panelH = maxPanelH;
  let L = compute(panelH, gaps);

  if (L.height > baseH) {
    const shrink = Math.min(L.height - baseH, Math.max(0, panelH - 220));
    if (shrink > 0) {
      panelH -= shrink;
      L = compute(panelH, gaps);
    }
  }
  if (L.height < baseH) {
    const slack = baseH - L.height;
    const add = Math.floor(slack / gaps.length);
    if (add > 0) {
      gaps = gaps.map((g) => g + add);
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
    const wash = ctx.createLinearGradient(0, 0, width * 0.55, height);
    wash.addColorStop(0, 'rgba(255,255,255,0.6)');
    wash.addColorStop(1, 'rgba(233,227,215,0.42)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);
    grain(ctx, width, height, '#3B3226', 0.05);
    ctx.fillStyle = P.accent;
    ctx.fillRect(0, 0, width, 6);
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.028)';
    ctx.lineWidth = 1;
    for (let gx = pad; gx <= width - pad; gx += 52) {
      ctx.beginPath();
      ctx.moveTo(gx + 0.5, 0);
      ctx.lineTo(gx + 0.5, height);
      ctx.stroke();
    }
    for (let gy = 0; gy <= height; gy += 52) {
      ctx.beginPath();
      ctx.moveTo(0, gy + 0.5);
      ctx.lineTo(width, gy + 0.5);
      ctx.stroke();
    }
    ctx.restore();
    grain(ctx, width, height, '#FFFFFF', 0.03);
  }

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // ── 헤더
  if (street) {
    ctx.fillStyle = P.accent;
    ctx.fillRect(pad, L.headerTop + 2, 9, 9);
    setFont(ctx, 500, 13, FONT_MONO, 2.4);
    ctx.fillStyle = P.ink;
    ctx.fillText('RUN LOG', pad + 20, L.headerTop);
  } else {
    setFont(ctx, 600, 14, FONT_MONO, 3.4);
    ctx.fillStyle = P.ink;
    ctx.fillText('PACEMASTER', pad, L.headerTop);
  }
  if (d.dateMeta) {
    setFont(ctx, 500, 11, FONT_MONO, 1.4);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(d.dateMeta, width - pad, L.headerTop + 2);
    ctx.textAlign = 'left';
  }
  hairline(ctx, pad, L.rule1Y, width - pad, P.hair, street ? 2 : 1);
  if (!street) {
    ctx.fillStyle = P.accent;
    ctx.fillRect(pad, L.rule1Y - 1, 24, 3);
  }

  // ── 제목
  setFont(ctx, street ? 800 : 700, titleFit, FONT_DISPLAY, -1.6);
  ctx.fillStyle = P.ink;
  ctx.fillText(d.title, pad, L.titleTop);

  // ── 거리 히어로
  setFont(ctx, 500, 10, FONT_MONO, street ? 4 : 3);
  ctx.fillStyle = P.muted;
  ctx.fillText('DISTANCE', pad, L.heroTop);

  const heroNumTop = L.heroTop + 24;
  setFont(ctx, street ? 800 : 700, heroSize, FONT_DISPLAY, -heroSize * 0.04);
  ctx.fillStyle = P.ink;
  ctx.fillText(d.distance, pad, heroNumTop);
  const unitSize = Math.round((compact ? 22 : 28) * scale);
  setFont(ctx, street ? 700 : 500, unitSize, street ? FONT_DISPLAY : FONT_SANS, 0);
  ctx.fillStyle = street ? P.accent : P.muted;
  ctx.fillText(street ? 'KM' : 'km', pad + distW + 12, heroNumTop + heroNumH - Math.round(unitSize * 0.72));

  if (street) {
    ctx.fillStyle = P.accent;
    ctx.fillRect(pad, heroNumTop + heroNumH + 6, Math.round(74 * scale), 5);
  }

  // ── 우측 지표 (시간·페이스)
  let sy = L.heroTop;
  d.heroRows.forEach((r, i) => {
    setFont(ctx, 500, 9.5, FONT_MONO, 2.4);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(r.labelEn, width - pad, sy);
    setFont(ctx, 700, sideValue, FONT_DISPLAY, -0.5);
    ctx.fillStyle = P.ink;
    ctx.fillText(r.value, width - pad, sy + 14);
    ctx.textAlign = 'left';
    if (street && i < d.heroRows.length - 1) {
      hairline(ctx, width - pad - 200, sy + sideRowH - 4, width - pad, P.hair, 1);
    }
    sy += sideRowH + 12;
  });

  hairline(ctx, pad, L.rule2Y, width - pad, P.hair, 1);

  // ── 코스 캡션
  const captionTop = L.captionTop;
  setFont(ctx, 600, 10, FONT_MONO, 2.8);
  ctx.fillStyle = street ? P.accent : P.inkSoft;
  ctx.fillText('COURSE MAP', pad, captionTop);
  if (d.route) {
    const rightMeta = d.route.points
      ? `GPX · ${d.route.distanceKm.toFixed(2)} km`
      : `${d.route.distanceKm.toFixed(2)} km`;
    setFont(ctx, 500, 9.5, FONT_MONO, 1.2);
    ctx.fillStyle = P.muted;
    ctx.textAlign = 'right';
    ctx.fillText(rightMeta, width - pad, captionTop + 1);
    ctx.textAlign = 'left';
  }
  hairline(ctx, pad, captionTop + 17, width - pad, P.hair, 1);
  ctx.fillStyle = P.accent;
  ctx.fillRect(pad, captionTop + 16, 16, 3);

  // ── 코스 맵
  drawMapPanel(ctx, pad, L.panelTop, avail, L.panelH, d.route, P, mapImg);

  // ── 고도
  if (showElev && d.route && L.elevTop) {
    drawElevation(ctx, pad, L.elevTop, avail, elevH, d.route, P);
  }

  // ── 지표 그리드
  hairline(ctx, pad, L.rule3Y, width - pad, P.hair, 1);
  if (rows) {
    const colW = avail / cols;
    for (let c = 1; c < cols; c++) {
      ctx.save();
      ctx.strokeStyle = P.hair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad + colW * c + 0.5, L.metricsTop - 2);
      ctx.lineTo(pad + colW * c + 0.5, L.metricsTop + metricsH - 2);
      ctx.stroke();
      ctx.restore();
    }
    d.metrics.forEach((m, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = pad + col * colW + (col > 0 ? 24 : 0);
      const cy = L.metricsTop + row * (cellH + rowGap);
      const maxW = colW - (col > 0 ? 48 : 28);

      setFont(ctx, 500, 9.5, FONT_MONO, 2.2);
      ctx.fillStyle = P.muted;
      ctx.fillText(m.labelEn, cx, cy);

      const vSize = fitFont(
        ctx,
        m.value,
        m.unit ? maxW - 42 : maxW,
        valueSize,
        700,
        FONT_DISPLAY,
        -0.5,
        12
      );
      setFont(ctx, 700, vSize, FONT_DISPLAY, -0.5);
      const vw = ctx.measureText(m.value).width;
      ctx.fillStyle = P.ink;
      ctx.fillText(m.value, cx, cy + 21);

      if (m.unit) {
        setFont(ctx, 500, 12, FONT_SANS, 0);
        ctx.fillStyle = P.muted;
        ctx.fillText(m.unit, cx + vw + 6, cy + 21 + Math.round(vSize * 0.8 - 12 * 0.72));
      }
      if (m.note) {
        setFont(ctx, 500, 9.5, FONT_MONO, 1);
        ctx.fillStyle = P.muted;
        ctx.fillText(m.note, cx, cy + 21 + Math.round(vSize * 0.82) + 4);
      }
    });
  }

  // ── 메모
  if (noteH && L.memoTop) {
    setFont(ctx, 500, 9.5, FONT_MONO, 2.8);
    ctx.fillStyle = street ? P.accent : P.inkSoft;
    ctx.fillText('MEMO', pad, L.memoTop);
    hairline(ctx, pad, L.memoTop + 16, width - pad, P.hair, 1);
    setFont(ctx, 400, 18, street ? FONT_SANS : FONT_SERIF, 0);
    ctx.fillStyle = street ? P.inkSoft : P.inkSoft;
    noteLines.forEach((ln, i) => ctx.fillText(ln, pad, L.memoTop + 28 + i * 27));
  }

  // ── 푸터
  hairline(ctx, pad, L.footerRuleY, width - pad, P.hair, 1);
  setFont(ctx, 600, 11, FONT_MONO, street ? 2.4 : 2.6);
  ctx.fillStyle = street ? P.muted : P.ink;
  ctx.fillText(street ? 'PACEMASTER ATHLETIC DEPT.' : 'PACEMASTER', pad, L.footerTextY);
  setFont(ctx, 500, 9.5, FONT_MONO, 1.4);
  ctx.fillStyle = P.dark ? '#5C6168' : P.muted;
  ctx.textAlign = 'right';
  ctx.fillText(street ? '2026' : 'RUN LOG', width - pad, L.footerTextY + 1);
  ctx.textAlign = 'left';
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

  const hasLaps = !!(session.laps && session.laps.length > 0);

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

  // Metric Selection Toggles
  const [selectedMetrics, setSelectedMetrics] = useState({
    time: true, // 훈련 소요 시간
    pace: true, // 평균 페이스
    hr: true, // 평균 / 최고 심박수
    cadence: true, // 케이던스
    shoe: !!session.shoeName, // 착용 러닝화
    calories: false, // 소모 칼로리
    date: true, // 날짜 표시
    notes: !!session.notes, // 훈련 메모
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

  // Cadence estimate from average pace (kept in sync with the text summary)
  const cadenceSpm = useMemo(() => {
    const paceParts = session.avgPace.split("'");
    const min = parseInt(paceParts[0], 10) || 5;
    const sec = parseInt(paceParts[1]?.replace('"', '') || '0', 10) || 0;
    const totalSec = min * 60 + sec;
    return Math.min(192, Math.max(168, Math.round(184 - (totalSec - 270) * 0.05)));
  }, [session.avgPace]);

  const cadenceLabel = `${cadenceSpm} spm`;

  const paceToSec = (p: string): number => {
    const m = /(\d+)\s*['’]\s*(\d+)/.exec(p || '');
    if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    const alt = /^(\d+):(\d+)$/.exec(p || '');
    if (alt) return parseInt(alt[1], 10) * 60 + parseInt(alt[2], 10);
    return 0;
  };

  const buildCardData = (): ShareCardData => {
    const weekdayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const [yy, mm, dd] = session.date.split('-').map((v) => parseInt(v, 10));
    const dateDot = `${yy}.${String(mm).padStart(2, '0')}.${String(dd).padStart(2, '0')}`;
    const weekday = !isNaN(yy) && !isNaN(mm) && !isNaN(dd)
      ? weekdayNames[new Date(yy, mm - 1, dd).getDay()]
      : '';

    // 가장 빠른 랩 한 줄만 (상세 스플릿은 카드에서 제외)
    const allLaps = (session.laps || []).filter((l) => (l.distanceKm ?? 1) >= 0.2);
    const best = allLaps.reduce<{ lap: string; pace: string; sec: number } | null>((acc, l) => {
      const s = paceToSec(l.avgPace);
      if (s <= 0) return acc;
      return !acc || s < acc.sec ? { lap: String(l.lap), pace: l.avgPace, sec: s } : acc;
    }, null);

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

    const metrics: ShareMetricData[] = [];
    if (selectedMetrics.hr) {
      metrics.push({
        key: 'hr',
        label: '심박',
        labelEn: 'HEART RATE',
        value: `${session.avgHr}`,
        unit: 'bpm',
        note: `MAX ${session.maxHr}`,
      });
    }
    if (selectedMetrics.cadence) {
      metrics.push({
        key: 'cadence',
        label: '케이던스',
        labelEn: 'CADENCE',
        value: `${cadenceSpm}`,
        unit: 'spm',
      });
    }
    if (selectedMetrics.shoe && session.shoeName) {
      metrics.push({
        key: 'shoe',
        label: '러닝화',
        labelEn: 'ROTATION',
        value: session.shoeName,
        unit: '',
      });
    }
    if (selectedMetrics.calories) {
      metrics.push({
        key: 'calories',
        label: '칼로리',
        labelEn: 'ENERGY',
        value: `${Math.round(session.totalDistanceKm * 64)}`,
        unit: 'kcal',
      });
    }
    if (best) {
      metrics.push({
        key: 'bestlap',
        label: '최고 랩',
        labelEn: 'BEST LAP',
        value: best.pace,
        unit: '',
        note: `L${best.lap}`,
      });
    }

    const heroRows: { labelEn: string; value: string }[] = [];
    if (selectedMetrics.time) heroRows.push({ labelEn: 'TOTAL TIME', value: session.totalTime });
    if (selectedMetrics.pace) heroRows.push({ labelEn: 'AVG PACE', value: `${session.avgPace}/km` });

    return {
      title: cleanTitle,
      dateMeta: selectedMetrics.date ? `${dateDot} ${weekday}` : '',
      distance: session.totalDistanceKm.toFixed(2),
      time: session.totalTime,
      pace: session.avgPace,
      avgHr: session.avgHr,
      maxHr: session.maxHr,
      cadence: cadenceLabel,
      shoe: session.shoeName || '',
      calories: `${Math.round(session.totalDistanceKm * 64)} kcal`,
      notes: selectedMetrics.notes && session.notes ? session.notes : '',
      heroRows,
      metrics,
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
  }, [theme, format, session, selectedMetrics, cleanTitle, routeData, mapImg]);

  // Handle Download PNG
  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const link = document.createElement('a');
    const safeTitle = cleanTitle.replace(/[^a-zA-Z0-9가-힣]/g, '_');
    link.download = `${session.date}_${safeTitle}_PaceMaster.png`;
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
    const lapsSummary = '';

    const parts = [
      `🏃‍♂️ [PaceMaster : Go FASTER]`,
      `🏷️ 훈련: ${cleanTitle}`,
      selectedMetrics.date ? `📅 날짜: ${session.date}` : '',
      `📍 거리: ${session.totalDistanceKm} km`,
      selectedMetrics.time ? `⏱️ 소요 시간: ${session.totalTime}` : '',
      selectedMetrics.pace ? `⚡ 평균 페이스: ${session.avgPace} /km` : '',
      selectedMetrics.hr ? `❤️ 평균/최고 심박: ${session.avgHr} / ${session.maxHr} bpm` : '',
      selectedMetrics.cadence ? `케이던스: ${cadenceLabel}（추정）` : '',
      selectedMetrics.shoe && session.shoeName ? `👟 착용 러닝화: ${session.shoeName}` : '',
      selectedMetrics.calories
        ? `🔥 소모 열량: ${Math.round(session.totalDistanceKm * 64)} kcal`
        : '',
      lapsSummary,
      selectedMetrics.notes && session.notes ? `📝 메모: ${session.notes}` : '',
      `PaceMaster Club`,
      `#PaceMaster #GoFASTER #PaceMaster #러닝 #마라톤`,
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
                      ? `코스 ${(routeData.meta?.distanceKm ?? session.totalDistanceKm).toFixed(2)}km · ${routeData.route.length}점`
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

              {/* 4. Included Metrics Toggle Selection */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>4️⃣ 카드에 포함할 훈련 데이터 선택</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {/* Time Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('time')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.time
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Timer className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>소요 시간</span>
                    </div>
                    {selectedMetrics.time ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-stone-400" />
                    )}
                  </button>

                  {/* Pace Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('pace')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.pace
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                      <span>평균 페이스</span>
                    </div>
                    {selectedMetrics.pace ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-stone-400" />
                    )}
                  </button>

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
                      <span>심박수 (평균/최대)</span>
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
                      <span>평균 케이던스</span>
                    </div>
                    {selectedMetrics.cadence ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-stone-400" />
                    )}
                  </button>

                  {/* Calories Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('calories')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.calories
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                      <span>소모 칼로리</span>
                    </div>
                    {selectedMetrics.calories ? (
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

                  {/* Date Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleMetric('date')}
                    className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                      selectedMetrics.date
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                        : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                      <span>훈련 날짜</span>
                    </div>
                    {selectedMetrics.date ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-stone-400" />
                    )}
                  </button>

                  {/* Notes Toggle (if notes available) */}
                  {session.notes && (
                    <button
                      type="button"
                      onClick={() => toggleMetric('notes')}
                      className={`p-2 rounded-xl border text-xs text-left flex items-center justify-between cursor-pointer transition-colors ${
                        selectedMetrics.notes
                          ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 font-bold'
                          : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />
                        <span>훈련 메모/코멘트</span>
                      </div>
                      {selectedMetrics.notes ? (
                        <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-stone-400" />
                      )}
                    </button>
                  )}
                </div>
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
