/**
 * 심박 드리프트 (에어로빅 디커플링, Aerobic Decoupling / Pa:Hr) 계산 유틸리티
 *
 * · 랩 2개 이상 + 모든 랩 평균 심박 > 0 + (총 거리 >= 5km 또는 총 시간 >= 30분) 세션을 대상으로
 *   랩 누적거리의 중간값을 기준으로 전반/후반을 나누어 효율 지수(EF = 속도(m/s) / 평균심박) 변화를 계산한다.
 * · 디커플링(%) = (EF1 - EF2) / EF1 × 100
 */

import { TrainingSession } from '../types';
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

    // 모든 랩에 유효한 평균 심박(> 0)이 있어야 함
    const allLapsHaveHr = session.laps.every((lap) => {
      const hr = Number(lap?.avgHr);
      return isFinite(hr) && hr > 0;
    });
    if (!allLapsHaveHr) continue;

    const parsedLaps: ParsedLap[] = [];
    for (const lap of session.laps) {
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
