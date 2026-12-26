import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  TrendingUp,
  Target,
  Heart,
  Save,
  Calculator,
} from 'lucide-react';
import { RunningGoals, RunningRecords, TrainingSession } from '../types';
import { estimateBestVDOT, evaluateRunningGoal } from '../lib/vdot';
import { verifyRunnerSecurityKey } from '../lib/security';
import { WeeklyDistanceBarChart } from './WeeklyDistanceBarChart';
import { TrainingAnalyticsDashboard } from './TrainingAnalyticsDashboard';
import { HeartRateTrendAnalytics } from './HeartRateTrendAnalytics';
import { GoalProgressBarSection } from './GoalProgressBarSection';

export type DashboardAnalyticsTab = 'rolling7' | 'weekly' | 'heartrate' | 'goals';

interface DashboardAnalyticsDeckProps {
  sessions: TrainingSession[];
  records: RunningRecords;
  goals: RunningGoals;
  activeTab?: DashboardAnalyticsTab;
  onChangeTab?: (tab: DashboardAnalyticsTab) => void;
  onSaveGoals: (goals: RunningGoals) => Promise<void>;
  onOpenPaceCalculator?: () => void;
  onNavigateToRecords?: () => void;
}

export const DashboardAnalyticsDeck: React.FC<DashboardAnalyticsDeckProps> = ({
  sessions,
  records,
  goals,
  activeTab: controlledTab,
  onChangeTab: controlledOnChangeTab,
  onSaveGoals,
  onOpenPaceCalculator,
  onNavigateToRecords,
}) => {
  const [internalTab, setInternalTab] = useState<DashboardAnalyticsTab>('rolling7');
  const currentTab = controlledTab !== undefined ? controlledTab : internalTab;
  const setTab = (tab: DashboardAnalyticsTab) => {
    if (controlledOnChangeTab) controlledOnChangeTab(tab);
    else setInternalTab(tab);
  };

  // Heart rate thresholds synced from records (passed to weekly & heartrate analytics)
  const [maxHr, setMaxHr] = useState(records?.maxHr ? records.maxHr.toString() : '190');
  const [thresholdHr, setThresholdHr] = useState(
    records?.thresholdHr ? records.thresholdHr.toString() : '172'
  );

  useEffect(() => {
    if (records) {
      if (records.maxHr != null) setMaxHr(records.maxHr.toString());
      if (records.thresholdHr != null) setThresholdHr(records.thresholdHr.toString());
    }
  }, [records]);

  const currentVDOT = useMemo(
    () => estimateBestVDOT(records || {}).vdot,
    [records]
  );

  // ==========================================
  // Goals State & Logic (Tab: 'goals')
  // ==========================================
  const [target10k, setTarget10k] = useState(goals?.target10k || '00:39:59');
  const [targetHalf, setTargetHalf] = useState(goals?.targetHalf || '01:29:29');
  const [targetFull, setTargetFull] = useState(goals?.targetFull || '03:19:59');
  const [evalSelectedDistance, setEvalSelectedDistance] = useState<'10K' | '하프' | '풀코스'>('풀코스');
  const [isSavingGoals, setIsSavingGoals] = useState(false);
  const [goalsSavedAlert, setGoalsSavedAlert] = useState(false);

  useEffect(() => {
    if (goals) {
      if (goals.target10k != null) setTarget10k(goals.target10k);
      if (goals.targetHalf != null) setTargetHalf(goals.targetHalf);
      if (goals.targetFull != null) setTargetFull(goals.targetFull);
    }
  }, [goals]);

  const liveGoals = useMemo(
    () => ({
      target10k: target10k || goals?.target10k || '',
      targetHalf: targetHalf || goals?.targetHalf || '',
      targetFull: targetFull || goals?.targetFull || '',
    }),
    [target10k, targetHalf, targetFull, goals]
  );

  const targetTimeForEval =
    evalSelectedDistance === '10K'
      ? target10k
      : evalSelectedDistance === '하프'
      ? targetHalf
      : targetFull;

  const goalEvaluation = useMemo(() => {
    return evaluateRunningGoal(currentVDOT, evalSelectedDistance, targetTimeForEval);
  }, [currentVDOT, evalSelectedDistance, targetTimeForEval]);

  const handleSaveGoalsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyRunnerSecurityKey('러닝 목표 기록 저장');
    if (!ok) return;

    setIsSavingGoals(true);
    await onSaveGoals({
      target10k: target10k.trim(),
      targetHalf: targetHalf.trim(),
      targetFull: targetFull.trim(),
    });
    setIsSavingGoals(false);
    setGoalsSavedAlert(true);
    setTimeout(() => setGoalsSavedAlert(false), 2500);
  };

  const TABS: { id: DashboardAnalyticsTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'rolling7', label: '최근 7일', icon: Calendar },
    { id: 'weekly', label: '주간', icon: TrendingUp },
    { id: 'heartrate', label: '심박', icon: Heart },
    { id: 'goals', label: '러닝목표', icon: Target },
  ];

  return (
    <section id="dashboard-analytics-deck" className="w-full mb-6">
      {/* Connected Tab Header Bar (상위 탭 제목 영역 - 하위 컨텐츠와 빈틈없이 일체형 연결) */}
      <div className="relative pt-1 px-1 sm:px-2 bg-stone-100/90 dark:bg-stone-900/90 border-x-2 border-t-2 border-emerald-600/30 dark:border-emerald-500/30 backdrop-blur-md rounded-t-2xl sm:rounded-t-3xl transition-colors">
        {/* Category Context Strip */}
        <div className="flex items-center justify-between px-2.5 py-1 mb-1 text-[11px] text-stone-600 dark:text-stone-300">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-700 dark:bg-rose-400" />
            <span className="font-mono font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
              마일리지 & 생체 분석 덱
            </span>
            <span className="text-stone-400">/</span>
            <span className="text-rose-900 dark:text-rose-300 font-bold whitespace-normal leading-tight">
              {currentTab === 'rolling7' && '최근 7일간 일자별 훈련 마일리지 대시보드'}
              {currentTab === 'weekly' && '주간 마일리지 추세 & 훈련 부하 강도 분석'}
              {currentTab === 'heartrate' && '페이스별 심박 흐름 & 심폐 유산소 효율 분석'}
              {currentTab === 'goals' && '러닝 목표 & AI 실현 타당성 분석'}
            </span>
          </div>
        </div>

        {/* 4-Tab Navigation Buttons Row - Active tab bottom blends seamlessly into body container below */}
        <nav
          aria-label="상위 마일리지 및 생체 분석 탭"
          className="grid grid-cols-4 gap-1 sm:gap-2 items-end -mb-[2px] relative z-20"
        >
          {TABS.map((tab) => {
            const isActive = currentTab === tab.id;
            const Icon = tab.icon;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTab(tab.id)}
                className={`group relative flex items-center justify-center gap-1 sm:gap-2 transition-all duration-150 cursor-pointer select-none ${
                  isActive
                    ? 'bg-white dark:bg-stone-900 text-stone-950 dark:text-white font-extrabold shadow-sm border-t-2 border-x-2 border-t-emerald-600 dark:border-t-emerald-500 border-x-emerald-600/40 dark:border-x-emerald-500/40 border-b-2 border-b-white dark:border-b-stone-900 rounded-t-xl sm:rounded-t-2xl z-30 py-2 sm:py-3 px-1 sm:px-3'
                    : 'bg-stone-200/60 dark:bg-stone-850/60 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-white/70 dark:hover:bg-stone-800 font-bold border-t border-x border-stone-200/80 dark:border-stone-800 border-b-2 border-b-emerald-600/35 dark:border-b-emerald-500/35 rounded-t-lg sm:rounded-t-xl py-1.5 sm:py-2.5 px-1 sm:px-2.5'
                }`}
              >
                <div
                  className={`p-1 sm:p-1.5 rounded-lg transition-colors shrink-0 ${
                    isActive
                      ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 ring-1 ring-rose-500/30'
                      : 'bg-white/60 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 group-hover:text-rose-700 dark:group-hover:text-rose-300'
                  }`}
                >
                  <Icon className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
                </div>
                <span className={`text-[11px] sm:text-xs md:text-sm truncate ${isActive ? 'font-black tracking-tight text-stone-900 dark:text-white' : 'font-semibold'}`}>
                  {tab.label}
                </span>
                {isActive && (
                  <span className="absolute top-0 left-3 right-3 h-[2px] bg-gradient-to-r from-emerald-600 via-rose-700 to-emerald-600 rounded-full" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Connected Tab Content Deck Container - Seamlessly united with active tab */}
      <div className="w-full p-4 sm:p-6 rounded-b-2xl sm:rounded-b-3xl bg-white dark:bg-stone-900 border-b-2 border-x-2 border-emerald-600/35 dark:border-emerald-500/35 shadow-xl text-stone-800 dark:text-stone-100 transition-colors relative z-10">
        {/* Active Tab Anchor Header - Visually connects the chosen tab with this content panel */}
        

        {/* Tab 1: 최근 7일간 훈련 마일리지 대시보드 */}
        {currentTab === 'rolling7' && (
          <div className="animate-fadeIn">
            <WeeklyDistanceBarChart
              sessions={sessions}
              maxHr={parseInt(maxHr, 10) || 190}
              thresholdHr={parseInt(thresholdHr, 10) || undefined}
              onNavigateToRecords={onNavigateToRecords}
              isNested={true}
            />
          </div>
        )}

        {/* Tab 2: 주간 마일리지 추세 & 훈련 강도 분석 */}
        {currentTab === 'weekly' && (
          <div className="animate-fadeIn">
            <TrainingAnalyticsDashboard
              sessions={sessions}
              maxHr={parseInt(maxHr, 10) || 190}
              thresholdHr={parseInt(thresholdHr, 10) || 172}
              isNested={true}
            />
          </div>
        )}

        {/* Tab 3: 페이스별 심박 흐름 & 심폐 효율 분석 */}
        {currentTab === 'heartrate' && (
          <div className="animate-fadeIn">
            <HeartRateTrendAnalytics
              sessions={sessions}
              maxHr={parseInt(maxHr, 10) || 190}
              thresholdHr={parseInt(thresholdHr, 10) || 172}
              isNested={true}
            />
          </div>
        )}

      {/* Tab 4: 러닝 목표 & AI 실현 타당성 분석 */}
      {currentTab === 'goals' && (
        <div
          id="running-goals-card"
          tabIndex={-1}
          className="space-y-6 outline-none transition-all duration-300 animate-fadeIn"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 bg-gradient-to-br from-rose-800 to-rose-950 text-white rounded-xl border border-rose-700/40 shadow-xs">
                <Target className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white flex items-center gap-2">
                  <span>러닝 목표 & AI 실현 타당성 분석</span>
                </h2>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  거리별 목표 완주 시간을 설정하면 VDOT 기반 달성 가능성과 전략을 진단합니다.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
              {onOpenPaceCalculator && (
                <button
                  type="button"
                  onClick={onOpenPaceCalculator}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-750 border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:text-stone-900 dark:hover:text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                  title="목표 거리와 예상 완주 시간으로 필요한 평균 페이스 계산하기"
                >
                  <Calculator className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>목표 페이스 계산기</span>
                </button>
              )}
          </div>

          {/* Goals Input Form */}
          <form onSubmit={handleSaveGoalsSubmit} className="mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label
                  htmlFor="goal-target-10k"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  10K 목표 (hh:mm:ss)
                </label>
                <input
                  id="goal-target-10k"
                  name="target10k"
                  type="text"
                  value={target10k}
                  onChange={(e) => setTarget10k(e.target.value)}
                  placeholder="00:39:59"
                  className="h-10 w-full px-3 py-2 glass-input rounded-xl text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <label
                  htmlFor="goal-target-half"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  하프 마라톤 목표
                </label>
                <input
                  id="goal-target-half"
                  name="targetHalf"
                  type="text"
                  value={targetHalf}
                  onChange={(e) => setTargetHalf(e.target.value)}
                  placeholder="01:29:29"
                  className="h-10 w-full px-3 py-2 glass-input rounded-xl text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <label
                  htmlFor="goal-target-full"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  풀코스 마라톤 목표
                </label>
                <input
                  id="goal-target-full"
                  name="targetFull"
                  type="text"
                  value={targetFull}
                  onChange={(e) => setTargetFull(e.target.value)}
                  placeholder="03:09:59"
                  className="h-10 w-full px-3 py-2 glass-input rounded-xl text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={isSavingGoals}
                  className="h-10 w-full px-4 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer border border-emerald-500 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingGoals ? '저장 중...' : '목표 기록 저장'}</span>
                </button>
              </div>
            </div>
          </form>

          {goalsSavedAlert && (
            <div className="mb-4 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 animate-pulse">
              ✓ 목표 기록이 성공적으로 저장되었습니다.
            </div>
          )}

          {/* 러닝 목표 달성도 프로그레스 바 영역 */}
          <GoalProgressBarSection
            goals={liveGoals}
            records={records}
            isNested={true}
          />

          {/* Distance Selector for AI Analysis */}
          <div className="flex items-center gap-2 mb-3 pt-4 border-t border-stone-200 dark:border-stone-800">
            <span className="text-xs text-stone-600 dark:text-stone-300 font-medium">검증 코스:</span>
            {(['10K', '하프', '풀코스'] as const).map((dist) => (
              <button
                key={dist}
                type="button"
                onClick={() => setEvalSelectedDistance(dist)}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  evalSelectedDistance === dist
                    ? 'bg-rose-900 text-white shadow-sm'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700'
                }`}
              >
                {dist}
              </button>
            ))}
          </div>

          {/* AI Feasibility Evaluation Card */}
          {goalEvaluation && (
            <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-stone-850 border border-emerald-200 dark:border-emerald-800/60 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2.5 border-b border-emerald-200/60 dark:border-emerald-800/40">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-stone-900 dark:text-white">
                    [{evalSelectedDistance}] 목표 VDOT: <span className="text-emerald-800 dark:text-emerald-300 font-athletic text-sm">{goalEvaluation.targetVDOT.toFixed(1)}</span>
                  </span>
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">
                    (현재 {currentVDOT.toFixed(1)} 대비 {goalEvaluation.diffVDOT > 0 ? `+${goalEvaluation.diffVDOT}` : goalEvaluation.diffVDOT})
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-600 dark:text-stone-300">타당성 점수:</span>
                  <strong className="text-sm font-athletic text-stone-900 dark:text-white">{goalEvaluation.feasibilityScore}%</strong>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                      goalEvaluation.feasibilityScore >= 70
                        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                        : goalEvaluation.feasibilityScore >= 45
                        ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                        : 'bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-300 border-rose-300 dark:border-rose-700'
                    }`}
                  >
                    {goalEvaluation.feasibilityLevel}
                  </span>
                </div>
              </div>

              <div className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed">
                <span className="text-emerald-900 dark:text-emerald-300 font-semibold mr-1">분석 의견:</span>
                {goalEvaluation.aiFeedback}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
                <div className="p-2.5 rounded-lg bg-white dark:bg-stone-850 border border-emerald-200 dark:border-emerald-800 shadow-2xs">
                  <span className="text-emerald-900 dark:text-emerald-300 font-semibold mr-1">추천 집중:</span>
                  <span className="text-stone-700 dark:text-stone-300">{goalEvaluation.recommendedTrainingFocus}</span>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-stone-850 border border-rose-200 dark:border-rose-850 flex flex-col sm:flex-row sm:items-center justify-between gap-1 shadow-2xs">
                  <div>
                    <span className="text-rose-900 dark:text-rose-300 font-semibold mr-1">필수 대회 페이스:</span>
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">({evalSelectedDistance} 목표 {targetTimeForEval} 기준)</span>
                  </div>
                  <span className="text-rose-900 dark:text-rose-300 font-athletic font-bold text-xs sm:text-sm">
                    {goalEvaluation.requiredRacePace} /km 유지 필요
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      </div>
    </section>
  );
};
