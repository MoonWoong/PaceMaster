/**
 * Garmin Connect TCX (TrainingCenterDatabase v2 XML) 파서
 *
 * · parseTcx: TCX XML 텍스트에서 활동 요약, 랩, 리샘플링된 경로/고도, 심박존 체류 시간(초)을 추출
 */

import { haversineM, kstHhMm, resampleRoute } from './gpx';
import { minettiCostRatio } from './gap';
import { calculateHeartRateZones, formatPace } from './vdot';
import type { HrZoneSeconds, TrainingLap, TrainingRouteMeta } from '../types';

export interface ParseTcxOptions {
  maxHr?: number;
  thresholdHr?: number;
}

export interface TcxRouteMeta extends TrainingRouteMeta {
  source: 'tcx';
  elevationGainM: number;
  minElevM: number;
  maxElevM: number;
  points: number;
}

export interface ParsedTcx {
  date: string;
  startTime?: string;
  title?: string;
  /** 가민 메모(TCX <Notes>) — 제목으로 덮어쓰지 않고 별도 보관 */
  notes?: string;
  totalDistanceKm: number;
  totalTime: string;
  avgPace: string;
  gap?: string;
  gapSeconds?: number;
  avgHr: number;
  maxHr: number;
  laps: TrainingLap[];
  route: number[];
  routeElevation: number[];
  routeMeta: TcxRouteMeta;
  hrZoneSeconds: HrZoneSeconds;
}

interface RawTrackpoint {
  timeMs: number;
  hr?: number;
  distM?: number;
  altM?: number;
  pos?: [number, number];
}

function getLocalName(el: Element): string {
  return el.localName || el.nodeName.split(':').pop() || '';
}

function getDirectChildren(parent: Element | Document, localName: string): Element[] {
  const out: Element[] = [];
  const nodes = parent.childNodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (getLocalName(el) === localName) out.push(el);
  }
  return out;
}

function getDirectChild(parent: Element | Document, localName: string): Element | undefined {
  return getDirectChildren(parent, localName)[0];
}

function getTags(parent: Document | Element, localName: string): Element[] {
  const byNs = parent.getElementsByTagNameNS('*', localName);
  if (byNs.length > 0) return Array.from(byNs);
  return Array.from(parent.getElementsByTagName(localName));
}

function readFiniteNumber(parent: Element, localName: string): number | undefined {
  const el = getDirectChild(parent, localName);
  if (!el) return undefined;
  const n = parseFloat((el.textContent || '').trim());
  return isFinite(n) ? n : undefined;
}

function readBpm(parent: Element, localName: string): number | undefined {
  const el = getDirectChild(parent, localName);
  if (!el) return undefined;
  const valEl = getDirectChild(el, 'Value');
  const raw = (valEl?.textContent ?? el.textContent ?? '').trim();
  const n = parseFloat(raw);
  return isFinite(n) && n > 0 ? n : undefined;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatHhMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(isFinite(totalSeconds) ? totalSeconds : 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** ISO 시각 → Asia/Seoul 기준 "YYYY-MM-DD" (잘못된 값이면 undefined) */
function kstYyyyMmDd(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (y && m && day) return `${y}-${m}-${day}`;
  } catch {
    const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    const y = kst.getUTCFullYear();
    const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const day = String(kst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return undefined;
}

function haversinePathM(coords: [number, number][]): number {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    sum += haversineM(coords[i - 1], coords[i]);
  }
  return sum;
}

function parseTrackpointElement(tpEl: Element): RawTrackpoint {
  const timeText = getDirectChild(tpEl, 'Time')?.textContent?.trim();
  const timeMs = timeText ? Date.parse(timeText) : NaN;
  const hr = readBpm(tpEl, 'HeartRateBpm');
  const distM = readFiniteNumber(tpEl, 'DistanceMeters');
  const altM = readFiniteNumber(tpEl, 'AltitudeMeters');

  let pos: [number, number] | undefined;
  const posEl = getDirectChild(tpEl, 'Position');
  if (posEl) {
    const lat = readFiniteNumber(posEl, 'LatitudeDegrees');
    const lng = readFiniteNumber(posEl, 'LongitudeDegrees');
    if (lat !== undefined && lng !== undefined) {
      pos = [lat, lng];
    }
  }

  return { timeMs, hr, distM, altM, pos };
}

function extractActivityNotes(activityEl: Element): string | undefined {
  const notes = getDirectChild(activityEl, 'Notes')?.textContent?.trim();
  return notes || undefined;
}

/**
 * 활동 제목: <Name> 우선 → <Training><Plan><Name> → <Notes> 순.
 * 예전에는 <Notes>(사용자가 적은 소감 메모)를 제목보다 먼저 써서 제목이 메모로 덮였다.
 */
function extractActivityTitle(activityEl: Element): string | undefined {
  const name = getDirectChild(activityEl, 'Name')?.textContent?.trim();
  if (name) return name;

  const trainingEl = getDirectChild(activityEl, 'Training');
  const planEl = trainingEl ? getDirectChild(trainingEl, 'Plan') : undefined;
  const planName = planEl ? getDirectChild(planEl, 'Name')?.textContent?.trim() : undefined;
  if (planName) return planName;

  // <Name>·<Plan><Name>이 모두 없을 때만 예전처럼 메모를 제목으로 대신한다.
  const notes = extractActivityNotes(activityEl);
  if (notes) return notes;

  return undefined;
}

function classifyHrZone(
  hr: number,
  zones: ReturnType<typeof calculateHeartRateZones>
): keyof HrZoneSeconds {
  const z2Min = zones[1]?.minHr ?? 0;
  const z3Min = zones[2]?.minHr ?? 0;
  const z4Min = zones[3]?.minHr ?? 0;
  const z5Min = zones[4]?.minHr ?? 0;

  if (hr >= z5Min) return 'z5';
  if (hr >= z4Min) return 'z4';
  if (hr >= z3Min) return 'z3';
  if (hr >= z2Min) return 'z2';
  return 'z1';
}

const MIN_GAP_SEGMENT_M = 3;

interface GapAccum {
  validDistM: number;
  equivDistM: number;
}

/**
 * 트랙포인트 열의 인접 구간(d >= 3m, 고도 존재)마다 Minetti(2002) 평지 환산 거리를 누적한다.
 * 고도가 없는 지점은 기준점을 초기화해 제외하고, d < 3m 인 1초 간격/정지 구간은 3m 이상 이동할 때까지 합쳐 계산한다.
 */
function accumulateTrackGap(points: RawTrackpoint[], acc: GapAccum): void {
  let anchor: { altM: number; distM?: number } | null = null;
  let prevTp: RawTrackpoint | null = null;
  let pendingDistM = 0;

  for (const tp of points) {
    if (tp.altM === undefined || !isFinite(tp.altM)) {
      anchor = null;
      prevTp = tp;
      pendingDistM = 0;
      continue;
    }

    if (anchor === null) {
      anchor = { altM: tp.altM, distM: tp.distM };
      prevTp = tp;
      pendingDistM = 0;
      continue;
    }

    let stepD = 0;
    if (prevTp && prevTp.distM !== undefined && tp.distM !== undefined) {
      const diff = tp.distM - prevTp.distM;
      if (isFinite(diff) && diff > 0) stepD = diff;
    }
    if (stepD <= 0 && prevTp?.pos && tp.pos) {
      const h = haversineM(prevTp.pos, tp.pos);
      if (isFinite(h) && h > 0) stepD = h;
    }

    pendingDistM += stepD;
    prevTp = tp;

    let segD = pendingDistM;
    if (anchor.distM !== undefined && tp.distM !== undefined) {
      const diff = tp.distM - anchor.distM;
      if (isFinite(diff) && diff > 0) segD = diff;
    }

    if (segD < MIN_GAP_SEGMENT_M) {
      continue;
    }

    const dh = tp.altM - anchor.altM;
    const ratio = minettiCostRatio(dh / segD);
    acc.validDistM += segD;
    acc.equivDistM += segD * ratio;

    anchor = { altM: tp.altM, distM: tp.distM };
    pendingDistM = 0;
  }
}

function computeGapFromAccum(
  acc: GapAccum,
  refDistM: number,
  timeSec: number
): { gap: string; gapSeconds: number } | undefined {
  if (
    refDistM <= 0 ||
    timeSec <= 0 ||
    acc.validDistM <= 0 ||
    acc.equivDistM <= 0 ||
    acc.validDistM < refDistM * 0.5
  ) {
    return undefined;
  }

  const costFactor = acc.equivDistM / acc.validDistM;
  const flatEquivDistM = refDistM * costFactor;
  if (flatEquivDistM <= 0) return undefined;

  const gapSeconds = timeSec / (flatEquivDistM / 1000);
  if (!isFinite(gapSeconds) || gapSeconds <= 0) return undefined;

  const formatted = formatPace(gapSeconds);
  if (formatted === "-'--\"") return undefined;

  return { gap: formatted, gapSeconds };
}

/** Garmin Connect TCX XML 텍스트를 파싱해 PaceMaster 데이터 구조로 변환 */
export function parseTcx(xml: string, opts?: ParseTcxOptions): ParsedTcx {
  if (!xml || !xml.trim()) {
    throw new Error('TCX 파일 내용이 비어 있습니다.');
  }

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, 'application/xml');
  } catch {
    throw new Error('TCX XML을 파싱할 수 없습니다.');
  }

  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('TCX XML 형식을 읽을 수 없습니다.');
  }

  const activities = getTags(doc, 'Activity');
  if (activities.length === 0) {
    throw new Error('TCX 파일에서 활동(Activity) 정보를 찾을 수 없습니다.');
  }

  const activityEl = activities[0];
  const lapEls = getDirectChildren(activityEl, 'Lap');

  const allTrackpoints: RawTrackpoint[] = [];
  const allTpHrs: number[] = [];
  const rawPoints: [number, number][] = [];
  const rawElevations: (number | null)[] = [];
  const elevationsForResample: number[] = [];
  let lastValidElev: number | null = null;
  let lastTpDistM: number | undefined;

  interface RawLapSummary {
    timeSec: number;
    distM: number;
    hasLapDist: boolean;
    lapAvgHr?: number;
    lapMaxHr?: number;
    tpAvgHr?: number;
    tpMaxHr?: number;
    avgGap?: string;
  }

  const rawLaps: RawLapSummary[] = [];
  const sessionGapAcc: GapAccum = { validDistM: 0, equivDistM: 0 };

  const collectTrackpoint = (tp: RawTrackpoint) => {
    allTrackpoints.push(tp);
    if (tp.hr !== undefined) allTpHrs.push(tp.hr);
    if (tp.distM !== undefined && tp.distM >= 0) lastTpDistM = tp.distM;
    if (tp.altM !== undefined) lastValidElev = tp.altM;
    if (tp.pos) {
      rawPoints.push(tp.pos);
      rawElevations.push(tp.altM ?? null);
      elevationsForResample.push(tp.altM ?? lastValidElev ?? 0);
    }
  };

  if (lapEls.length > 0) {
    for (const lapEl of lapEls) {
      const lapTimeAttr = readFiniteNumber(lapEl, 'TotalTimeSeconds');
      const lapDistAttr = readFiniteNumber(lapEl, 'DistanceMeters');
      const lapAvgHr = readBpm(lapEl, 'AverageHeartRateBpm');
      const lapMaxHr = readBpm(lapEl, 'MaximumHeartRateBpm');

      const lapHrs: number[] = [];
      const lapCoords: [number, number][] = [];
      const lapGapAcc: GapAccum = { validDistM: 0, equivDistM: 0 };
      let lapFirstTimeMs = NaN;
      let lapLastTimeMs = NaN;
      let lapFirstDistM: number | undefined;
      let lapLastDistM: number | undefined;

      const trackEls = getDirectChildren(lapEl, 'Track');
      for (const trackEl of trackEls) {
        const tpEls = getDirectChildren(trackEl, 'Trackpoint');
        const trackPoints: RawTrackpoint[] = [];
        for (const tpEl of tpEls) {
          const tp = parseTrackpointElement(tpEl);
          collectTrackpoint(tp);
          trackPoints.push(tp);
          if (tp.hr !== undefined) lapHrs.push(tp.hr);
          if (tp.pos) lapCoords.push(tp.pos);
          if (isFinite(tp.timeMs)) {
            if (!isFinite(lapFirstTimeMs)) lapFirstTimeMs = tp.timeMs;
            lapLastTimeMs = tp.timeMs;
          }
          if (tp.distM !== undefined && tp.distM >= 0) {
            if (lapFirstDistM === undefined) lapFirstDistM = tp.distM;
            lapLastDistM = tp.distM;
          }
        }
        accumulateTrackGap(trackPoints, lapGapAcc);
        accumulateTrackGap(trackPoints, sessionGapAcc);
      }

      const timeSec =
        lapTimeAttr !== undefined && lapTimeAttr >= 0
          ? lapTimeAttr
          : isFinite(lapFirstTimeMs) && isFinite(lapLastTimeMs) && lapLastTimeMs >= lapFirstTimeMs
            ? (lapLastTimeMs - lapFirstTimeMs) / 1000
            : 0;

      const hasLapDist = lapDistAttr !== undefined && lapDistAttr >= 0;
      const distM = hasLapDist
        ? lapDistAttr!
        : lapFirstDistM !== undefined && lapLastDistM !== undefined && lapLastDistM >= lapFirstDistM
          ? lapLastDistM - lapFirstDistM
          : haversinePathM(lapCoords);

      const tpAvgHr =
        lapHrs.length > 0 ? lapHrs.reduce((sum, v) => sum + v, 0) / lapHrs.length : undefined;
      const tpMaxHr = lapHrs.length > 0 ? Math.max(...lapHrs) : undefined;
      const lapGap = computeGapFromAccum(lapGapAcc, distM, timeSec)?.gap;

      rawLaps.push({
        timeSec,
        distM,
        hasLapDist,
        lapAvgHr,
        lapMaxHr,
        tpAvgHr,
        tpMaxHr,
        avgGap: lapGap,
      });
    }
  } else {
    const tpEls = getTags(activityEl, 'Trackpoint');
    const trackPoints: RawTrackpoint[] = [];
    for (const tpEl of tpEls) {
      const tp = parseTrackpointElement(tpEl);
      collectTrackpoint(tp);
      trackPoints.push(tp);
    }
    accumulateTrackGap(trackPoints, sessionGapAcc);
  }

  if (rawPoints.length < 2) {
    throw new Error('TCX 파일에 GPS 좌표가 2개 미만입니다.');
  }

  // 날짜 / 시작 시각 (KST)
  const activityIdText = getDirectChild(activityEl, 'Id')?.textContent?.trim();
  const firstLapStartTime = lapEls[0]?.getAttribute('StartTime')?.trim();
  const firstTpIso =
    allTrackpoints.length > 0 && isFinite(allTrackpoints[0].timeMs)
      ? new Date(allTrackpoints[0].timeMs).toISOString()
      : undefined;

  const date =
    kstYyyyMmDd(activityIdText) ||
    kstYyyyMmDd(firstLapStartTime) ||
    kstYyyyMmDd(firstTpIso) ||
    kstYyyyMmDd(new Date().toISOString())!;
  const startTime =
    kstHhMm(activityIdText) || kstHhMm(firstLapStartTime) || kstHhMm(firstTpIso);

  // 총 거리 (Lap DistanceMeters 합, 없으면 마지막 트랙포인트 DistanceMeters, 없으면 GPS 거리)
  const hasAnyLapDist = rawLaps.some((l) => l.hasLapDist && l.distM > 0);
  const lapDistSumM = rawLaps.reduce((sum, l) => sum + (l.hasLapDist ? l.distM : 0), 0);
  const totalDistM =
    hasAnyLapDist && lapDistSumM > 0
      ? lapDistSumM
      : lastTpDistM !== undefined && lastTpDistM > 0
        ? lastTpDistM
        : haversinePathM(rawPoints);
  const totalDistanceKm = round2(totalDistM / 1000);

  // 총 시간 (Lap TotalTimeSeconds 합, 없으면 트랙포인트 시작~끝 경과)
  const lapTimeSumSec = rawLaps.reduce((sum, l) => sum + l.timeSec, 0);
  let totalTimeSec = lapTimeSumSec;
  if (totalTimeSec <= 0 && allTrackpoints.length >= 2) {
    const firstValid = allTrackpoints.find((t) => isFinite(t.timeMs))?.timeMs;
    const lastValid = [...allTrackpoints].reverse().find((t) => isFinite(t.timeMs))?.timeMs;
    if (firstValid !== undefined && lastValid !== undefined && lastValid > firstValid) {
      totalTimeSec = (lastValid - firstValid) / 1000;
    }
  }
  const totalTime = formatHhMmSs(totalTimeSec);
  const avgPace =
    totalDistM > 0 && totalTimeSec > 0 ? formatPace(totalTimeSec / (totalDistM / 1000)) : "-'--\"";

  // 평균 심박(Lap TotalTimeSeconds 가중 평균 → 없으면 트랙포인트 평균) & 최대 심박
  let weightedHrSum = 0;
  let weightedHrTime = 0;
  for (const lap of rawLaps) {
    if (lap.lapAvgHr !== undefined && lap.timeSec > 0) {
      weightedHrSum += lap.lapAvgHr * lap.timeSec;
      weightedHrTime += lap.timeSec;
    }
  }
  let avgHr = 0;
  if (weightedHrTime > 0) {
    avgHr = Math.round(weightedHrSum / weightedHrTime);
  } else if (allTpHrs.length > 0) {
    avgHr = Math.round(allTpHrs.reduce((sum, v) => sum + v, 0) / allTpHrs.length);
  }

  const lapMaxHrs = rawLaps
    .map((l) => l.lapMaxHr)
    .filter((v): v is number => v !== undefined);
  let maxHr = 0;
  if (lapMaxHrs.length > 0) {
    maxHr = Math.round(Math.max(...lapMaxHrs));
  } else if (allTpHrs.length > 0) {
    maxHr = Math.round(Math.max(...allTpHrs));
  }

  const sessionGapResult = computeGapFromAccum(sessionGapAcc, totalDistM, totalTimeSec);

  // 랩 목록 생성
  let cumTimeSec = 0;
  const laps: TrainingLap[] = rawLaps.map((lap, idx) => {
    cumTimeSec += lap.timeSec;
    const lapDistKm = round2(lap.distM / 1000);
    const lapItem: TrainingLap = {
      lap: idx + 1,
      time: formatHhMmSs(lap.timeSec),
      cumulativeTime: formatHhMmSs(cumTimeSec),
      distanceKm: lapDistKm,
      avgPace:
        lap.distM > 0 && lap.timeSec > 0 ? formatPace(lap.timeSec / (lap.distM / 1000)) : "-'--\"",
      avgHr: Math.round(lap.lapAvgHr ?? lap.tpAvgHr ?? 0),
      maxHr: Math.round(lap.lapMaxHr ?? lap.tpMaxHr ?? 0),
    };
    if (lap.avgGap !== undefined) {
      lapItem.avgGap = lap.avgGap;
    }
    return lapItem;
  });

  // 고도 메타 (상승 +0.5m 이상만 누적)
  let elevationGain = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;
  let prevElev: number | null = null;
  for (const e of rawElevations) {
    if (e === null || !isFinite(e)) continue;
    if (e < minElev) minElev = e;
    if (e > maxElev) maxElev = e;
    if (prevElev !== null) {
      const diff = e - prevElev;
      if (diff >= 0.5) elevationGain += diff;
    }
    prevElev = e;
  }

  // 경로 160점 리샘플링 → 평면 배열 [lat, lng, ...] + 정수 고도 배열
  const resampled = resampleRoute(rawPoints, elevationsForResample, 160);
  const route: number[] = [];
  for (const [lat, lng] of resampled.points) {
    route.push(lat, lng);
  }
  const routeElevation = resampled.elevation.map((e) => Math.round(e));
  const routeMeta: TcxRouteMeta = {
    source: 'tcx',
    elevationGainM: Math.round(elevationGain),
    minElevM: isFinite(minElev) ? Math.round(minElev) : 0,
    maxElevM: isFinite(maxElev) ? Math.round(maxElev) : 0,
    points: resampled.points.length,
  };

  // 심박존 체류 시간 (초 단위 정수)
  const effectiveMaxHr = opts?.maxHr && opts.maxHr > 0 ? opts.maxHr : 190;
  const hrZones = calculateHeartRateZones(effectiveMaxHr, opts?.thresholdHr);
  const zoneAcc = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };

  let lastHr: number | undefined;
  for (let i = 0; i < allTrackpoints.length; i++) {
    const cur = allTrackpoints[i];
    if (cur.hr !== undefined) {
      lastHr = cur.hr;
    }
    if (i === 0) continue;

    const prev = allTrackpoints[i - 1];
    if (!isFinite(prev.timeMs) || !isFinite(cur.timeMs)) continue;

    const dtSec = (cur.timeMs - prev.timeMs) / 1000;
    if (dtSec <= 0 || dtSec > 120) continue;
    if (lastHr === undefined) continue;

    const zoneKey = classifyHrZone(lastHr, hrZones);
    zoneAcc[zoneKey] += dtSec;
  }

  const hrZoneSeconds: HrZoneSeconds = {
    z1: Math.round(zoneAcc.z1),
    z2: Math.round(zoneAcc.z2),
    z3: Math.round(zoneAcc.z3),
    z4: Math.round(zoneAcc.z4),
    z5: Math.round(zoneAcc.z5),
  };

  return {
    date,
    startTime,
    title: extractActivityTitle(activityEl),
    notes: extractActivityNotes(activityEl),
    totalDistanceKm,
    totalTime,
    avgPace,
    ...(sessionGapResult
      ? { gap: sessionGapResult.gap, gapSeconds: sessionGapResult.gapSeconds }
      : {}),
    avgHr,
    maxHr,
    laps,
    route,
    routeElevation,
    routeMeta,
    hrZoneSeconds,
  };
}
