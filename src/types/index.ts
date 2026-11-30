export type ShoeCategory = '데일리' | '스피드' | '장거리' | '레이싱' | '트레일';

export interface PhysicalInfo {
  height: number; // cm
  weight: number; // kg
  age: number; // years (auto-calculated from birthYear)
  birthYear?: number; // 출생년도 (예: 1993)
  updatedAt?: string;
}

export interface RunningShoe {
  id: string;
  name: string;
  brand: string;
  category: ShoeCategory;
  size?: string; // 신발 사이즈 (mm, e.g. "270mm" or "270")
  mileage: number; // km
  maxMileage?: number; // target lifespan km (default 600-800km)
  review: string; // 한줄평
  imageUrl?: string; // 러닝화 상품 사진 URL 또는 Data URL
  createdAt: string;
}

export interface RegisteredRace {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  course: string; // 풀, 하프, 10K, 기타 등
  customDistanceKm?: number; // 기타 코스 직접 입력 거리 (km, 예: 7.5, 32)
  location: string;
  websiteUrl?: string;
  isTarget?: boolean;
  targetTime?: string; // specific target time e.g. "03:15:00"
  priority?: 'A' | 'B' | 'C'; // 대회 중요도 우선순위: A(메인목표), B(중간점검), C(연습대회)
  importance?: 'A-Race (메인 목표)' | 'B-Race (중간 점검)' | 'C-Race (연습 대회)' | string;
  createdAt: string;

  // Actual Race Record, Bib Number & History
  bibNumber?: string; // 배번호 (예: "#11111", "A-1024")
  actualRecord?: string; // 실제 완주 기록 (예: "01:29:45", "03:15:20")
  actualPace?: string; // 실제 평균 페이스 (예: "4'15\"")
  rank?: string; // 대회 순위 (예: "전체 142위 / 3,500명", "연령대 18위")
  status?: 'scheduled' | 'completed' | 'dnf' | 'dns'; // 대회 참가 상태
  raceReview?: string; // 참가 대회 소감 및 후기
  certificateUrl?: string; // 모바일 기록증/사진 링크
}

export interface RunningRecords {
  pb5k: string; // "00:21:30"
  pb10k: string; // "00:44:15"
  pbHalf: string; // "01:38:20"
  pbFull: string; // "03:28:40"
  maxHr: number; // bpm e.g. 192
  thresholdHr: number; // bpm e.g. 172
  updatedAt?: string;
}

export interface RunningGoals {
  target10k: string; // "00:39:59"
  targetHalf: string; // "01:29:59"
  targetFull: string; // "03:09:59"
  targetRaceName?: string;
  updatedAt?: string;
}

export interface TrainingLap {
  lap: number | string;
  time: string;
  cumulativeTime: string;
  distanceKm: number;
  avgPace: string;
  avgGap?: string;
  avgHr: number;
  maxHr: number;
}

export interface TrainingSession {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  totalDistanceKm: number;
  totalTime: string;
  avgPace: string;
  avgHr: number;
  maxHr: number;
  notes?: string;
  shoeName?: string; // 착용 러닝화 (마일리지 연동 없음)
  shoeId?: string;
  laps: TrainingLap[];
  createdAt: string;
}

export type SpeedWorkoutType =
  // 저강도 포인트 (존3 구간 - Zone 3 Aerobic Power)
  | '존3 마라톤 페이스주'
  | '존3 모더레이트런'
  | '존3 유산소 역치주'
  // 중강도 포인트 (역치 구간 - Zone 4 Threshold)
  | '템포런'
  | '크루즈 인터벌'
  | '변속주(파틀렉)'
  | '빌드업주'
  // 고강도 포인트 (역치 이상 인터벌 등 - Zone 5 VO2max & Anaerobic)
  | '인터벌'
  | '800m 인터벌'
  | '1~3k 인터벌'
  | '언덕훈련'
  | '400m 숏 인터벌';

export type WorkoutPointTier = 'low' | 'moderate' | 'high'; // 저 - 존3구간 | 중 - 역치구간 | 고 - 역치 이상 인터벌 등

export type IntensityCategory =
  | 'highIntensity'
  | 'moderateIntensity'
  | 'lowIntensityPoint'
  | 'longRun'
  | 'recovery';

export interface WeeklyPlanSettings {
  trainingDays: ('월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일')[];
  speedDay: '월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일' | '없음';
  speedWorkoutType: SpeedWorkoutType;
  buildupPattern?: 'block_3_4k' | 'continuous_1k' | 'continuous_400m';
  longRunDay: '월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일' | '없음';
  targetRaceCourse?: '10K' | '하프' | '풀코스';
  updatedAt?: string;
}

export interface WorkoutStage {
  step: string; // e.g. "1단계 (1~3km)"
  distanceKm: number;
  pace: string;
  zone: string;
  focus: string;
}

export interface RecommendedShoeInfo {
  shoeId?: string;
  shoeName: string;
  brand?: string;
  category?: ShoeCategory;
  reason: string;
}

export interface RaceWeightDetail {
  raceId?: string;
  raceName: string;
  raceDate: string;
  course: string;
  dDayDays: number;
  dDayWeeks: number;
  periodizationPhase: string;
  racePriority?: 'A' | 'B' | 'C';
  importanceGrade: 'A-Race (메인 목표)' | 'B-Race (중간 점검)' | 'C-Race (연습 대회)';
  importanceWeight: number; // e.g. 1.3
  paceIntensityLevel: string; // e.g. '고강도 목표 (High)'
  targetRacePace: string;
  taperingVolumeCutPct: number;
  taperingLsdDistKm: number;
  taperScaleNote?: string;
  weightedGuidance: string;
  isEasyRunCruiseLoad?: boolean; // 10km 6'00" 페이스 등 평소 이지런 연장 부하 여부
  easyRunCruiseNote?: string; // 이지런 연장 부하에 따른 테이퍼링 감량 배제/최소화 과학적 근거 설명
}

export interface RunnerStateAnalysis {
  // Weekly mileage trend
  recent4WeeksDistances: { weekLabel: string; distanceKm: number }[];
  avgWeeklyMileage4Weeks: number; // e.g. 35.0 km
  lastWeekDistance: number; // e.g. 31.8 km
  peakWeeklyDistance: number; // e.g. 40.6 km
  mileageTrend: '증가세' | '안정유지' | '감소세' | '초기빌드';
  trendRatio: number; // percentage change vs 4-week average
  
  // Training Intensity & ACWR (Acute:Chronic Workload Ratio - rolling window based on yesterday)
  acuteLoadKm: number; // Rolling 7 days ending yesterday (baseDate-6 ~ baseDate)
  chronicLoadKm: number; // Rolling 28 days ending yesterday / 4 (weekly average km)
  acwr: number; // acuteLoad / chronicLoad (0.8~1.3 is sweet spot)
  acwrBaseDateLabel?: string; // e.g. "11.29"
  acuteRangeLabel?: string; // e.g. "11.23 ~ 11.29"
  chronicRangeLabel?: string; // e.g. "11.02 ~ 11.29"
  acutePeriodLabel?: string; // e.g. "11.23 ~ 11.29 (어제 11.29 기준)"
  fatigueRisk: '안전(스위트스팟)' | '주의(과부하 위험)' | '부족(언더트레이닝)' | '회복권장';
  
  // Longest recent run
  recentLongestRunKm: number;
  
  // Adjusted Plan Guidance
  recommendedWeeklyKm: number;
  mileageAdjustmentNote: string;
  intensityAdjustmentNote: string;
  longRunRecommendedKm: number;
  speedVolumeRecommendedKm: number;
  lastWeekLabel?: string; // e.g. "09/21~09/27 (월~일)"
  thisWeekLoggedKm?: number; // e.g. 10.5 km run so far this week
  thisWeekSessionsCount?: number;
  thisWeekDaysDone?: string[]; // e.g. ['월요일']
  remainingWeeklyPlanKm?: number; // e.g. 29.5 km
  
  // Registered Target Race weighting reflection
  raceWeightDetail?: RaceWeightDetail;
}

export interface WeeklyPlanDay {
  day: string; // 월요일, 화요일, ...
  dayShort: string; // Mon, Tue, ...
  dateStr?: string; // YYYY-MM-DD
  type: '조깅' | '템포런' | '인터벌' | 'LSD' | '회복주' | '휴식' | '대회' | '언덕훈련' | '빌드업주' | '변속주(파틀렉)';
  title: string;
  distanceKm: number;
  targetPace: string;
  targetZone: string;
  description: string;
  purpose?: string; // 상세 훈련 목적 (심폐 적응, 젖산 역치, 근지구력 등)
  intensity: '낮음' | '보통' | '높음' | '휴식';
  stages?: WorkoutStage[];
  recommendedShoe?: RecommendedShoeInfo;
  isCompleted?: boolean;
  actualSession?: {
    id: string;
    title: string;
    totalDistanceKm: number;
    avgPace: string;
    avgHr?: number;
    maxHr?: number;
    shoeName?: string;
    date: string;
  };

  // 훈련 부하 및 강도 저장 필드 (원클릭 강도 전환 연동)
  trainingLoad?: number; // 훈련 부하 점수 (pt)
  loadMultiplier?: number; // 부하 가중치 배수 (2.8x, 2.2x, 1.6x, 1.4x, 1.0x, 0x)
  intensityCategory?: IntensityCategory; // 5단계 세분화 강도
  userCategoryOverride?: IntensityCategory; // 러너의 수동 원클릭 강도 전환 오버라이드
}

export type PlanPeriodizationPhase =
  | '기초 유산소 구축기 (Base)'
  | '스피드/지구력 빌드업기 (Build)'
  | '목표 페이스 특화기 (Peak)'
  | '테이퍼링 감량기 (Tapering)'
  | '대회 직전 조정기 (Race Week)'
  | '회복 및 디로드 (Recovery)'
  | '지속 점진적 과부하 (Progression)';

export type TrainingPlanDurationPreset =
  | 'to_target_race'
  | '4weeks'
  | '8weeks'
  | '12weeks'
  | '16weeks'
  | 'custom';

export interface PlanWeek {
  weekNumber: number; // 1부터 시작
  startDateStr: string; // YYYY-MM-DD
  endDateStr: string; // YYYY-MM-DD
  weekLabel: string; // e.g. "1주차 (10/05~10/11)"
  phase: PlanPeriodizationPhase;
  phaseBadgeColor: string;
  phaseDescription: string;
  focus: string; // 주간 핵심 목표
  targetWeeklyKm: number;
  completedKm?: number;
  days: WeeklyPlanDay[];
  raceInThisWeek?: RegisteredRace;
  isCurrentWeek?: boolean;

  // 주간 훈련 부하 저장 필드
  totalLoadScore?: number; // 주간 실반영 총 부하 점수 (pt)
  plannedTotalLoadScore?: number; // 주간 계획 기준 총 부하 점수 (pt)
  categoryOverrides?: Record<string, IntensityCategory>; // 주차별 원클릭 강도 전환 오버라이드 맵

  // 다중 대회(2~3개) 연계 주기화 맥락
  multiRaceContext?: {
    governingRaceName?: string;
    governingCourse?: string;
    governingPriority?: string;
    dDayWeeks?: number;
    dDayDays?: number;
    stageNote?: string;
    secondaryRacesSummary?: string;
    upcomingRaces?: {
      raceName: string;
      course: string;
      priority: string;
      dDayWeeks: number;
      dDayDays: number;
      status: string;
    }[];
  };
}

export interface TrainingPlanPeriodSettings {
  startDate: string; // YYYY-MM-DD
  startDateMode?: 'today' | 'next_monday' | 'custom';
  endDate: string; // YYYY-MM-DD
  durationWeeks: number;
  durationPreset: TrainingPlanDurationPreset;
  targetRaceId?: string; // 선택된 목표 대회 ID
  targetRaceName?: string;
  targetCourse?: string; // '풀코스' | '하프' | '10K' | '5K' | '지속발전'
  targetTime?: string;
  targetPace?: string; // e.g. "4'30\"/km" or "5'00\""
  goalMode: 'race' | 'target_goal' | 'continuous_progression'; // 특정 참가대회 vs 목표 거리/페이스 직접 설정 vs 현상태 기준 지속 발전
  trainingDays: ('월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일')[];
  speedDay: '월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일' | '없음';
  speedWorkoutType?: SpeedWorkoutType;
  speedWorkoutTypes?: SpeedWorkoutType[]; // 다중 선택 목록 (로테이션 회전 적용)
  buildupPattern?: 'block_3_4k' | 'continuous_1k' | 'continuous_400m'; // 3~4k 단위 vs 1k 지속 vs 400m 트랙 단위 빌드업
  longRunDay: '월요일' | '화요일' | '수요일' | '목요일' | '금요일' | '토요일' | '일요일' | '없음';
  baseWeeklyKm?: number;
  updatedAt?: string;
}

export interface PlanFitnessAudit {
  fitScore: number; // 0 ~ 100
  fitGrade: '최적 정합성' | '우수' | '적정' | '주의' | '과부하 위험';
  currentVdot: number;
  targetVdot: number;
  vdotGap: number;
  requiredMonthlyVdotGain: number;
  feasibilityAssessment: string;
  targetPaceFormatted: string;
  currentEstimatedPaceFormatted: string;
  paceGapSeconds: number;
  baselineWeeklyKm: number;
  peakWeeklyKm: number;
  recommendedPeakKmRange: string;
  peakLsdKm: number;
  recommendedLsdKmRange: string;
  auditDetails: {
    category: '주간 마일리지' | '포인트 강도' | 'LSD 장거리' | '주기화 및 회복';
    status: '최적' | '적정' | '주의';
    title: string;
    summary: string;
    recommendation: string;
  }[];
  coachingSummary: string;
}

export interface MultiRacePlanItem {
  raceId?: string;
  raceName: string;
  raceDate: string;
  dDayDays: number;
  dDayWeeks: number;
  dDayText: string;
  course: string;
  courseDistKm: number;
  priority: 'A' | 'B' | 'C' | string;
  isMainTarget: boolean;
  targetTime?: string;
  targetPace?: string;
  role: '메인 목표 레이스' | '실전 점검 및 페이스 테스트' | '서브 목표 레이스';
  weekNumber: number; // 플랜 내 해당 대회가 치러지는 주차 (1부터 시작)
  periodizationStrategy: string;
}

export interface MultiRacePlanSummary {
  racesCount: number;
  activeRaces: MultiRacePlanItem[];
  multiRaceStrategyDescription: string;
  coachingGuidance: string;
}

export interface ComprehensiveTrainingPlan {
  id: string;
  createdAt: string;
  updatedAt: string;
  settings: TrainingPlanPeriodSettings;
  weeks: PlanWeek[];
  totalWeeks: number;
  totalPlannedKm: number;
  totalPlannedSessions: number;
  targetRaceSummary?: {
    raceName: string;
    raceDate: string;
    dDayWeeks: number;
    dDayDays?: number;
    dDayText?: string;
    course: string;
    priority: string;
    targetTime?: string;
    targetPace?: string;
  };
  // 2~3개 등록 대회 복합 연계 주기화 요약
  multiRaceSummary?: MultiRacePlanSummary;
  runnerAnalysisSummary: {
    currentVdot: number;
    baselineWeeklyKm: number;
    progressionDescription: string;
    continuousProgression: boolean;
    acwrValue: number;
    fatigueRisk: string;
  };
  fitnessAudit?: PlanFitnessAudit;

  // 전체 플랜 훈련 부하 및 원클릭 강도전환 오버라이드 저장
  totalPlanLoadScore?: number; // 전체 플랜 누적 총 훈련 부하 점수 (pt)
  categoryOverrides?: Record<string, IntensityCategory>; // 전체 일자별 원클릭 강도 전환 오버라이드 맵 ({ "1_화요일": "highIntensity", ... })
}

export interface MarathonEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: string;
  region: '서울' | '경기/인천' | '강원' | '충청/대전' | '전라/광주' | '경상/대구/부산' | '제주' | '해외' | string;
  courses: ('풀' | '하프' | '10K' | '5K')[];
  location: string;
  websiteUrl: string;
  status: '접수중' | '접수예정' | '마감임박' | '접수마감';
  isOverseas?: boolean;
  host?: string;
}

/* ============================================================================
 * Race Strategy Tips (AI 레이스 영양 섭취 및 페이스 조절 전략 팁)
 * ============================================================================ */
export interface EnergyGelScheduleItem {
  km: number;
  timeApprox?: string;
  item: string;
  action: string;
  note: string;
}

export interface RaceStrategyNutritionTips {
  carboLoading: {
    timing: string; // e.g. "D-3 ~ 대회 전날"
    focus: string;
    tips: string[];
  };
  raceMorning: {
    timing: string; // e.g. "대회 3~4시간 전 & 1시간 전"
    focus: string;
    tips: string[];
  };
  duringRace: {
    timing: string; // e.g. "레이스 진행 중"
    hydrationStrategy: string;
    energyGelSchedule: EnergyGelScheduleItem[];
    tips: string[];
  };
  postRace?: {
    timing: string;
    focus: string;
    tips: string[];
  };
}

export interface RaceStrategyPacingPhase {
  phaseName: string; // e.g. "초반 안정화 (Start & Settle)"
  distanceRange: string; // e.g. "0 ~ 5km"
  percentageRange: string; // e.g. "0 ~ 12%"
  targetPace: string; // e.g. "4'45\" ~ 4'50\"/km"
  heartRateZone: string; // e.g. "Zone 2~3 (140~152 bpm)"
  tacticalTip: string;
  mentalCue: string;
}

export interface RaceStrategyPacingTips {
  overallPhilosophy: string;
  strategyType: 'Negative Split (후반 가속)' | 'Even Pacing (정속 순항)' | 'Controlled Aggressive (선두 방어)';
  recommendedCadence: string;
  phases: RaceStrategyPacingPhase[];
  keyTactics: string[];
}

export interface RaceStrategyTipsData {
  raceName: string;
  course: string;
  distanceKm: number;
  targetTime: string;
  targetPace: string;
  dDay: number;
  summary: string;
  nutrition: RaceStrategyNutritionTips;
  pacing: RaceStrategyPacingTips;
  keyChecklist: string[];
  generatedAt?: string;
  source?: 'gemini-ai' | 'sports-science-engine';
}

