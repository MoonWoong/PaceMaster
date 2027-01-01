/**
 * 경사 보정 페이스 (GAP, Grade Adjusted Pace) 계산 유틸리티
 *
 * · Minetti(2002) 에너지 비용 다항식 기반:
 *   Cr(i) = 155.4i^5 - 30.86i^4 - 6.49i^3 + 11.4i^2 + 0.88i + 1.0  (Cr(0) = 1.0)
 * · 저장된 세션의 등간격 고도 프로파일(routeElevation)로부터 랩별·세션 GAP 추정
 */

import { formatPace, parsePaceToSeconds, parseTimeToSeconds } from './vdot';
import type { TrainingSession } from '../types';

export const MAX_GAP_GRADE = 0.25;
const CR_FLAT = 1.0;

/**
 * Minetti(2002) 경사별 에너지 비용 비율 Cr(i) / Cr(0)
 * 경사 i = dh / d 는 [-0.25, +0.25] 로 클램프한다.
 */
export function minettiCostRatio(grade: number): number {
  if (!isFinite(grade)) return 1.0;
  const i = Math.max(-MAX_GAP_GRADE, Math.min(MAX_GAP_GRADE, grade));
  const i2 = i * i;
  const i3 = i2 * i;
  const i4 = i2 * i2;
  const i5 = i4 * i;
  const cr = 155.4 * i5 - 30.86 * i4 - 6.49 * i3 + 11.4 * i2 + 0.88 * i + 1.0;
  return cr / CR_FLAT;
}

/** 3점 이동평균 스무딩 (양 끝점은 인접 2점 평균) */
function smoothElevation3(elevations: number[]): number[] {
  const n = elevations.length;
  if (n <= 2) return elevations.slice();
  const out = new Array<number>(n);
  out[0] = (elevations[0] + elevations[1]) / 2;
  for (let k = 1; k < n - 1; k++) {
    out[k] = (elevations[k - 1] + elevations[k] + elevations[k + 1]) / 3;
  }
  out[n - 1] = (elevations[n - 2] + elevations[n - 1]) / 2;
  return out;
}

function formatValidGap(secondsPerKm: number): string | undefined {
  if (!isFinite(secondsPerKm) || secondsPerKm <= 0) return undefined;
  const formatted = formatPace(secondsPerKm);
  return formatted === "-'--\"" ? undefined : formatted;
}

export interface SessionGapsResult {
  lapGaps: (string | undefined)[];
  sessionGap?: string;
}

/**
 * 저장된 세션의 routeElevation(거리 등간격 고도 배열), laps, totalDistanceKm을 이용해
 * 랩별 추정 GAP과 세션 전체 추정 GAP을 계산한다.
 * 고도 배열이 없거나 모두 0이면 모두 비움(undefined)을 반환한다.
 *
 * ※ routeElevation은 gpx.resampleRoute / TCX 리샘플링이 경로를 거리 등간격(stepM = totalDistM / segCount)으로
 *    다시 뽑아 저장한 배열이라는 전제를 쓴다. 시간 기반으로 샘플링된 GPX/TCX 원본이 들어와도
 *    저장 전에 거리 기준으로 재샘플링되므로 이 가정이 유지된다.
 *    (거리 순서가 보장되지 않는 외부 고도 배열을 직접 넣을 때만 경사가 왜곡될 수 있다.)
 */
export function computeSessionGaps(session: TrainingSession): SessionGapsResult {
  const laps = session.laps ?? [];
  const emptyResult: SessionGapsResult = {
    lapGaps: laps.map(() => undefined),
    sessionGap: undefined,
  };

  const rawElev = session.routeElevation;
  if (!Array.isArray(rawElev) || rawElev.length < 2) {
    return emptyResult;
  }

  const hasNonZeroElev = rawElev.some(
    (e) => typeof e === 'number' && isFinite(e) && e !== 0
  );
  if (!hasNonZeroElev) {
    return emptyResult;
  }

  const lapsDistSumKm = laps.reduce(
    (sum, lap) => sum + (lap.distanceKm > 0 && isFinite(lap.distanceKm) ? lap.distanceKm : 0),
    0
  );
  const totalDistKm =
    session.totalDistanceKm > 0 && isFinite(session.totalDistanceKm)
      ? session.totalDistanceKm
      : lapsDistSumKm;

  if (totalDistKm <= 0) {
    return emptyResult;
  }

  // 비유한 고도값 방어 후 3점 이동평균 스무딩
  let lastFinite = 0;
  const sanitizedElev = rawElev.map((e) => {
    if (typeof e === 'number' && isFinite(e)) {
      lastFinite = e;
      return e;
    }
    return lastFinite;
  });
  const smoothed = smoothElevation3(sanitizedElev);

  const n = smoothed.length;
  const segCount = n - 1;
  const totalDistM = totalDistKm * 1000;
  const stepM = totalDistM / segCount;

  if (stepM <= 0) {
    return emptyResult;
  }

  // 인접 고도점 간 경사(±0.25 클램프)별 Minetti 비용 비율 사전 계산
  const segCostRatio = new Array<number>(segCount);
  let sessionEquivDistM = 0;
  for (let k = 0; k < segCount; k++) {
    const dh = smoothed[k + 1] - smoothed[k];
    const ratio = minettiCostRatio(dh / stepM);
    segCostRatio[k] = ratio;
    sessionEquivDistM += stepM * ratio;
  }

  // 랩별 누적 거리 구간 → 고도 인덱스 범위 환산 → Minetti 평지 환산 거리 합산
  let cumDistKm = 0;
  const lapGaps: (string | undefined)[] = laps.map((lap) => {
    const lapDistKm = lap.distanceKm > 0 && isFinite(lap.distanceKm) ? lap.distanceKm : 0;
    const startKm = cumDistKm;
    cumDistKm += lapDistKm;

    if (lapDistKm <= 0) return undefined;

    const startRatio = Math.max(0, Math.min(1, startKm / totalDistKm));
    const endRatio = Math.max(0, Math.min(1, cumDistKm / totalDistKm));
    if (endRatio <= startRatio) return undefined;

    const startPos = startRatio * segCount;
    const endPos = endRatio * segCount;

    const firstSeg = Math.max(0, Math.floor(startPos));
    const lastSeg = Math.min(segCount - 1, Math.ceil(endPos) - 1);

    let lapSegDistM = 0;
    let lapEquivDistM = 0;
    for (let k = firstSeg; k <= lastSeg; k++) {
      const overlap = Math.min(k + 1, endPos) - Math.max(k, startPos);
      if (overlap <= 0) continue;
      const d = overlap * stepM;
      lapSegDistM += d;
      lapEquivDistM += d * segCostRatio[k];
    }

    if (lapSegDistM <= 0 || lapEquivDistM <= 0) return undefined;

    // 랩 시간은 lap.avgPace(예: 6'01")를 초로 파싱해 사용
    const lapPaceSec = parsePaceToSeconds(lap.avgPace);
    if (lapPaceSec <= 0) return undefined;

    const lapTimeSec = lapPaceSec * lapDistKm;
    const lapCostFactor = lapEquivDistM / lapSegDistM;
    const flatEquivDistKm = lapDistKm * lapCostFactor;
    if (flatEquivDistKm <= 0) return undefined;

    return formatValidGap(lapTimeSec / flatEquivDistKm);
  });

  // 세션 전체 GAP
  let sessionGap: string | undefined;
  const sessionPaceSec = parsePaceToSeconds(session.avgPace);
  const sessionTimeSec =
    sessionPaceSec > 0
      ? sessionPaceSec * totalDistKm
      : parseTimeToSeconds(session.totalTime);

  if (sessionTimeSec > 0 && sessionEquivDistM > 0) {
    sessionGap = formatValidGap(sessionTimeSec / (sessionEquivDistM / 1000));
  }

  return { lapGaps, sessionGap };
}
