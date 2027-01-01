import {
  ComprehensiveTrainingPlan,
  RegisteredRace,
  RunningGoals,
  RunningRecords,
  TrainingSession,
} from '../types';
import { addDaysYmd, getKstTodayDateStr, normalizeYmd } from './kstDate';
import { calculateVDOT, formatSecondsToTime, parseTimeToSeconds } from './vdot';

/**
 * 2027 경주국제마라톤(2027-10-16 · 목표 3:19:59) 블록별 시뮬레이터
 *
 * - 베이스 / 빌드업 / 피크 / 테이퍼링 4개 블록의 주간 km 추이와 예상 VDOT 도달 시나리오를 계산한다.
 * - 등록 대회(races 컬렉션) · 목표 기록(goals/race.targetTime) · 최근 훈련 세션 · 저장된 장기 플랜과 자동 연동한다.
 * - 등록 대회에 2027 경주국제마라톤이 없으면 2027-10-16 · 3:19:59 기본 시나리오로 폴백한다.
 */

export type RaceBlockKey = 'base' | 'build' | 'peak' | 'taper';

export interface RaceBlockMeta {
  key: RaceBlockKey;
  label: string;
  shortLabel: string;
  color: string;
  bandColor: string;
  description: string;
}

export const RACE_BLOCK_META: Record<RaceBlockKey, RaceBlockMeta> = {
  base: {
    key: 'base',
    label: '베이스',
    shortLabel: 'BASE',
    color: '#0ea5e9',
    bandColor: 'rgba(14,165,233,0.10)',
    description: '유산소 기반 구축 · 주간 볼륨 적응',
  },
  build: {
    key: 'build',
    label: '빌드업',
    shortLabel: 'BUILD',
    color: '#059669',
    bandColor: 'rgba(5,150,105,0.10)',
    description: '역치·인터벌 강도 확장 · 지구력 증량',
  },
  peak: {
    key: 'peak',
    label: '피크',
    shortLabel: 'PEAK',
    color: '#d97706',
    bandColor: 'rgba(217,119,6,0.12)',
    description: '최고 주간 km · 마라톤 페이스 특화',
  },
  taper: {
    key: 'taper',
    label: '테이퍼링',
    shortLabel: 'TAPER',
    color: '#9f1239',
    bandColor: 'rgba(159,18,57,0.10)',
    description: '감량으로 피로 제거 · 컨디션 극대화',
  },
};

export const GYEONGJU_RACE_DATE = '2027-10-16';
export const GYEONGJU_TARGET_TIME = '03:19:59';

export const GYEONGJU_FALLBACK_RACE: RegisteredRace = {
  id: 'fallback-gyeongju-2027',
  name: '2027 경주국제마라톤',
  date: GYEONGJU_RACE_DATE,
  course: '풀 (42.195km)',
  customDistanceKm: 42.195,
  location: '경주',
  targetTime: GYEONGJU_TARGET_TIME,
  priority: 'A',
  importance: 'A-Race (메인 목표)',
  status: 'scheduled',
  createdAt: '2027-01-01',
};

export interface SimulatorWeek {
  weekNumber: number;
  startDate: string; // 월요일
  endDate: string; // 일요일
  block: RaceBlockKey;
  km: number;
  isDeload: boolean;
  isRaceWeek: boolean;
}

export interface SimulatorBlockSummary {
  block: RaceBlockKey;
  label: string;
  startWeek: number;
  endWeek: number;
  weeks: number;
  avgKm: number;
  peakKm: number;
  totalKm: number;
  startDate: string;
  endDate: string;
}

export type ScenarioId = 'standard' | 'volume' | 'safe';

export interface RaceSimScenario {
  id: ScenarioId;
  name: string;
  tagline: string;
  description: string;
  weeklyKm: SimulatorWeek[];
  blocks: SimulatorBlockSummary[];
  totalKm: number;
  avgWeeklyKm: number;
  peakWeeklyKm: number;
  projectedVdot: number;
  projectedTime: string;
  projectedSeconds: number;
  deltaSeconds: number; // 양수: 목표보다 느림, 음수: 목표보다 빠름
  hitTarget: boolean;
  vdotGap: number; // 목표 VDOT - 예상 VDOT
}

export interface PlanReference {
  weeklyKm: SimulatorWeek[];
  blocks: SimulatorBlockSummary[];
  totalKm: number;
  avgWeeklyKm: number;
  peakWeeklyKm: number;
  projectedVdot: number;
  projectedTime: string;
  deltaSeconds: number;
  hitTarget: boolean;
  sourceLabel: string;
}

export interface RaceBlockSimulation {
  race: RegisteredRace;
  isFallbackRace: boolean;
  targetTime: string;
  targetTimeSeconds: number;
  targetVdot: number;
  currentVdot: number;
  baseWeeklyKm: number;
  baseSource: 'plan' | 'recent' | 'vdot-default';
  recentWeeklyAvgKm: number;
  totalWeeks: number;
  startMonday: string;
  raceWeekMonday: string;
  raceDate: string;
  raceDistanceKm: number;
  blockCounts: Record<RaceBlockKey, number>;
  scenarios: RaceSimScenario[];
  planReference: PlanReference | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseYmdUtc(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function diffDaysYmd(from: string, to: string): number {
  return Math.round((parseYmdUtc(to) - parseYmdUtc(from)) / MS_PER_DAY);
}

function mondayOfYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=일
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDaysYmd(ymd, diff);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** 잭 다니엘스 VDOT 공식(비반올림) — 목표 VDOT에 도달하는 마라톤 기록 역산용 */
function rawMarathonVdot(seconds: number): number {
  if (seconds <= 0) return 0;
  const t = seconds / 60;
  const v = 42195 / t;
  const percentVO2max =
    0.8 +
    0.1894393 * Math.exp(-0.012778 * t) +
    0.2989558 * Math.exp(-0.1932605 * t);
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  return vo2 / percentVO2max;
}

/** VDOT → 풀코스 예상 기록(초) */
export function marathonSecondsForVdot(vdot: number): number {
  if (!(vdot > 0)) return 0;
  let lo = 5000; // 1:23:20
  let hi = 36000; // 10:00:00
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (rawMarathonVdot(mid) > vdot) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function formatDurationKo(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  if (abs < 60) return `${abs}초`;
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return s > 0 ? `${m}분 ${s}초` : `${m}분`;
}

function isFullCourseRace(race: RegisteredRace): boolean {
  if (race.customDistanceKm && race.customDistanceKm >= 42) return true;
  const c = (race.course || '').toLowerCase();
  return c.includes('풀') || c.includes('full') || c.includes('42');
}

export function getRaceDistanceKm(race: RegisteredRace): number {
  if (race.customDistanceKm && race.customDistanceKm > 0) return race.customDistanceKm;
  const c = (race.course || '').toLowerCase();
  if (c.includes('풀') || c.includes('full') || c.includes('42')) return 42.195;
  if (c.includes('하프') || c.includes('half') || c.includes('21')) return 21.0975;
  if (c.includes('10')) return 10;
  if (c.includes('5')) return 5;
  return 42.195;
}

/**
 * 시뮬레이터 대상 대회 선정
 * 1) 등록 대회에 2027 경주국제마라톤(date 2027-10-16 또는 이름에 '경주')이 있으면 그 대회
 * 2) 없으면 가장 가까운 예정 풀코스 대회
 * 3) 그것도 없으면 2027 경주국제마라톤 · 3:19:59 기본 시나리오
 */
export function pickSimulatorRace(
  races: RegisteredRace[] | undefined,
  todayStr: string = getKstTodayDateStr()
): { race: RegisteredRace; isFallback: boolean } {
  const list = (races || []).filter((r) => r && r.date);

  const gyeongju = list
    .filter((r) => r.date === GYEONGJU_RACE_DATE || (r.name || '').includes('경주'))
    .sort((a, b) => {
      const aUp = a.date >= todayStr ? 0 : 1;
      const bUp = b.date >= todayStr ? 0 : 1;
      if (aUp !== bUp) return aUp - bUp;
      return a.date.localeCompare(b.date);
    });
  if (gyeongju.length > 0) {
    return { race: gyeongju[0], isFallback: false };
  }

  const upcomingFull = list
    .filter(
      (r) =>
        r.date >= todayStr &&
        r.status !== 'completed' &&
        !r.actualRecord &&
        isFullCourseRace(r)
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  if (upcomingFull.length > 0) {
    return { race: upcomingFull[0], isFallback: false };
  }

  return { race: GYEONGJU_FALLBACK_RACE, isFallback: true };
}

/** 최근 28일(4주) 주간 평균 거리 — 저장 플랜 기준이 없을 때 사용 */
export function computeRecentWeeklyAverageKm(
  sessions: TrainingSession[] | undefined,
  todayStr: string,
  referenceDateStr?: string
): number {
  const list = sessions || [];
  const anchor = referenceDateStr || todayStr;
  const cutoff = addDaysYmd(anchor, -27);
  let total = 0;
  for (const s of list) {
    const ymd = normalizeYmd(s.date);
    if (!ymd) continue;
    if (ymd >= cutoff && ymd <= anchor) {
      total += Number(s.totalDistanceKm) || 0;
    }
  }
  return round1(total / 4);
}

interface ScenarioParams {
  id: ScenarioId;
  name: string;
  tagline: string;
  description: string;
  baseEndMult: number;
  buildEndMult: number;
  peakMult: number;
  qualityK: number;
  deloadFactor: number;
}

const SCENARIO_PARAMS: ScenarioParams[] = [
  {
    id: 'standard',
    name: '표준 · 균형',
    tagline: '권장',
    description: '현재 주간 볼륨에서 완만하게 증량해 피크 1.9배, 4주마다 디로드로 회복',
    baseEndMult: 1.22,
    buildEndMult: 1.62,
    peakMult: 1.9,
    qualityK: 1.67,
    deloadFactor: 0.8,
  },
  {
    id: 'volume',
    name: '볼륨 강화',
    tagline: '도전',
    description: '피크 2.2배까지 끌어올려 VDOT 여유를 더 확보 (피로·부상 관리 필요)',
    baseEndMult: 1.35,
    buildEndMult: 1.85,
    peakMult: 2.2,
    qualityK: 1.75,
    deloadFactor: 0.8,
  },
  {
    id: 'safe',
    name: '안전 · 회복 우선',
    tagline: '보수',
    description: '출산기·컨디션 변수를 감안해 피크 1.5배로 낮추고 회복을 우선',
    baseEndMult: 1.1,
    buildEndMult: 1.3,
    peakMult: 1.5,
    qualityK: 1.4,
    deloadFactor: 0.78,
  },
];

function partitionBlocks(totalWeeks: number): Record<RaceBlockKey, number> {
  const taper = totalWeeks >= 20 ? 3 : totalWeeks >= 10 ? 2 : totalWeeks >= 5 ? 1 : 0;
  const T = Math.max(0, totalWeeks - taper);
  if (T === 0) return { base: 0, build: 0, peak: 0, taper };
  if (T === 1) return { base: 0, build: 0, peak: 1, taper };
  if (T === 2) return { base: 1, build: 0, peak: 1, taper };
  const peak = Math.max(1, Math.min(6, Math.round(T * 0.18)));
  const remaining = T - peak;
  const build = Math.max(1, Math.min(remaining - 1, Math.round(remaining * 0.45)));
  const base = remaining - build;
  return { base, build, peak, taper };
}

function buildScenarioWeeks(params: {
  startMonday: string;
  totalWeeks: number;
  blockCounts: Record<RaceBlockKey, number>;
  baseWeeklyKm: number;
  raceDistanceKm: number;
  raceWeekMonday: string;
  baseEndMult: number;
  buildEndMult: number;
  peakMult: number;
  deloadFactor: number;
}): SimulatorWeek[] {
  const {
    startMonday,
    totalWeeks,
    blockCounts,
    baseWeeklyKm,
    raceDistanceKm,
    raceWeekMonday,
    baseEndMult,
    buildEndMult,
    peakMult,
    deloadFactor,
  } = params;

  const order: RaceBlockKey[] = ['base', 'build', 'peak', 'taper'];
  const weeks: SimulatorWeek[] = [];
  const peakKm = baseWeeklyKm * peakMult;
  let weekNumber = 1;

  for (const block of order) {
    const n = blockCounts[block] || 0;
    for (let i = 0; i < n; i++, weekNumber++) {
      if (weekNumber > totalWeeks) break;
      const monday = addDaysYmd(startMonday, (weekNumber - 1) * 7);
      const isRaceWeek = monday === raceWeekMonday;
      let km: number;

      if (block === 'base') {
        const p = n <= 1 ? 0.5 : i / (n - 1);
        km = baseWeeklyKm * (1 + (baseEndMult - 1) * p);
      } else if (block === 'build') {
        const p = n <= 1 ? 1 : i / (n - 1);
        km = baseWeeklyKm * (baseEndMult + (buildEndMult - baseEndMult) * p);
      } else if (block === 'peak') {
        const p = n <= 1 ? 0.5 : i / (n - 1);
        km = baseWeeklyKm * (buildEndMult + (peakMult - buildEndMult) * p);
      } else {
        if (isRaceWeek) {
          km = raceDistanceKm + Math.min(8, Math.max(2, peakKm * 0.12));
        } else {
          const mult = n <= 1 ? 0.7 : i === n - 1 ? 0.55 : 0.78;
          km = peakKm * mult;
        }
      }

      let isDeload = false;
      if (
        (block === 'base' || block === 'build') &&
        weekNumber > 1 &&
        weekNumber % 4 === 0 &&
        !isRaceWeek
      ) {
        km *= deloadFactor;
        isDeload = true;
      }

      km = Math.max(0, Math.min(110, km));

      weeks.push({
        weekNumber,
        startDate: monday,
        endDate: addDaysYmd(monday, 6),
        block,
        km: round1(km),
        isDeload,
        isRaceWeek,
      });
    }
  }

  return weeks;
}

function summarizeBlocks(weeks: SimulatorWeek[]): SimulatorBlockSummary[] {
  const order: RaceBlockKey[] = ['base', 'build', 'peak', 'taper'];
  const summaries: SimulatorBlockSummary[] = [];
  for (const block of order) {
    const list = weeks.filter((w) => w.block === block);
    if (list.length === 0) continue;
    const total = list.reduce((sum, w) => sum + w.km, 0);
    summaries.push({
      block,
      label: RACE_BLOCK_META[block].label,
      startWeek: list[0].weekNumber,
      endWeek: list[list.length - 1].weekNumber,
      weeks: list.length,
      avgKm: round1(total / list.length),
      peakKm: round1(Math.max(...list.map((w) => w.km))),
      totalKm: round1(total),
      startDate: list[0].startDate,
      endDate: list[list.length - 1].endDate,
    });
  }
  return summaries;
}

function resolveTargetTime(
  race: RegisteredRace,
  goals: RunningGoals | undefined,
  savedPlan: ComprehensiveTrainingPlan | null | undefined
): string {
  const candidates = [
    race.targetTime,
    savedPlan?.settings?.targetTime,
    goals?.targetFull,
    GYEONGJU_TARGET_TIME,
  ];
  for (const c of candidates) {
    if (c && parseTimeToSeconds(c) > 0) return c.trim();
  }
  return GYEONGJU_TARGET_TIME;
}

function planTargetsRace(
  plan: ComprehensiveTrainingPlan | null | undefined,
  race: RegisteredRace
): boolean {
  if (!plan || !Array.isArray(plan.weeks) || plan.weeks.length === 0) return false;
  const s = plan.settings;
  if (!s) return false;
  if (s.targetRaceId && s.targetRaceId === race.id) return true;
  if (s.endDate && s.endDate === race.date) return true;
  if (plan.targetRaceSummary?.raceDate === race.date) return true;
  if (s.targetRaceName && race.name && s.targetRaceName.includes(race.name)) return true;
  return false;
}

function resolveBaseWeeklyKm(params: {
  savedPlan: ComprehensiveTrainingPlan | null | undefined;
  planMatchesRace: boolean;
  recentWeeklyAvgKm: number;
  currentVdot: number;
}): { baseWeeklyKm: number; baseSource: 'plan' | 'recent' | 'vdot-default' } {
  const { savedPlan, planMatchesRace, recentWeeklyAvgKm, currentVdot } = params;

  const planBase = savedPlan?.settings?.baseWeeklyKm;
  if (planMatchesRace && typeof planBase === 'number' && planBase > 0) {
    return { baseWeeklyKm: round1(planBase), baseSource: 'plan' };
  }
  if (recentWeeklyAvgKm >= 10) {
    return { baseWeeklyKm: recentWeeklyAvgKm, baseSource: 'recent' };
  }
  const fallback = currentVdot >= 52 ? 50 : currentVdot >= 45 ? 42 : currentVdot >= 38 ? 36 : 30;
  return { baseWeeklyKm: fallback, baseSource: 'vdot-default' };
}

function projectScenario(params: {
  id: ScenarioId;
  name: string;
  tagline: string;
  description: string;
  weeklyKm: SimulatorWeek[];
  baseWeeklyKm: number;
  currentVdot: number;
  totalWeeks: number;
  targetSeconds: number;
  qualityK: number;
}): RaceSimScenario {
  const { weeklyKm, baseWeeklyKm, currentVdot, totalWeeks, targetSeconds, qualityK } = params;
  const totalKm = round1(weeklyKm.reduce((sum, w) => sum + w.km, 0));
  const avgWeeklyKm = weeklyKm.length > 0 ? round1(totalKm / weeklyKm.length) : 0;
  const peakWeeklyKm = weeklyKm.length > 0 ? round1(Math.max(...weeklyKm.map((w) => w.km))) : 0;
  const avgMult = baseWeeklyKm > 0 ? avgWeeklyKm / baseWeeklyKm : 1;

  // 주기가 길수록 적응 시간이 충분(24주 이상 1.0), 볼륨이 클수록 VDOT 상승폭이 커진다.
  const cycleFactor = Math.min(1, Math.max(0.15, totalWeeks / 24));
  const gain = cycleFactor * avgMult * qualityK;
  const projectedVdotRaw = currentVdot + gain;
  const projectedVdot = Math.round(projectedVdotRaw * 10) / 10;
  const projectedSeconds = Math.round(marathonSecondsForVdot(projectedVdotRaw));
  const deltaSeconds = projectedSeconds - targetSeconds;

  return {
    id: params.id,
    name: params.name,
    tagline: params.tagline,
    description: params.description,
    weeklyKm,
    blocks: summarizeBlocks(weeklyKm),
    totalKm,
    avgWeeklyKm,
    peakWeeklyKm,
    projectedVdot,
    projectedTime: formatSecondsToTime(projectedSeconds, true),
    projectedSeconds,
    deltaSeconds,
    hitTarget: deltaSeconds <= 0,
    vdotGap: Math.round((calculateVDOT(42195, targetSeconds) - projectedVdot) * 10) / 10,
  };
}

function buildPlanReference(params: {
  savedPlan: ComprehensiveTrainingPlan | null | undefined;
  planMatchesRace: boolean;
  simulationWeeksTemplate: SimulatorWeek[];
  baseWeeklyKm: number;
  currentVdot: number;
  totalWeeks: number;
  targetSeconds: number;
}): PlanReference | null {
  const { savedPlan, planMatchesRace, simulationWeeksTemplate, baseWeeklyKm, currentVdot, totalWeeks, targetSeconds } = params;
  if (!savedPlan || !planMatchesRace || !Array.isArray(savedPlan.weeks) || savedPlan.weeks.length === 0) {
    return null;
  }
  const byStart = new Map<string, number>();
  for (const w of savedPlan.weeks) {
    if (w && w.startDateStr) {
      const target = w.targetWeeklyKm;
      const km =
        typeof target === 'number' && Number.isFinite(target) && target >= 0
          ? target
          : (w.days || []).reduce((sum, d) => sum + (Number(d.distanceKm) || 0), 0);
      if (Number.isFinite(km)) byStart.set(w.startDateStr, km);
    }
  }

  const weeks: SimulatorWeek[] = [];
  let missing = 0;
  for (const tpl of simulationWeeksTemplate) {
    const km = byStart.get(tpl.startDate);
    if (km === undefined) {
      missing++;
      continue;
    }
    weeks.push({ ...tpl, km: round1(km), isDeload: false });
  }
  // 저장 플랜이 시뮬레이션 기간의 80% 이상을 덮을 때만 참고선으로 표시
  if (weeks.length === 0 || weeks.length < simulationWeeksTemplate.length * 0.8) return null;

  const totalKm = round1(weeks.reduce((sum, w) => sum + w.km, 0));
  const avgWeeklyKm = weeks.length > 0 ? round1(totalKm / weeks.length) : 0;
  const peakWeeklyKm = weeks.length > 0 ? round1(Math.max(...weeks.map((w) => w.km))) : 0;
  const avgMult = baseWeeklyKm > 0 ? avgWeeklyKm / baseWeeklyKm : 1;
  const cycleFactor = Math.min(1, Math.max(0.15, totalWeeks / 24));
  const gain = cycleFactor * avgMult * 1.67;
  const projectedVdotRaw = currentVdot + gain;
  const projectedVdot = Math.round(projectedVdotRaw * 10) / 10;
  const projectedSeconds = Math.round(marathonSecondsForVdot(projectedVdotRaw));
  const deltaSeconds = projectedSeconds - targetSeconds;

  return {
    weeklyKm: weeks,
    blocks: summarizeBlocks(weeks),
    totalKm,
    avgWeeklyKm,
    peakWeeklyKm,
    projectedVdot,
    projectedTime: formatSecondsToTime(projectedSeconds, true),
    deltaSeconds,
    hitTarget: deltaSeconds <= 0,
    sourceLabel: '저장된 훈련 플랜 기준',
  };
}

export interface BuildSimulationParams {
  races?: RegisteredRace[];
  goals?: RunningGoals;
  records?: RunningRecords;
  currentVdot?: number;
  sessions?: TrainingSession[];
  savedPlan?: ComprehensiveTrainingPlan | null;
  todayStr?: string;
}

export function buildRaceBlockSimulation(params: BuildSimulationParams): RaceBlockSimulation {
  const {
    races,
    goals,
    records,
    sessions,
    savedPlan,
    todayStr = getKstTodayDateStr(),
  } = params;

  const { race, isFallback } = pickSimulatorRace(races, todayStr);

  // 현재 VDOT: 전달값 → PB 기록 추정 → 기본 45.0
  let currentVdot = params.currentVdot && params.currentVdot > 0 ? params.currentVdot : 0;
  if (!currentVdot && records) {
    if (records.pb10k) currentVdot = calculateVDOT(10000, parseTimeToSeconds(records.pb10k));
    else if (records.pb5k) currentVdot = calculateVDOT(5000, parseTimeToSeconds(records.pb5k));
    else if (records.pbHalf) currentVdot = calculateVDOT(21097.5, parseTimeToSeconds(records.pbHalf));
    else if (records.pbFull) currentVdot = calculateVDOT(42195, parseTimeToSeconds(records.pbFull));
  }
  if (!currentVdot || !Number.isFinite(currentVdot)) currentVdot = 45.0;
  currentVdot = Math.round(currentVdot * 10) / 10;

  const targetTime = resolveTargetTime(race, goals, savedPlan);
  const targetTimeSeconds = parseTimeToSeconds(targetTime) || parseTimeToSeconds(GYEONGJU_TARGET_TIME);
  const targetVdot = calculateVDOT(42195, targetTimeSeconds);
  const raceDistanceKm = getRaceDistanceKm(race);

  const planMatchesRace = planTargetsRace(savedPlan, race);
  const recentWeeklyAvgKm = computeRecentWeeklyAverageKm(
    sessions,
    todayStr,
    todayStr < race.date ? todayStr : race.date
  );
  const { baseWeeklyKm, baseSource } = resolveBaseWeeklyKm({
    savedPlan,
    planMatchesRace,
    recentWeeklyAvgKm,
    currentVdot,
  });

  const startMonday = mondayOfYmd(todayStr);
  const raceWeekMonday = mondayOfYmd(race.date);
  const totalWeeks = Math.max(1, Math.min(60, Math.round(diffDaysYmd(startMonday, raceWeekMonday) / 7) + 1));
  const blockCounts = partitionBlocks(totalWeeks);

  const scenarios: RaceSimScenario[] = SCENARIO_PARAMS.map((p) => {
    const weeklyKm = buildScenarioWeeks({
      startMonday,
      totalWeeks,
      blockCounts,
      baseWeeklyKm,
      raceDistanceKm,
      raceWeekMonday,
      baseEndMult: p.baseEndMult,
      buildEndMult: p.buildEndMult,
      peakMult: p.peakMult,
      deloadFactor: p.deloadFactor,
    });
    return projectScenario({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      description: p.description,
      weeklyKm,
      baseWeeklyKm,
      currentVdot,
      totalWeeks,
      targetSeconds: targetTimeSeconds,
      qualityK: p.qualityK,
    });
  });

  const refTemplate = buildScenarioWeeks({
    startMonday,
    totalWeeks,
    blockCounts,
    baseWeeklyKm,
    raceDistanceKm,
    raceWeekMonday,
    baseEndMult: SCENARIO_PARAMS[0].baseEndMult,
    buildEndMult: SCENARIO_PARAMS[0].buildEndMult,
    peakMult: SCENARIO_PARAMS[0].peakMult,
    deloadFactor: SCENARIO_PARAMS[0].deloadFactor,
  });

  const planReference = buildPlanReference({
    savedPlan,
    planMatchesRace,
    simulationWeeksTemplate: refTemplate,
    baseWeeklyKm,
    currentVdot,
    totalWeeks,
    targetSeconds: targetTimeSeconds,
  });

  return {
    race,
    isFallbackRace: isFallback,
    targetTime,
    targetTimeSeconds,
    targetVdot,
    currentVdot,
    baseWeeklyKm,
    baseSource,
    recentWeeklyAvgKm,
    totalWeeks,
    startMonday,
    raceWeekMonday,
    raceDate: race.date,
    raceDistanceKm,
    blockCounts,
    scenarios,
    planReference,
  };
}
