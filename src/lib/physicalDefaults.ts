/**
 * 기본 신체 정보 단일 기준
 *
 * · Firestore 연결 실패(오프라인)나 백업 복원 시 쓰는 fallback 값이
 *   파일마다 제각각(1993 / 1996 등)이던 문제를 막기 위해 한 곳에서 관리한다.
 * · 사용자 프로필 출생연도는 1990년(1990-02-19생)이다.
 */

import type { PhysicalInfo } from '../types';
import { getKstParts } from './kstDate';

/** 사용자 출생연도 (1990-02-19생) */
export const DEFAULT_BIRTH_YEAR = 1990;

/**
 * 기본 신체 정보. age는 앱의 나머지 계산(신체정보 탭)과 같은 방식으로
 * "올해(KST) - 출생연도"로 산출한다.
 */
export function buildDefaultPhysical(now: Date = new Date()): PhysicalInfo {
  return {
    height: 176,
    weight: 68.5,
    age: getKstParts(now).year - DEFAULT_BIRTH_YEAR,
    birthYear: DEFAULT_BIRTH_YEAR,
    updatedAt: now.toISOString(),
  };
}

export const DEFAULT_PHYSICAL: PhysicalInfo = buildDefaultPhysical();
