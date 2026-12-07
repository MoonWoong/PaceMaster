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
} from 'lucide-react';
import { TrainingSession } from '../types';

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

interface ShareLapData {
  n: string;
  pace: string;
  sec: number;
  hr: number;
  km: number;
}

interface ShareMetricData {
  key: string;
  label: string;
  labelEn: string;
  value: string;
  unit: string;
  note?: string;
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
  laps: ShareLapData[];
  fastestNo: string;
  fastSec: number;
  slowSec: number;
  heroRows: { labelEn: string; value: string }[];
  metrics: ShareMetricData[];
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

function lapRatio(l: ShareLapData, d: ShareCardData): number {
  const fast = d.fastSec;
  const slow = d.slowSec;
  if (!fast || !slow || slow <= fast || l.sec <= 0) return 1;
  const t = (l.sec - fast) / (slow - fast);
  return 0.34 + (1 - Math.min(1, Math.max(0, t))) * 0.66;
}

// ── 1. 클린 에디토리얼 ────────────────────────────────────────────────────────
function renderEditorialCard(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  baseH: number,
  d: ShareCardData,
  format: ShareFormat
): void {
  const isSquare = format === 'square';
  const scale = isSquare ? 1 : format === 'portrait' ? 1.06 : 1.14;
  const pad = Math.round(isSquare ? 72 : 80);
  const avail = width - pad * 2;

  const titleSize = Math.round(54 * scale);
  const heroSize = Math.round(166 * scale);
  const cellValue = Math.round(30 * scale);
  const lapRowH = Math.round(29 * scale);
  const lapPaceSize = Math.round(19 * scale);
  const sideValue = Math.round(32 * scale);

  // ── measure
  const headerTop = Math.round(pad * 0.72);
  const rule1Y = headerTop + 34;
  let cursor = rule1Y + 32;

  const titleFit = fitFont(ctx, d.title, avail, titleSize, 700, FONT_DISPLAY, -1.6, 24);
  const titleTop = cursor;
  const titleH = Math.round(titleFit * 1.0);
  cursor = titleTop + titleH + Math.round(26 * scale);

  setFont(ctx, 700, heroSize, FONT_DISPLAY, -heroSize * 0.035);
  const distW = ctx.measureText(d.distance).width;
  const heroNumH = Math.round(heroSize * 0.74);
  const heroLabelH = 14;
  const heroBlockH = heroLabelH + 12 + heroNumH;

  const sideRowH = 14 + 8 + Math.round(sideValue * 0.78);
  const sideH = d.heroRows.length
    ? d.heroRows.length * sideRowH + (d.heroRows.length - 1) * 14
    : 0;
  const heroH = Math.max(heroBlockH, sideH);
  const heroTop = cursor;
  cursor = heroTop + heroH + Math.round(32 * scale);

  const rule2Y = cursor;
  cursor += 1 + Math.round(26 * scale);

  const gridCols = d.metrics.length <= 1 ? 1 : d.metrics.length === 2 ? 2 : 3;
  const gridRows = Math.ceil(d.metrics.length / gridCols);
  const cellNoteH = d.metrics.some((m) => !!m.note) ? 17 : 0;
  const cellH = 13 + 10 + Math.round(cellValue * 0.78) + (cellNoteH ? 6 + cellNoteH : 0);
  const rowGap = Math.round(22 * scale);
  const gridH = gridRows ? gridRows * cellH + (gridRows - 1) * rowGap : 0;
  const gridTop = cursor;
  if (gridRows) cursor = gridTop + gridH + Math.round(30 * scale);

  let splitTop = 0;
  if (d.laps.length) {
    splitTop = cursor;
    cursor = splitTop + 26 + 14 + d.laps.length * lapRowH + Math.round(26 * scale);
  }

  let notesTop = 0;
  let noteLines: string[] = [];
  if (d.notes) {
    setFont(ctx, 400, 19, FONT_SERIF, 0);
    noteLines = wrapLines(ctx, d.notes, avail - 8, 2);
    notesTop = cursor;
    cursor = notesTop + 18 + noteLines.length * 27 + 22;
  }

  const footerH = 62;
  const height = Math.max(baseH, Math.round(cursor + footerH + pad * 0.45));
  const footerRuleY = height - Math.round(pad * 0.78) - 22;
  const footerY = footerRuleY + 16;

  if (height === baseH) {
    const slack = baseH - (cursor + footerH);
    if (slack > 70) {
      const shift = Math.min(Math.round(slack * 0.7), 560);
      if (d.laps.length) splitTop += shift;
      if (d.notes) notesTop += shift;
    }
  }

  // ── paint
  canvas.width = width;
  canvas.height = height;

  ctx.fillStyle = ED.paper;
  ctx.fillRect(0, 0, width, height);
  const wash = ctx.createLinearGradient(0, 0, width * 0.55, height);
  wash.addColorStop(0, 'rgba(255,255,255,0.6)');
  wash.addColorStop(1, 'rgba(233,227,215,0.42)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);
  grain(ctx, width, height, '#3B3226', 0.05);

  ctx.fillStyle = ED.accent;
  ctx.fillRect(0, 0, width, 6);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // header
  setFont(ctx, 600, 15, FONT_MONO, 3.4);
  ctx.fillStyle = ED.ink;
  ctx.fillText('PACEMASTER', pad, headerTop);
  if (d.dateMeta) {
    setFont(ctx, 500, 12, FONT_MONO, 1.6);
    ctx.fillStyle = ED.muted;
    ctx.textAlign = 'right';
    ctx.fillText(d.dateMeta, width - pad, headerTop + 2);
    ctx.textAlign = 'left';
  }
  hairline(ctx, pad, rule1Y, width - pad, ED.hair, 1);
  ctx.fillStyle = ED.accent;
  ctx.fillRect(pad, rule1Y - 1, 24, 3);

  // title
  setFont(ctx, 700, titleFit, FONT_DISPLAY, -1.6);
  ctx.fillStyle = ED.ink;
  ctx.fillText(d.title, pad, titleTop);

  // hero distance
  setFont(ctx, 500, 11, FONT_MONO, 3);
  ctx.fillStyle = ED.muted;
  ctx.fillText('DISTANCE', pad, heroTop);

  const heroNumTop = heroTop + heroLabelH + 12;
  setFont(ctx, 700, heroSize, FONT_DISPLAY, -heroSize * 0.035);
  ctx.fillStyle = ED.ink;
  ctx.fillText(d.distance, pad, heroNumTop);
  setFont(ctx, 500, Math.round(28 * scale), FONT_SANS, 0);
  ctx.fillStyle = ED.muted;
  ctx.fillText('km', pad + distW + 10, heroNumTop + heroNumH - Math.round(28 * scale * 0.72));

  // hero side rows (time / pace)
  let sy = heroTop;
  d.heroRows.forEach((r) => {
    setFont(ctx, 500, 10, FONT_MONO, 2.4);
    ctx.fillStyle = ED.muted;
    ctx.textAlign = 'right';
    ctx.fillText(r.labelEn, width - pad, sy);
    setFont(ctx, 700, sideValue, FONT_DISPLAY, -0.6);
    ctx.fillStyle = ED.ink;
    ctx.fillText(r.value, width - pad, sy + 16);
    sy += sideRowH + 14;
  });
  ctx.textAlign = 'left';

  hairline(ctx, pad, rule2Y, width - pad, ED.hair, 1);

  // metrics grid
  if (gridRows) {
    const colW = avail / gridCols;
    for (let k = 1; k < gridCols; k++) {
      hairline(ctx, pad + colW * k, gridTop - 4, pad + colW * k, gridTop + gridH + 4, ED.hair, 1);
    }
    d.metrics.forEach((m, i) => {
      const col = i % gridCols;
      const row = Math.floor(i / gridCols);
      const cx = pad + col * colW + (col > 0 ? 24 : 0);
      const cy = gridTop + row * (cellH + rowGap);
      const maxW = colW - (col > 0 ? 48 : 30);

      setFont(ctx, 500, 10, FONT_MONO, 2.4);
      ctx.fillStyle = ED.muted;
      ctx.fillText(m.labelEn, cx, cy);

      const vs = fitFont(ctx, m.value, m.unit ? maxW - 46 : maxW, cellValue, 700, FONT_DISPLAY, -0.6, 13);
      setFont(ctx, 700, vs, FONT_DISPLAY, -0.6);
      const vw = ctx.measureText(m.value).width;
      ctx.fillStyle = ED.ink;
      ctx.fillText(m.value, cx, cy + 23);

      if (m.unit) {
        setFont(ctx, 500, 14, FONT_SANS, 0);
        ctx.fillStyle = ED.muted;
        ctx.fillText(m.unit, cx + vw + 7, cy + 23 + Math.round(vs * 0.78 - 14 * 0.72));
      }
      if (m.note && cellNoteH) {
        setFont(ctx, 500, 10, FONT_MONO, 1);
        ctx.fillStyle = ED.muted;
        ctx.fillText(m.note, cx, cy + 23 + Math.round(vs * 0.78) + 4);
      }
    });
  }

  // splits
  if (d.laps.length) {
    setFont(ctx, 500, 12, FONT_MONO, 3);
    ctx.fillStyle = ED.inkSoft;
    ctx.fillText('SPLITS', pad, splitTop);

    const fastestLap = d.laps.find((l) => l.n === d.fastestNo);
    const rightMeta = `${d.laps.length} LAPS${fastestLap ? `   FASTEST L${fastestLap.n} · ${fastestLap.pace}` : ''}`;
    setFont(ctx, 500, 10, FONT_MONO, 1.2);
    ctx.fillStyle = ED.muted;
    ctx.textAlign = 'right';
    ctx.fillText(rightMeta, width - pad, splitTop + 2);
    ctx.textAlign = 'left';
    hairline(ctx, pad, splitTop + 24, width - pad, ED.hair, 1);

    const laneX = pad + 44;
    const laneW = avail - 44 - 158;
    const rowsTop = splitTop + 24 + 12;

    d.laps.forEach((l, i) => {
      const ry = rowsTop + i * lapRowH;
      const midY = ry + lapRowH / 2;
      const isBest = l.n === d.fastestNo;

      setFont(ctx, 500, 11, FONT_MONO, 1.2);
      ctx.fillStyle = isBest ? ED.accent : ED.muted;
      ctx.fillText(`L${l.n.padStart(2, '0')}`, pad, midY - 7);

      ctx.fillStyle = ED.track;
      rrPath(ctx, laneX, midY - 2.5, laneW, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = isBest ? ED.accent : ED.ink;
      rrPath(ctx, laneX, midY - 2.5, Math.max(8, laneW * lapRatio(l, d)), 5, 2.5);
      ctx.fill();

      setFont(ctx, 700, lapPaceSize, FONT_DISPLAY, -0.4);
      ctx.fillStyle = isBest ? ED.accent : ED.ink;
      ctx.textAlign = 'right';
      ctx.fillText(l.pace, width - pad - 66, midY - lapPaceSize * 0.4);

      if (l.hr) {
        setFont(ctx, 500, 10, FONT_MONO, 0.4);
        ctx.fillStyle = ED.muted;
        ctx.fillText(`${l.hr}`, width - pad, midY - 6);
      }
      ctx.textAlign = 'left';

      if (i < d.laps.length - 1) {
        hairline(ctx, pad, ry + lapRowH, width - pad, 'rgba(222,218,208,0.55)', 1);
      }
    });
  }

  // memo
  if (d.notes && noteLines.length) {
    setFont(ctx, 500, 10, FONT_MONO, 3);
    ctx.fillStyle = ED.accent;
    ctx.fillText('MEMO', pad, notesTop);
    hairline(ctx, pad, notesTop + 18, width - pad, 'rgba(222,218,208,0.8)', 1);
    setFont(ctx, 400, 19, FONT_SERIF, 0);
    ctx.fillStyle = ED.inkSoft;
    noteLines.forEach((ln, i) => ctx.fillText(ln, pad, notesTop + 30 + i * 27));
  }

  // footer
  hairline(ctx, pad, footerRuleY, width - pad, ED.hair, 1);
  setFont(ctx, 600, 12, FONT_MONO, 2.6);
  ctx.fillStyle = ED.ink;
  ctx.fillText('PACEMASTER', pad, footerY);
  setFont(ctx, 500, 10, FONT_MONO, 1.4);
  ctx.fillStyle = ED.muted;
  ctx.textAlign = 'right';
  ctx.fillText('RUN LOG', width - pad, footerY + 2);
  ctx.textAlign = 'left';
}

// ── 2. 스트릿 크루 ────────────────────────────────────────────────────────────
function renderStreetCard(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  baseH: number,
  d: ShareCardData,
  format: ShareFormat
): void {
  const isSquare = format === 'square';
  const scale = isSquare ? 1 : format === 'portrait' ? 1.06 : 1.14;
  const pad = Math.round(isSquare ? 68 : 78);
  const avail = width - pad * 2;

  const titleSize = Math.round(62 * scale);
  const heroSize = Math.round(174 * scale);
  const specValue = Math.round(24 * scale);
  const lapRowH = Math.round(28 * scale);

  const headerTop = Math.round(pad * 0.8);
  const rule1Y = headerTop + 32;
  let cursor = rule1Y + 30;

  const titleFit = fitFont(ctx, d.title, avail, titleSize, 800, FONT_DISPLAY, -1.8, 26);
  const titleTop = cursor;
  cursor = titleTop + Math.round(titleFit * 1.0) + Math.round(26 * scale);

  setFont(ctx, 800, heroSize, FONT_DISPLAY, -heroSize * 0.04);
  const distW = ctx.measureText(d.distance).width;
  const heroLabelH = 14;
  const heroNumH = Math.round(heroSize * 0.8);
  const heroBlockH = heroLabelH + 14 + heroNumH + 24;
  const sideRowH = 12 + 8 + 28;
  const sideH = d.heroRows.length ? d.heroRows.length * sideRowH + (d.heroRows.length - 1) * 16 : 0;
  const heroH = Math.max(heroBlockH, sideH);
  const heroTop = cursor;
  cursor = heroTop + heroH + Math.round(26 * scale);

  const rule2Y = cursor;
  cursor += 1 + Math.round(22 * scale);

  const specRows = d.metrics.length;
  const specRowH = 38;
  const specH = specRows ? specRows * specRowH : 0;
  const specTop = cursor;
  if (specRows) cursor = specTop + specH + Math.round(22 * scale);

  let splitTop = 0;
  if (d.laps.length) {
    splitTop = cursor;
    cursor = splitTop + 26 + 10 + d.laps.length * lapRowH + Math.round(22 * scale);
  }

  let notesTop = 0;
  let noteLines: string[] = [];
  if (d.notes) {
    setFont(ctx, 400, 17, FONT_SANS, 0);
    noteLines = wrapLines(ctx, d.notes, avail, 2);
    notesTop = cursor;
    cursor = notesTop + 18 + noteLines.length * 26 + 22;
  }

  const footerH = 60;
  const height = Math.max(baseH, Math.round(cursor + footerH + pad * 0.4));
  const footerRuleY = height - Math.round(pad * 0.72) - 20;
  const footerY = footerRuleY + 14;

  if (height === baseH) {
    const slack = baseH - (cursor + footerH);
    if (slack > 70) {
      const shift = Math.min(Math.round(slack * 0.7), 560);
      if (d.laps.length) splitTop += shift;
      if (d.notes) notesTop += shift;
    }
  }

  canvas.width = width;
  canvas.height = height;

  ctx.fillStyle = ST.bg;
  ctx.fillRect(0, 0, width, height);

  // fine grid + grain (matte, no glow)
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.028)';
  ctx.lineWidth = 1;
  for (let x = pad; x <= width - pad; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 52) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();
  grain(ctx, width, height, '#FFFFFF', 0.035);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // header
  ctx.fillStyle = ST.acid;
  ctx.fillRect(pad, headerTop + 2, 9, 9);
  setFont(ctx, 500, 14, FONT_MONO, 2.4);
  ctx.fillStyle = ST.ink;
  ctx.fillText(d.dateMeta ? 'RUN LOG' : 'RUN LOG', pad + 20, headerTop);
  if (d.dateMeta) {
    setFont(ctx, 500, 14, FONT_MONO, 2.4);
    ctx.fillStyle = ST.muted;
    ctx.textAlign = 'right';
    ctx.fillText(d.dateMeta, width - pad, headerTop);
    ctx.textAlign = 'left';
  }
  hairline(ctx, pad, rule1Y, width - pad, ST.hair, 2);

  // title
  setFont(ctx, 800, titleFit, FONT_DISPLAY, -1.8);
  ctx.fillStyle = ST.ink;
  ctx.fillText(d.title, pad, titleTop);

  // hero distance
  setFont(ctx, 500, 10, FONT_MONO, 4);
  ctx.fillStyle = ST.muted;
  ctx.fillText('DISTANCE', pad, heroTop);

  const heroNumTop = heroTop + heroLabelH + 14;
  setFont(ctx, 800, heroSize, FONT_DISPLAY, -heroSize * 0.04);
  ctx.fillStyle = ST.ink;
  ctx.fillText(d.distance, pad, heroNumTop);
  setFont(ctx, 700, Math.round(30 * scale), FONT_DISPLAY, 1);
  ctx.fillStyle = ST.acid;
  ctx.fillText('KM', pad + distW + 12, heroNumTop + heroNumH - Math.round(30 * scale * 0.72));

  ctx.fillStyle = ST.acid;
  ctx.fillRect(pad, heroNumTop + heroNumH + 6, Math.round(76 * scale), 6);

  // hero side specs
  let sy = heroTop;
  d.heroRows.forEach((r, i) => {
    setFont(ctx, 500, 10, FONT_MONO, 2.6);
    ctx.fillStyle = ST.muted;
    ctx.textAlign = 'right';
    ctx.fillText(r.labelEn, width - pad, sy);
    setFont(ctx, 700, Math.round(30 * scale), FONT_DISPLAY, -0.5);
    ctx.fillStyle = ST.ink;
    ctx.fillText(r.value, width - pad, sy + 14);
    ctx.textAlign = 'left';
    if (i < d.heroRows.length - 1) {
      hairline(ctx, width - pad - 210, sy + sideRowH - 4, width - pad, ST.hair, 1);
    }
    sy += sideRowH + 16;
  });

  hairline(ctx, pad, rule2Y, width - pad, ST.hair, 1);

  // spec table (full-width spec sheet rows)
  if (specRows) {
    d.metrics.forEach((m, i) => {
      const ry = specTop + i * specRowH;

      setFont(ctx, 500, 10, FONT_MONO, 2.2);
      ctx.fillStyle = ST.muted;
      ctx.fillText(m.labelEn, pad, ry + 15);
      const labelW = ctx.measureText(m.labelEn).width;

      if (m.note) {
        setFont(ctx, 500, 9, FONT_MONO, 1.2);
        ctx.fillStyle = ST.dim;
        ctx.fillText(m.note, pad + labelW + 14, ry + 16);
      }

      const unitText = m.unit ? m.unit.toUpperCase() : '';
      let unitW = 0;
      if (unitText) {
        setFont(ctx, 500, 11, FONT_MONO, 1.2);
        unitW = ctx.measureText(unitText).width;
      }

      const maxW = avail - labelW - (m.note ? 96 : 16) - unitW - 32;
      const vs = fitFont(ctx, m.value, Math.max(120, maxW), Math.round(26 * scale), 700, FONT_DISPLAY, -0.4, 11);

      if (unitText) {
        setFont(ctx, 500, 11, FONT_MONO, 1.2);
        ctx.fillStyle = ST.muted;
        ctx.textAlign = 'right';
        ctx.fillText(unitText, width - pad, ry + 16);
      }

      setFont(ctx, 700, vs, FONT_DISPLAY, -0.4);
      ctx.fillStyle = ST.ink;
      ctx.textAlign = 'right';
      ctx.fillText(m.value, width - pad - (unitW ? unitW + 8 : 0), ry + 12);
      ctx.textAlign = 'left';

      hairline(ctx, pad, ry + specRowH - 1, width - pad, ST.hair, 1);
    });
  }

  // splits
  if (d.laps.length) {
    setFont(ctx, 500, 11, FONT_MONO, 3);
    ctx.fillStyle = ST.acid;
    ctx.fillText('SPLITS', pad, splitTop);
    const fastestLap = d.laps.find((l) => l.n === d.fastestNo);
    setFont(ctx, 500, 10, FONT_MONO, 1.2);
    ctx.fillStyle = ST.muted;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${d.laps.length} LAPS${fastestLap ? `   BEST L${fastestLap.n} ${fastestLap.pace}` : ''}`,
      width - pad,
      splitTop + 1
    );
    ctx.textAlign = 'left';
    hairline(ctx, pad, splitTop + 22, width - pad, ST.hair, 1);

    const laneX = pad + 44;
    const laneW = avail - 44 - 152;
    const rowsTop = splitTop + 22 + 10;

    d.laps.forEach((l, i) => {
      const ry = rowsTop + i * lapRowH;
      const midY = ry + lapRowH / 2;
      const isBest = l.n === d.fastestNo;

      setFont(ctx, 500, 10, FONT_MONO, 1.2);
      ctx.fillStyle = isBest ? ST.acid : ST.dim;
      ctx.fillText(`L${l.n.padStart(2, '0')}`, pad, midY - 6);

      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      rrPath(ctx, laneX, midY - 3, laneW, 6, 3);
      ctx.fill();
      ctx.fillStyle = isBest ? ST.acid : ST.bar;
      rrPath(ctx, laneX, midY - 3, Math.max(8, laneW * lapRatio(l, d)), 6, 3);
      ctx.fill();

      setFont(ctx, 700, Math.round(18 * scale), FONT_DISPLAY, 0);
      ctx.fillStyle = ST.ink;
      ctx.textAlign = 'right';
      ctx.fillText(l.pace, width - pad - 58, midY - 9);

      if (l.hr) {
        setFont(ctx, 500, 10, FONT_MONO, 0.4);
        ctx.fillStyle = ST.muted;
        ctx.fillText(`${l.hr}`, width - pad, midY - 5);
      }
      ctx.textAlign = 'left';

      if (i < d.laps.length - 1) hairline(ctx, pad, ry + lapRowH, width - pad, ST.hair, 1);
    });
  }

  // note
  if (d.notes && noteLines.length) {
    setFont(ctx, 500, 10, FONT_MONO, 3);
    ctx.fillStyle = ST.acid;
    ctx.fillText('NOTE', pad, notesTop);
    setFont(ctx, 400, 17, FONT_SANS, 0);
    ctx.fillStyle = '#C7CAC4';
    noteLines.forEach((ln, i) => ctx.fillText(ln, pad, notesTop + 20 + i * 26));
  }

  // footer
  hairline(ctx, pad, footerRuleY, width - pad, ST.hair, 1);
  setFont(ctx, 500, 10, FONT_MONO, 2.6);
  ctx.fillStyle = ST.muted;
  ctx.fillText('PACEMASTER ATHLETIC DEPT.', pad, footerY);
  ctx.textAlign = 'right';
  ctx.fillStyle = ST.dim;
  ctx.fillText('2026', width - pad, footerY);
  ctx.textAlign = 'left';
}

interface TrainingShareModalProps {
  session: TrainingSession;
  vdot?: number;
  runnerTierName?: string;
  onClose: () => void;
}

export type ShareFormat = 'square' | 'portrait' | 'story';
export type LapDisplayMode = 'all' | 'first5' | 'none';

export const TrainingShareModal: React.FC<TrainingShareModalProps> = ({
  session,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [theme, setTheme] = useState<'editorial' | 'street'>('editorial');
  const [format, setFormat] = useState<ShareFormat>('square'); // square (1080x1080), portrait (1080x1350), story (1080x1920)
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [shareSupported, setShareSupported] = useState(false);

  const hasLaps = !!(session.laps && session.laps.length > 0);
  const [lapDisplayMode, setLapDisplayMode] = useState<LapDisplayMode>(hasLaps ? 'all' : 'none');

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
    laps: hasLaps, // 랩 스플릿
    notes: !!session.notes, // 훈련 메모
  });

  const toggleMetric = (key: keyof typeof selectedMetrics) => {
    setSelectedMetrics((prev) => {
      const nextVal = !prev[key];
      if (key === 'laps') {
        setLapDisplayMode(nextVal ? 'all' : 'none');
      }
      return { ...prev, [key]: nextVal };
    });
  };

  const handleSetLapDisplayMode = (mode: LapDisplayMode) => {
    setLapDisplayMode(mode);
    setSelectedMetrics((prev) => ({
      ...prev,
      laps: mode !== 'none',
    }));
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

    // 아주 짧은 마지막 조각(예: 0.03km)은 스플릿 그래프에서 제외
    const allLaps = (session.laps || []).filter((l) => (l.distanceKm ?? 1) >= 0.2);
    const shownLaps = selectedMetrics.laps && lapDisplayMode === 'first5' ? allLaps.slice(0, 5) : allLaps;
    const laps: ShareLapData[] =
      selectedMetrics.laps && lapDisplayMode !== 'none'
        ? shownLaps.map((l) => ({
            n: String(l.lap),
            pace: l.avgPace,
            sec: paceToSec(l.avgPace),
            hr: l.avgHr,
            km: l.distanceKm,
          }))
        : [];

    let fastSec = 0;
    let slowSec = 0;
    let fastestNo = '';
    allLaps.forEach((l) => {
      const s = paceToSec(l.avgPace);
      if (s <= 0) return;
      if (!fastSec || s < fastSec) {
        fastSec = s;
        fastestNo = String(l.lap);
      }
      if (s > slowSec) slowSec = s;
    });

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
      laps,
      fastestNo,
      fastSec,
      slowSec,
      heroRows,
      metrics,
    };
  };

  // Render Card to Canvas
  const renderCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 1080;
    const baseHeight = format === 'square' ? 1080 : format === 'portrait' ? 1350 : 1920;
    const data = buildCardData();

    if (theme === 'street') {
      renderStreetCard(canvas, ctx, width, baseHeight, data, format);
    } else {
      renderEditorialCard(canvas, ctx, width, baseHeight, data, format);
    }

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
  }, [theme, format, session, selectedMetrics, lapDisplayMode, cleanTitle]);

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
    const lapsSummary =
      selectedMetrics.laps && lapDisplayMode !== 'none' && session.laps && session.laps.length > 0
        ? `📊 랩 스플릿(${lapDisplayMode === 'all' ? `총 ${session.laps.length}개 전체` : '5개 요약'}):\n` +
          (lapDisplayMode === 'all' ? session.laps : session.laps.slice(0, 5))
            .map((l) => `  · L${l.lap}: ${l.avgPace}/km (${l.avgHr || '-'}bpm)`)
            .join('\n')
        : '';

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
                  미리보기 ({format === 'square' ? '1:1 피드 1080x1080' : format === 'portrait' ? '4:5 인스타 피드 1080x1350' : '9:16 스토리 1080x1920'})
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
                    <span>4:5 세로</span>
                    <span className="text-[10px] font-normal opacity-80">(인스타 피드)</span>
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

              {/* 3. Laps Options */}
              {hasLaps && (
                <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750">
                  <label className="block text-xs font-bold text-stone-800 dark:text-stone-200 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <BarChart2 className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                      <span>3️⃣ 랩 스플릿 구간 표시 ({session.laps.length}개 랩)</span>
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-bold">
                      {lapDisplayMode === 'all'
                        ? '전체 표시'
                        : lapDisplayMode === 'first5'
                        ? '5개 요약'
                        : '미포함(안넣기)'}
                    </span>
                  </label>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mb-2">
                    모든 랩을 빠짐없이 다 넣거나, 5개만 요약하거나, 아예 안 넣을 수 있습니다.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSetLapDisplayMode('all')}
                      className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-0.5 ${
                        lapDisplayMode === 'all'
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 shadow-2xs'
                          : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                      }`}
                    >
                      <span>전체 랩 표시</span>
                      <span className="text-[10px] font-normal opacity-80">({session.laps.length}개 모두)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetLapDisplayMode('first5')}
                      className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-0.5 ${
                        lapDisplayMode === 'first5'
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 shadow-2xs'
                          : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                      }`}
                    >
                      <span>주요 5개 랩</span>
                      <span className="text-[10px] font-normal opacity-80">(5개 요약)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetLapDisplayMode('none')}
                      className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-0.5 ${
                        lapDisplayMode === 'none'
                          ? 'bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-300 border-rose-300 dark:border-rose-800 shadow-2xs'
                          : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                      }`}
                    >
                      <span>표시 안 함</span>
                      <span className="text-[10px] font-normal opacity-80">(구간 제외)</span>
                    </button>
                  </div>
                </div>
              )}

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
