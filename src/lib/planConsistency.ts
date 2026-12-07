import { ComprehensiveTrainingPlan, PlanWeek, RegisteredRace, WeeklyPlanDay } from '../types';
import { calculateDDay } from './marathonData';

/**
 * 플랜 탭(장기 주기화 플랜)과 러닝기록 탭(주간 상세계획)이 같은 주간 계획을 보도록
 * 하나의 기준(플랜)에서 값을 꺼내 쓰기 위한 공용 유틸.
 *
 * 배경: 플랜은 생성 시점(2026-10-19 전후)에 저장되므로 D-Day 텍스트와 대회 이름이
 * 그대로 박혀 있다. 화면에서는 항상 "오늘 기준"으로 다시 계산해 보여준다.
 */

export function getTodayDateStr(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 오늘 날짜가 속한 플랜 주차를 찾는다. 플랜 기간 밖이면 null. */
export function findCurrentPlanWeek(plan?: ComprehensiveTrainingPlan | null): PlanWeek | null {
  if (!plan || !Array.isArray(plan.weeks) || plan.weeks.length === 0) return null;
  const today = getTodayDateStr();
  return plan.weeks.find((w) => today >= w.startDateStr && today <= w.endDateStr) || null;
}

const LEGACY_HALF_PLACEHOLDER = '가상 하프마라톤';

/** 플랜 생성 당시의 임시 대회명('가상 하프마라톤')을 현재 등록된 실제 대회명으로 바꾼다. */
export function resolveCurrentRaceName(name?: string, races: RegisteredRace[] = []): string {
  if (!name) return '';
  if (!name.includes(LEGACY_HALF_PLACEHOLDER)) return name;

  const chronological = [...races].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const halfRace =
    chronological.find((r) => (r.course || '').includes('하프') && !r.actualRecord) ||
    chronological.find((r) => (r.course || '').includes('하프'));

  const resolvedName = halfRace?.name || '양천마라톤';
  return name.split(LEGACY_HALF_PLACEHOLDER).join(resolvedName);
}

/** 문장(주간 목표 문구 등) 안에 남아 있는 임시 대회명도 함께 정리한다. */
export function resolvePlanText(text?: string, races: RegisteredRace[] = []): string {
  if (!text) return text || '';
  if (!text.includes(LEGACY_HALF_PLACEHOLDER)) return text;
  return resolveCurrentRaceName(text, races);
}

/** 저장된 D-Day 문자열 대신 오늘 기준으로 계산한 D-Day를 돌려준다. */
export function liveDDay(raceDate?: string): { text: string; daysDiff: number; isPassed: boolean } {
  if (!raceDate) return { text: '-', daysDiff: 0, isPassed: false };
  const info = calculateDDay(raceDate);
  if (info.isPassed) {
    return { text: `완료 (D+${Math.abs(info.daysDiff)})`, daysDiff: info.daysDiff, isPassed: true };
  }
  return { text: info.text, daysDiff: info.daysDiff, isPassed: false };
}

/** 주간 계획 총 거리(km, 소수 1자리) */
export function sumPlanWeekKm(days: WeeklyPlanDay[] = []): number {
  return Math.round(days.reduce((sum, d) => sum + (d.distanceKm || 0), 0) * 10) / 10;
}

/** 주간 LSD(장거리) 거리 */
export function planWeekLsdKm(days: WeeklyPlanDay[] = []): number {
  const lsd = days.find(
    (d) => d.type === 'LSD' || (d.title || '').includes('LSD') || (d.title || '').includes('장거리')
  );
  return lsd?.distanceKm || 0;
}

/** 주간 스피드(포인트) 거리 */
export function planWeekSpeedKm(days: WeeklyPlanDay[] = []): number {
  const speedTypes = ['인터벌', '템포런', '언덕훈련', '빌드업주', '변속주(파틀렉)'];
  const speedTitleKeys = ['스피드', '인터벌', '템포런', '빌드업', '크루즈', '언덕', '모더레이트', '포인트'];
  const speed = days.find(
    (d) =>
      speedTypes.includes(d.type) ||
      speedTitleKeys.some((k) => (d.title || '').includes(k))
  );
  return speed?.distanceKm || 0;
}
