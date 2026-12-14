import {
  PlanWeek,
  ComprehensiveTrainingPlan,
  RegisteredRace,
  RunningGoals,
  RunningShoe,
  TrainingPlanPeriodSettings,
  TrainingSession,
} from '../types';
import { generateComprehensivePlan } from './comprehensivePlanGenerator';
import { enrichPlanWithTrainingLoads } from '../components/WeeklyTrainingLoadCard';
import { calculateDDay, getTodayDateStr } from './marathonData';
import { formatPace, parseTimeToSeconds } from './vdot';

/**
 * 플랜 탭(ComprehensiveTrainingPlan)에서 오늘 날짜 기준 현재 주차를 단일 규칙으로 찾는다.
 */
export function resolveCurrentPlanWeek(
  plan: ComprehensiveTrainingPlan | null | undefined,
  todayStr = getTodayDateStr()
): { week: PlanWeek; weekIndex: number } | null {
  if (!plan || !Array.isArray(plan.weeks) || plan.weeks.length === 0) {
    return null;
  }

  const activeIdx = plan.weeks.findIndex(
    (w) => todayStr >= w.startDateStr && todayStr <= w.endDateStr
  );
  if (activeIdx >= 0) {
    return { week: plan.weeks[activeIdx], weekIndex: activeIdx };
  }

  const fallbackIdx =
    todayStr < plan.weeks[0].startDateStr ? 0 : plan.weeks.length - 1;
  return { week: plan.weeks[fallbackIdx], weekIndex: fallbackIdx };
}

/**
 * 주차의 계획 목표 거리(km)를 단일 규칙으로 산출한다.
 */
export function getWeekPlannedKm(week: PlanWeek | null | undefined): number {
  if (!week) return 0;
  if (typeof week.targetWeeklyKm === 'number' && Number.isFinite(week.targetWeeklyKm) && week.targetWeeklyKm >= 0) {
    return Math.round(week.targetWeeklyKm * 10) / 10;
  }
  const sum = (week.days || []).reduce((acc, d) => acc + (Number(d.distanceKm) || 0), 0);
  return Math.round(sum * 10) / 10;
}

/**
 * 현재 주차의 목표 거리(km)를 변경한 새 ComprehensiveTrainingPlan을 반환한다.
 */
export function applyCurrentWeekTargetKm(
  plan: ComprehensiveTrainingPlan,
  newTargetKm: number,
  todayStr = getTodayDateStr()
): ComprehensiveTrainingPlan {
  const resolved = resolveCurrentPlanWeek(plan, todayStr);
  if (!resolved) return plan;

  const rounded = Math.max(0, Math.round(newTargetKm * 10) / 10);
  const updatedWeeks = plan.weeks.map((w, idx) =>
    idx === resolved.weekIndex ? { ...w, targetWeeklyKm: rounded } : w
  );
  const totalPlannedKm =
    Math.round(
      updatedWeeks.reduce((sum, w) => sum + getWeekPlannedKm(w), 0) * 10
    ) / 10;

  return {
    ...plan,
    weeks: updatedWeeks,
    totalPlannedKm,
    updatedAt: new Date().toISOString(),
  };
}

function getMondayLocal(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function formatDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dt = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dt}`;
}

function parseCourseDistanceKm(course?: string): number {
  if (!course) return 10;
  const c = course.toLowerCase().trim();
  if (c.includes('풀') || c.includes('full') || c.includes('42')) return 42.195;
  if (c.includes('하프') || c.includes('half') || c.includes('21')) return 21.0975;
  if (c.includes('10k') || c.includes('10km') || c === '10') return 10;
  if (c.includes('5k') || c.includes('5km') || c === '5') return 5;
  const num = parseFloat(c.replace(/[^0-9.]/g, ''));
  return !isNaN(num) && num > 0 ? num : 10;
}

function computeRecommendedBaseWeeklyKm(
  sessions: TrainingSession[],
  currentVDOT: number
): number {
  if (!sessions || sessions.length === 0) {
    if (currentVDOT >= 52) return 50;
    if (currentVDOT >= 45) return 42;
    if (currentVDOT >= 38) return 36;
    return 30;
  }
  const now = new Date();
  const fourWeeksAgo = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);
  const recent = sessions.filter((s) => {
    const d = new Date(s.date);
    return !isNaN(d.getTime()) && d >= fourWeeksAgo && d <= now;
  });
  if (recent.length === 0) {
    return currentVDOT >= 45 ? 42 : 36;
  }
  const totalDist = recent.reduce((sum, s) => sum + (s.totalDistanceKm || 0), 0);
  const avgWeekly = totalDist / 4;
  return Math.max(20, Math.min(120, Math.round(avgWeekly * 10) / 10 || 36));
}

/**
 * 저장된 장기 플랜이 없을 때 상단 KPI와 플랜 탭이 동일한 기본 주간 계획을 공유하도록 생성한다.
 */
export function buildDefaultComprehensivePlan(params: {
  vdot: number;
  sessions: TrainingSession[];
  shoes: RunningShoe[];
  races: RegisteredRace[];
  goals: RunningGoals;
}): ComprehensiveTrainingPlan {
  const { vdot, sessions, shoes, races, goals } = params;
  const todayStr = getTodayDateStr();
  const upcomingRaces = (races || [])
    .filter((r) => {
      if (!r.date || r.status === 'completed' || r.actualRecord) return false;
      const d = calculateDDay(r.date, todayStr);
      return !d.isPassed && d.daysDiff >= 0;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const initRace = upcomingRaces.find((r) => r.isTarget) || upcomingRaces[0];
  const initCourse = initRace?.course || '10K';
  const initDist = parseCourseDistanceKm(initCourse);
  const initTime = initRace?.targetTime || '00:59:59';
  const initTotalSec = parseTimeToSeconds(initTime);
  const initPace =
    initTotalSec > 0 && initDist > 0 ? formatPace(initTotalSec / initDist) : "5'59\"";

  const monday = getMondayLocal(new Date());
  const defaultEnd = new Date(monday);
  defaultEnd.setDate(monday.getDate() + 12 * 7 - 1);

  const settings: TrainingPlanPeriodSettings = {
    startDate: formatDateYmd(monday),
    endDate: initRace?.date || formatDateYmd(defaultEnd),
    durationWeeks: 12,
    durationPreset: initRace ? 'to_target_race' : '12weeks',
    targetRaceId: initRace?.id,
    targetRaceName: initRace?.name,
    targetCourse: initCourse,
    targetTime: initTime,
    targetPace: initPace,
    goalMode: initRace ? 'race' : 'continuous_progression',
    trainingDays: ['화요일', '목요일', '토요일', '일요일'],
    speedDay: '화요일',
    speedWorkoutType: '인터벌',
    speedWorkoutTypes: ['인터벌', '템포런', '빌드업주', '변속주(파틀렉)', '언덕훈련'],
    longRunDay: '일요일',
    baseWeeklyKm: computeRecommendedBaseWeeklyKm(sessions, vdot),
    updatedAt: new Date().toISOString(),
  };

  const initialPlan = generateComprehensivePlan({
    vdot,
    settings,
    trainingSessions: sessions,
    shoes,
    races,
    goals,
  });

  return enrichPlanWithTrainingLoads(initialPlan, vdot, {}, sessions, 'actual');
}
