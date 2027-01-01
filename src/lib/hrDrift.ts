/**
 * 심박 드리프트 (에어로빅 디커플링, Aerobic Decoupling / Pa:Hr) 계산 유틸리티
 *
 * · 랩 2개 이상 + 모든 랩 평균 심박 > 0 + (총 거리 >= 5km 또는 총 시간 >= 30분) 세션을 대상으로
 *   랩 누적거리의 중간값을 기준으로 전반/후반을 나누어 효율 지수(EF = 속도(m/s) / 평균심박) 변화를 계산한다.
 *   단, 마지막 랩 하나만 심박이 비어 있는 짧은 자투리 랩(0.1km 미만 또는 전체 랩 거리의 5% 미만)은
 *   제외하고 나머지 랩으로 계산한다.
 * · 디커플링(%) = (EF1 - EF2) / EF1 × 100
 */

import { TrainingLap, TrainingSession } from '../types';
import { formatPace, parseTimeToSeconds } from './vdot';

export interface HrDriftPoint {
  date: string;
  title: string;
  distanceKm: number;
  durationSec: number;
  decouplingPct: number;
  firstPace: string;
  secondPace: string;
  firstHr: number;
  secondHr: number;
}

interface ParsedLap {
  distKm: number;
  timeSec: number;
  avgHr: number;
}

const MIN_DISTANCE_KM = 5;
const MIN_DURATION_SEC = 30 * 60;
/** 심박이 비어 있어도 무시할 수 있는 마지막 자투리 랩의 최대 거리(km) */
const MAX_TAIL_LAP_KM = 0.1;
/** 마지막 자투리 랩을 전체 랩 거리 대비 허용하는 최대 비율 */
const MAX_TAIL_LAP_RATIO = 0.05;
/** EF(m/min/bpm) 계산에서 m/s → m/min 변환 계수 (computeHrDriftPoints의 EF는 m/s/bpm 단위) */
const SECONDS_PER_MINUTE = 60;

function hasValidHr(lap: TrainingLap): boolean {
  const hr = Number(lap?.avgHr);
  return isFinite(hr) && hr > 0;
}

function lapDistanceKm(lap: TrainingLap): number {
  const d = Number(lap?.distanceKm);
  return isFinite(d) && d > 0 ? d : 0;
}

/**
 * 심박 드리프트 계산에 쓸 랩 목록을 고른다.
 * · 원칙: 모든 랩에 유효한 평균 심박(> 0)이 있어야 한다.
 * · 예외: 마지막 랩 하나만 심박이 비어 있고 그 거리가 0.1km 미만이거나 전체 랩 거리의 5% 미만인
 *   자투리 랩이면(예: 10km 러닝의 마지막 0.05km) 그 랩만 빼고 나머지 랩으로 계산한다.
 * · 그 밖에 심박이 비어 있는 랩이 있거나 남는 랩이 2개 미만이면 null(세션 전체 제외).
 */
export function pickLapsForHrDrift(laps: TrainingLap[]): TrainingLap[] | null {
  if (!Array.isArray(laps) || laps.length < 2) return null;
  const totalLapsDistKm = laps.reduce((sum, lap) => sum + lapDistanceKm(lap), 0);

  let usable = laps;
  const lastLap = laps[laps.length - 1];
  if (lastLap && !hasValidHr(lastLap)) {
    const lastDistKm = lapDistanceKm(lastLap);
    const isTinyTail =
      lastDistKm < MAX_TAIL_LAP_KM ||
      (totalLapsDistKm > 0 && lastDistKm < totalLapsDistKm * MAX_TAIL_LAP_RATIO);
    if (isTinyTail) usable = laps.slice(0, -1);
  }

  if (usable.length < 2) return null;
  if (!usable.every(hasValidHr)) return null;
  return usable;
}

function parseSessionTimestamp(session: TrainingSession): number {
  const normalized = String(session.date || '').trim().replace(/\./g, '-');
  const baseMs = Date.parse(normalized);
  if (!isFinite(baseMs)) return 0;

  if (session.startTime) {
    const [hh, mm] = session.startTime.split(':').map((v) => parseInt(v, 10));
    if (isFinite(hh) && isFinite(mm)) {
      return baseMs + (hh * 60 + mm) * 60 * 1000;
    }
  }
  const createdMs = session.createdAt ? Date.parse(session.createdAt) : NaN;
  return isFinite(createdMs) ? baseMs + (createdMs % 86400000) * 0.001 : baseMs;
}

/**
 * 훈련 세션 목록에서 심박 드리프트(에어로빅 디커플링) 지표를 산출한다.
 * 최신순으로 정렬해 최대 `limit`개 반환한다.
 */
export function computeHrDriftPoints(
  sessions: TrainingSession[],
  limit = 16
): HrDriftPoint[] {
  if (!Array.isArray(sessions) || sessions.length === 0 || limit <= 0) {
    return [];
  }

  const results: { sortKey: number; point: HrDriftPoint }[] = [];

  for (const session of sessions) {
    if (!session || !Array.isArray(session.laps) || session.laps.length < 2) {
      continue;
    }

    // 모든 랩에 유효한 평균 심박(> 0)이 있어야 하나, 심박이 빈 마지막 자투리 랩은 빼고 계산한다.
    const usableLaps = pickLapsForHrDrift(session.laps);
    if (!usableLaps) continue;

    const parsedLaps: ParsedLap[] = [];
    for (const lap of usableLaps) {
      const distKm = Number(lap.distanceKm);
      const timeSec = parseTimeToSeconds(lap.time || '');
      const avgHr = Number(lap.avgHr);
      if (isFinite(distKm) && distKm > 0 && isFinite(timeSec) && timeSec > 0 && isFinite(avgHr) && avgHr > 0) {
        parsedLaps.push({ distKm, timeSec, avgHr });
      }
    }

    if (parsedLaps.length < 2) continue;

    const lapsDistKm = parsedLaps.reduce((sum, l) => sum + l.distKm, 0);
    const lapsTimeSec = parsedLaps.reduce((sum, l) => sum + l.timeSec, 0);

    const rawTotalDistKm = Number(session.totalDistanceKm);
    const distanceKm =
      isFinite(rawTotalDistKm) && rawTotalDistKm > 0 ? rawTotalDistKm : lapsDistKm;

    const rawTotalTimeSec = parseTimeToSeconds(session.totalTime || '');
    const durationSec =
      isFinite(rawTotalTimeSec) && rawTotalTimeSec > 0 ? rawTotalTimeSec : lapsTimeSec;

    // 대상 조건: totalDistanceKm >= 5 || 총 시간 >= 30분
    if (distanceKm < MIN_DISTANCE_KM && durationSec < MIN_DURATION_SEC) {
      continue;
    }

    if (lapsDistKm <= 0) continue;

    // 랩 누적거리의 중간값 기준으로 전반/후반 분리
    // 경계를 걸치는 랩은 거리가 더 많이 속한 쪽에 배정
    const halfDistKm = lapsDistKm / 2;
    let cumDistKm = 0;

    let firstDistKm = 0;
    let firstTimeSec = 0;
    let firstHrWeighted = 0;

    let secondDistKm = 0;
    let secondTimeSec = 0;
    let secondHrWeighted = 0;

    for (const lap of parsedLaps) {
      const startKm = cumDistKm;
      const endKm = cumDistKm + lap.distKm;
      cumDistKm = endKm;

      let toFirst: boolean;
      if (endKm <= halfDistKm) {
        toFirst = true;
      } else if (startKm >= halfDistKm) {
        toFirst = false;
      } else {
        const inFirst = halfDistKm - startKm;
        const inSecond = endKm - halfDistKm;
        toFirst = inFirst >= inSecond;
      }

      if (toFirst) {
        firstDistKm += lap.distKm;
        firstTimeSec += lap.timeSec;
        firstHrWeighted += lap.avgHr * lap.timeSec;
      } else {
        secondDistKm += lap.distKm;
        secondTimeSec += lap.timeSec;
        secondHrWeighted += lap.avgHr * lap.timeSec;
      }
    }

    if (firstDistKm <= 0 || firstTimeSec <= 0 || secondDistKm <= 0 || secondTimeSec <= 0) {
      continue;
    }

    const firstAvgHr = firstHrWeighted / firstTimeSec;
    const secondAvgHr = secondHrWeighted / secondTimeSec;
    if (firstAvgHr <= 0 || secondAvgHr <= 0) continue;

    // 속도(m/s) = 거리(m) / 시간(s), EF = 속도(m/s) / 평균심박
    const firstSpeedMs = (firstDistKm * 1000) / firstTimeSec;
    const secondSpeedMs = (secondDistKm * 1000) / secondTimeSec;

    const ef1 = firstSpeedMs / firstAvgHr;
    const ef2 = secondSpeedMs / secondAvgHr;
    if (!isFinite(ef1) || ef1 <= 0 || !isFinite(ef2) || ef2 <= 0) continue;

    const decouplingPct = Math.round(((ef1 - ef2) / ef1) * 1000) / 10;
    if (!isFinite(decouplingPct)) continue;

    const firstPace = formatPace(firstTimeSec / firstDistKm);
    const secondPace = formatPace(secondTimeSec / secondDistKm);

    results.push({
      sortKey: parseSessionTimestamp(session),
      point: {
        date: session.date,
        title: session.title || '러닝 세션',
        distanceKm: Math.round(distanceKm * 100) / 100,
        durationSec: Math.round(durationSec),
        decouplingPct,
        firstPace,
        secondPace,
        firstHr: Math.round(firstAvgHr),
        secondHr: Math.round(secondAvgHr),
      },
    });
  }

  results.sort((a, b) => b.sortKey - a.sortKey);
  return results.slice(0, limit).map((item) => item.point);
}

/**
 * 최근 TCX/심박 측정 세션의 평균 유산소 효율 지수(EF = 속도(m/min) / 평균심박)를 산출한다.
 * HeartRateTrendAnalytics와 동일한 EF 공식((60000 / paceSec) / avgHr)을 사용한다.
 * ※ computeHrDriftPoints의 EF는 속도 m/s 기준, 이 함수의 EF는 m/min 기준으로 단위가 60배 다르다.
 *    두 값을 서로 비교·차감하지 말 것(디커플링 비율 자체는 단위가 상쇄되어 동일).
 */
export function computeRecentEfAverage(
  sessions: TrainingSession[],
  limit = 16
): { avgEf: number; count: number } | null {
  if (!Array.isArray(sessions) || sessions.length === 0 || limit <= 0) {
    return null;
  }

  const hasTcxHr = (s: TrainingSession): boolean => {
    const hz = s.hrZoneSeconds;
    const hasZones =
      !!hz &&
      (Math.max(0, hz.z1 || 0) +
        Math.max(0, hz.z2 || 0) +
        Math.max(0, hz.z3 || 0) +
        Math.max(0, hz.z4 || 0) +
        Math.max(0, hz.z5 || 0)) > 0;
    const hasMultiLapHr =
      Array.isArray(s.laps) &&
      s.laps.length >= 2 &&
      s.laps.every((lap) => isFinite(Number(lap?.avgHr)) && Number(lap?.avgHr) > 0);
    return hasZones || hasMultiLapHr;
  };

  const extractSessionEf = (s: TrainingSession): number | null => {
    const hr = Number(s.avgHr);
    if (!isFinite(hr) || hr < 80 || hr > 220) return null;

    let paceSec = 0;
    if (s.avgPace) {
      const clean = s.avgPace.trim();
      if (clean.includes(':')) {
        paceSec = parseTimeToSeconds(clean);
      } else {
        const parts = clean.split("'");
        const min = parseInt(parts[0], 10) || 0;
        const sec = parseInt(parts[1]?.replace('"', '') || '0', 10) || 0;
        paceSec = min * 60 + sec;
      }
    }
    if ((paceSec < 150 || paceSec > 600) && s.totalDistanceKm > 0 && s.totalTime) {
      const totalSec = parseTimeToSeconds(s.totalTime);
      if (totalSec > 0) paceSec = totalSec / s.totalDistanceKm;
    }
    if (!isFinite(paceSec) || paceSec < 150 || paceSec > 600) return null;

    // 페이스(초/km) → 속도(m/min) = 1000m × 60초 / paceSec
    const speedMperMin = (1000 * SECONDS_PER_MINUTE) / paceSec;
    const ef = speedMperMin / hr;
    return isFinite(ef) && ef > 0 ? ef : null;
  };

  const tcxCandidates = sessions
    .filter((s) => s && hasTcxHr(s))
    .map((s) => ({ sortKey: parseSessionTimestamp(s), ef: extractSessionEf(s) }))
    .filter((item): item is { sortKey: number; ef: number } => item.ef !== null)
    .sort((a, b) => b.sortKey - a.sortKey)
    .slice(0, limit);

  const pool =
    tcxCandidates.length > 0
      ? tcxCandidates
      : sessions
          .map((s) => ({ sortKey: parseSessionTimestamp(s), ef: extractSessionEf(s) }))
          .filter((item): item is { sortKey: number; ef: number } => item.ef !== null)
          .sort((a, b) => b.sortKey - a.sortKey)
          .slice(0, limit);

  if (pool.length === 0) return null;
  const avg = pool.reduce((sum, item) => sum + item.ef, 0) / pool.length;
  return {
    avgEf: Math.round(avg * 100) / 100,
    count: pool.length,
  };
}
