import { RunningShoe } from '../types';

/**
 * 러닝화 수명 단계 계산 (단일 기준)
 * - 80% 이상: 교체 준비 (replace_soon)
 * - 100% 이상 또는 은퇴(isRetired) 표시: 은퇴 권장 (retire_recommended)
 * - 그 외: 정상 (ok)
 */
export type ShoeLifecycleStage = 'ok' | 'replace_soon' | 'retire_recommended';

export const SHOE_REPLACE_SOON_PCT = 80;
export const SHOE_RETIRE_PCT = 100;

export interface ShoeLifecycleInfo {
  shoeId: string;
  shoeName: string;
  stage: ShoeLifecycleStage;
  wearPct: number; // 반올림 %, 100 초과 가능
  mileageKm: number;
  maxMileageKm: number;
  remainingKm: number;
  isRetired: boolean;
  label: string;
}

export function getEffectiveMaxMileage(shoe: RunningShoe): number {
  if (shoe.maxMileage && shoe.maxMileage > 0) return shoe.maxMileage;
  return shoe.category === '레이싱' ? 300 : 600;
}

export function getShoeLifecycle(shoe: RunningShoe): ShoeLifecycleInfo {
  const maxMileageKm = getEffectiveMaxMileage(shoe);
  const mileageKm = Math.round((shoe.mileage || 0) * 10) / 10;
  const wearPctRaw = maxMileageKm > 0 ? (mileageKm / maxMileageKm) * 100 : 0;
  const wearPct = Math.round(wearPctRaw);
  const isRetired = shoe.isRetired === true;

  let stage: ShoeLifecycleStage = 'ok';
  if (isRetired || wearPctRaw >= SHOE_RETIRE_PCT) {
    stage = 'retire_recommended';
  } else if (wearPctRaw >= SHOE_REPLACE_SOON_PCT) {
    stage = 'replace_soon';
  }

  const label =
    stage === 'retire_recommended' ? '은퇴 권장' : stage === 'replace_soon' ? '교체 준비' : '사용 중';

  return {
    shoeId: shoe.id,
    shoeName: shoe.name,
    stage,
    wearPct,
    mileageKm,
    maxMileageKm,
    remainingKm: Math.round((maxMileageKm - mileageKm) * 10) / 10,
    isRetired,
    label,
  };
}

export interface ShoeLifecycleAlerts {
  retireRecommended: ShoeLifecycleInfo[];
  replaceSoon: ShoeLifecycleInfo[];
  totalAlerts: number;
}

export function getShoeLifecycleAlerts(shoes: RunningShoe[] = []): ShoeLifecycleAlerts {
  const infos = (shoes || []).map(getShoeLifecycle);
  const retireRecommended = infos
    .filter((i) => i.stage === 'retire_recommended')
    .sort((a, b) => b.wearPct - a.wearPct);
  const replaceSoon = infos
    .filter((i) => i.stage === 'replace_soon')
    .sort((a, b) => b.wearPct - a.wearPct);

  return {
    retireRecommended,
    replaceSoon,
    totalAlerts: retireRecommended.length + replaceSoon.length,
  };
}

/**
 * 추천 가능한(수명이 남은) 러닝화인지 판정.
 * 은퇴 표시된 신발과 수명 100% 이상(마모 완료) 신발은 추천에서 제외한다.
 */
export function isShoeEligibleForRecommendation(shoe: RunningShoe): boolean {
  if (!shoe) return false;
  if (shoe.isRetired) return false;
  return getShoeLifecycle(shoe).stage !== 'retire_recommended';
}
