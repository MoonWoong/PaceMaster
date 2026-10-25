import React, { useState, useMemo, useEffect } from 'react';
import {
  Sparkles,
  ChevronDown,
  ChevronUp,
  Apple,
  Zap,
  Clock,
  Droplets,
  Flame,
  CheckCircle2,
  Copy,
  Check,
  RefreshCw,
  Target,
  Activity,
  Heart,
  ShieldAlert,
} from 'lucide-react';
import { RegisteredRace, RunningGoals, RunningRecords, RaceStrategyTipsData } from '../types';
import { generateRaceStrategyTips } from '../lib/raceStrategyTipsGenerator';
import { calculateDDay, getTodayDateStr } from '../lib/marathonData';
import { parseTimeToSeconds, formatPace } from '../lib/vdot';

interface RaceStrategyTipsSectionProps {
  races: RegisteredRace[];
  targetRace: RegisteredRace | null;
  goals: RunningGoals;
  records: RunningRecords;
  onNavigateToRaces?: () => void;
}

export const RaceStrategyTipsSection: React.FC<RaceStrategyTipsSectionProps> = ({
  races,
  targetRace,
  goals,
  records,
}) => {
  // 1. 기본으로 숨김처리되어있음 (Default collapsed)
  const [isOpen, setIsOpen] = useState(false);

  // Active view tab: 'nutrition' | 'pacing' | 'checklist'
  const [activeSubTab, setActiveSubTab] = useState<'nutrition' | 'pacing' | 'checklist'>('nutrition');

  // Multi-race list (upcoming non-completed races)
  const todayStr = getTodayDateStr();
  const upcomingRaces = useMemo(() => {
    return (races || [])
      .filter((r) => {
        if (!r.date || r.status === 'completed' || r.actualRecord) return false;
        const dDay = calculateDDay(r.date, todayStr);
        return !dDay.isPassed && dDay.daysDiff >= 0;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [races, todayStr]);

  // Current target race: strictly the nearest upcoming race or currently viewed target race
  const currentRace = useMemo(() => {
    return targetRace || upcomingRaces[0] || null;
  }, [targetRace, upcomingRaces]);

  const selectedDistanceKm = useMemo(() => {
    if (!currentRace) return 42.195;
    if (currentRace.customDistanceKm && currentRace.customDistanceKm > 0) {
      return currentRace.customDistanceKm;
    }
    const c = currentRace.course || '';
    if (c.includes('풀') || c.includes('42')) return 42.195;
    if (c.includes('하프') || c.includes('21')) return 21.0975;
    if (c.includes('10')) return 10.0;
    if (c.includes('5')) return 5.0;
    const match = c.match(/(\d+(?:\.\d+)?)\s*(?:km|k|킬로|m)?/i);
    if (match && parseFloat(match[1])) {
      return parseFloat(match[1]);
    }
    return 42.195;
  }, [currentRace]);

  const selectedTargetTime = useMemo(() => {
    if (currentRace?.targetTime) return currentRace.targetTime;
    if (selectedDistanceKm >= 40) return goals?.targetFull || '';
    if (selectedDistanceKm >= 20) return goals?.targetHalf || '';
    if (selectedDistanceKm >= 9) return goals?.target10k || '';
    return '';
  }, [currentRace, selectedDistanceKm, goals]);

  const selectedTargetPace = useMemo(() => {
    if (selectedTargetTime && selectedDistanceKm > 0) {
      const sec = parseTimeToSeconds(selectedTargetTime);
      if (sec > 0) {
        return formatPace(sec / selectedDistanceKm);
      }
    }
    return '';
  }, [selectedTargetTime, selectedDistanceKm]);

  const selectedDDay = useMemo(() => {
    if (currentRace?.date) {
      const d = calculateDDay(currentRace.date, todayStr);
      return d.daysDiff >= 0 ? d.daysDiff : 0;
    }
    return 30;
  }, [currentRace, todayStr]);

  // Initial deterministic sports science strategy data
  const initialTipsData = useMemo(() => {
    return generateRaceStrategyTips({
      raceName: currentRace?.name || '목표 마라톤 대회',
      course: currentRace?.course || (selectedDistanceKm >= 40 ? '풀코스' : selectedDistanceKm >= 20 ? '하프' : `${selectedDistanceKm}km`),
      distanceKm: selectedDistanceKm,
      targetTime: selectedTargetTime,
      targetPace: selectedTargetPace,
      dDay: selectedDDay,
    });
  }, [currentRace, selectedDistanceKm, selectedTargetTime, selectedTargetPace, selectedDDay]);

  const [tipsData, setTipsData] = useState<RaceStrategyTipsData>(initialTipsData);
  const [isLoadingAi, setIsLoadingAi] = useState(false);
  const [copied, setCopied] = useState(false);

  // Sync state whenever selection changes
  useEffect(() => {
    setTipsData(initialTipsData);
  }, [initialTipsData]);

  // AI Refresh handler (queries /api/race-strategy-tips)
  const handleRefreshAiStrategy = async () => {
    try {
      setIsLoadingAi(true);
      const res = await fetch('/api/race-strategy-tips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raceName: tipsData.raceName,
          course: tipsData.course,
          distanceKm: selectedDistanceKm,
          targetTime: selectedTargetTime,
          targetPace: selectedTargetPace,
          dDay: selectedDDay,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.nutrition && data.pacing) {
          setTipsData(data);
        }
      }
    } catch (err) {
      console.warn('AI strategy refresh warning:', err);
    } finally {
      setIsLoadingAi(false);
    }
  };

  // Clipboard copy summary handler
  const handleCopySummary = async () => {
    try {
      const text = `[PaceMaster AI 레이스 전략 팁 - ${tipsData.raceName}]
코스 거리: ${tipsData.course} (${tipsData.distanceKm}km)
목표 완주 시간: ${tipsData.targetTime || '자율'} (목표 페이스: ${tipsData.targetPace || '-'}/km)
D-Day: D-${tipsData.dDay}일
전략 철학: ${tipsData.pacing.strategyType} - ${tipsData.pacing.overallPhilosophy}

[1. 영양 & 에너지젤 스케줄]
- 카보로딩: ${tipsData.nutrition.carboLoading.focus}
- 대회 아침: ${tipsData.nutrition.raceMorning.focus}
- 에너지젤 계획:
${tipsData.nutrition.duringRace.energyGelSchedule.map((g) => `  * ${g.km === 0 ? '출발 전' : `${g.km}km`}: ${g.item} (${g.action})`).join('\n')}
- 수분 섭취: ${tipsData.nutrition.duringRace.hydrationStrategy}

[2. 구간별 페이스 전술]
${tipsData.pacing.phases.map((p) => `* ${p.phaseName} (${p.distanceRange}): 목표 페이스 ${p.targetPace} [${p.heartRateZone}]\n  - 주행 팁: ${p.tacticalTip}\n  - 멘탈 큐: ${p.mentalCue}`).join('\n\n')}

[3. 당일 필수 체크리스트]
${tipsData.keyChecklist.map((c) => `- [ ] ${c}`).join('\n')}`;

      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback
    }
  };

  const getPhaseColor = (index: number) => {
    if (index === 0) return 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200';
    if (index === 1) return 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-950 dark:text-sky-200';
    if (index === 2) return 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200';
    return 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
  };

  return (
    <div className="mt-4 pt-3 border-t border-stone-200/90 dark:border-stone-800">
      {/* 1. Collapsible Header Toggle Banner (기본으로 숨김처리되어 클릭 시 확장) */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full flex items-center justify-between p-3 sm:p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 via-teal-50/50 to-amber-50 dark:from-stone-850 dark:via-stone-800 dark:to-stone-850 border border-emerald-300 dark:border-stone-700 hover:border-emerald-500 transition-all text-left cursor-pointer group shadow-2xs"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-emerald-700 text-white shadow-xs shrink-0 group-hover:scale-105 transition-transform">
            <Zap className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                <span>💡 레이스 전략 팁 (Race Strategy Tips)</span>
              </span>
              <span className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                AI 영양 섭취 & 페이스 조절 가이드
              </span>
              {tipsData.source === 'gemini-ai' && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950/70 text-purple-900 dark:text-purple-300 font-bold border border-purple-300 dark:border-purple-800 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>Gemini AI 최적화</span>
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-stone-600 dark:text-stone-300 truncate mt-0.5">
              현재 목표 대회: <strong className="text-emerald-800 dark:text-emerald-400 font-semibold">{tipsData.raceName}</strong> ({tipsData.course}, {tipsData.distanceKm}km)
              {tipsData.targetPace && (
                <> · 목표 페이스 <strong className="font-mono text-rose-800 dark:text-rose-400">{tipsData.targetPace}/km</strong></>
              )}
              {' '}· D-{tipsData.dDay}일 맞춤 영양 & 페이스 전략
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-2">
          <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400 hidden sm:inline">
            {isOpen ? '전략 접기' : '전략 펼쳐보기'}
          </span>
          <div className="p-1 rounded-lg bg-white/80 dark:bg-stone-700 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-600">
            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </button>

      {/* 2. Expanded Content Panel */}
      {isOpen && (
        <div className="mt-3.5 space-y-4 animate-fadeIn">
          {/* Current Target Race Action Header Bar (거리별/대회별 선택 바 제거, 현재 목표 대회 단일 집중) */}
          <div className="p-3 sm:p-3.5 rounded-xl bg-stone-50 dark:bg-stone-850/80 border border-stone-200 dark:border-stone-750 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="font-bold text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>현재 기준 대회:</span>
              </span>
              <span className="font-bold text-stone-900 dark:text-white bg-white dark:bg-stone-800 px-2 py-0.5 rounded-md border border-stone-200 dark:border-stone-700 shadow-2xs">
                {tipsData.raceName}
              </span>
              <span className="font-semibold text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 font-mono text-[11px]">
                {tipsData.course} ({tipsData.distanceKm}km)
              </span>
              <span className="font-mono font-bold text-rose-800 dark:text-rose-400 text-xs">
                D-{tipsData.dDay}일
              </span>
            </div>

            {/* AI Refresh & Clipboard Copy Buttons */}
            <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={handleRefreshAiStrategy}
                disabled={isLoadingAi}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/70 dark:hover:bg-emerald-900 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 flex items-center gap-1 transition-all cursor-pointer disabled:opacity-60"
                title="Gemini AI 엔진으로 실시간 정밀 맞춤 전략 새로고침"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingAi ? 'animate-spin text-emerald-600' : ''}`} />
                <span>{isLoadingAi ? 'AI 생성 중...' : 'AI 맞춤 전략 갱신'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-300 dark:border-stone-700 flex items-center gap-1 transition-all cursor-pointer"
                title="레이스 전략 전체를 클립보드에 복사 (카카오톡, 메모장에 보관)"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? '복사 완료!' : '전략 복사'}</span>
              </button>
            </div>
          </div>

          {/* Strategy Summary Hero Card */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-gradient-to-r from-emerald-950 via-teal-950 to-stone-900 text-white border border-emerald-700/50 shadow-sm space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-800/60 pb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-black text-amber-300 tracking-wide font-athletic">
                  {tipsData.raceName}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 font-bold">
                  {tipsData.course} ({tipsData.distanceKm}km)
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/40 font-bold">
                  {tipsData.pacing.strategyType}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs font-mono shrink-0">
                {tipsData.targetTime && (
                  <div>
                    <span className="text-[10px] text-stone-400 block">목표 완주 시간</span>
                    <strong className="text-amber-300 font-bold">{tipsData.targetTime}</strong>
                  </div>
                )}
                {tipsData.targetPace && (
                  <div>
                    <span className="text-[10px] text-stone-400 block">목표 페이스</span>
                    <strong className="text-emerald-300 font-bold">{tipsData.targetPace}/km</strong>
                  </div>
                )}
                <div>
                  <span className="text-[10px] text-stone-400 block">추천 케이던스</span>
                  <strong className="text-white font-bold">{tipsData.pacing.recommendedCadence}</strong>
                </div>
              </div>
            </div>

            <p className="text-xs text-stone-200 leading-relaxed keep-all">
              {tipsData.summary}
            </p>
          </div>

          {/* Sub Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-stone-200 dark:border-stone-800 pb-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('nutrition')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer border ${
                activeSubTab === 'nutrition'
                  ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              <Apple className="w-3.5 h-3.5" />
              <span>영양 & 에너지젤 스케줄</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('pacing')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer border ${
                activeSubTab === 'pacing'
                  ? 'bg-rose-900 text-white border-rose-950 shadow-xs'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>구간별 페이스 조절 전술</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('checklist')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer border ${
                activeSubTab === 'checklist'
                  ? 'bg-purple-900 text-white border-purple-950 shadow-xs'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>레이스 당일 체크리스트</span>
            </button>
          </div>

          {/* TAB 1: 영양 섭취 전략 (Nutrition & Hydration) */}
          {activeSubTab === 'nutrition' && (
            <div className="space-y-3.5 animate-fadeIn">
              {/* 4-Step Nutrition Timeline Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {/* 1. 카보로딩 */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-stone-850 border border-amber-300/80 dark:border-amber-700/70 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>① 카보로딩 & 글리코겐 충전</span>
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-300 font-bold border border-amber-300 dark:border-amber-700">
                      {tipsData.nutrition.carboLoading.timing}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-stone-800 dark:text-stone-200 bg-amber-50/70 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200 dark:border-amber-800">
                    🎯 핵심 목표: {tipsData.nutrition.carboLoading.focus}
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-stone-700 dark:text-stone-300 list-disc list-inside">
                    {tipsData.nutrition.carboLoading.tips.map((t, idx) => (
                      <li key={idx} className="leading-snug">{t}</li>
                    ))}
                  </ul>
                </div>

                {/* 2. 당일 아침 */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-stone-850 border border-emerald-300/80 dark:border-emerald-700/70 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                      <Apple className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>② 대회 당일 아침 식단 세팅</span>
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-300 font-bold border border-emerald-300 dark:border-emerald-700">
                      {tipsData.nutrition.raceMorning.timing}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-stone-800 dark:text-stone-200 bg-emerald-50/70 dark:bg-emerald-950/40 p-2 rounded-lg border border-emerald-200 dark:border-emerald-800">
                    🎯 위장 안정: {tipsData.nutrition.raceMorning.focus}
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-stone-700 dark:text-stone-300 list-disc list-inside">
                    {tipsData.nutrition.raceMorning.tips.map((t, idx) => (
                      <li key={idx} className="leading-snug">{t}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 3. 레이스 중 에너지젤 & 수분 타임라인 */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-stone-850 border border-sky-300 dark:border-sky-700/70 space-y-3 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-stone-200 dark:border-stone-750 pb-2">
                  <div className="flex items-center gap-2">
                    <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                      ③ 레이스 중 에너지젤 & 급수 스케줄 타임라인 ({tipsData.distanceKm}km 코스)
                    </h4>
                  </div>
                  <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                    총 {tipsData.nutrition.duringRace.energyGelSchedule.length}회 섭취 마일스톤
                  </span>
                </div>

                {/* Hydration Banner */}
                <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-950 dark:text-sky-200 flex items-start gap-2">
                  <Droplets className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>수분 및 전해질 급수 원칙:</strong> {tipsData.nutrition.duringRace.hydrationStrategy}
                  </div>
                </div>

                {/* Gel Timeline Table / Cards */}
                <div className="space-y-2">
                  {tipsData.nutrition.duringRace.energyGelSchedule.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-lg bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex flex-col items-center justify-center w-12 h-10 rounded-md bg-sky-100 dark:bg-sky-950 text-sky-900 dark:text-sky-300 font-athletic font-black border border-sky-300 dark:border-sky-800 shrink-0">
                          <span className="text-xs">{item.km === 0 ? 'START' : `${item.km}k`}</span>
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-stone-900 dark:text-white">
                              {item.item}
                            </span>
                            {item.timeApprox && (
                              <span className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
                                ({item.timeApprox})
                              </span>
                            )}
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-900 dark:text-sky-200 font-semibold">
                              {item.action}
                            </span>
                          </div>
                          <p className="text-[11px] text-stone-600 dark:text-stone-300 mt-0.5">
                            {item.note}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-1 text-[11px] text-stone-600 dark:text-stone-400 space-y-1">
                  {tipsData.nutrition.duringRace.tips.map((t, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <span className="text-sky-600 font-bold">✓</span>
                      <span>{t}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 구간별 페이스 조절 전술 (Pacing & Split Strategy) */}
          {activeSubTab === 'pacing' && (
            <div className="space-y-3.5 animate-fadeIn">
              {/* Overall Philosophy Banner */}
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-950 dark:text-rose-200 space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <Target className="w-4 h-4 text-rose-700" />
                  <span>페이스 배분 전략 철학: {tipsData.pacing.strategyType}</span>
                </div>
                <p className="text-[11px] text-stone-700 dark:text-stone-300 leading-relaxed">
                  {tipsData.pacing.overallPhilosophy}
                </p>
              </div>

              {/* 4 Phases Progression Grid */}
              <div className="space-y-3">
                {tipsData.pacing.phases.map((phase, idx) => (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-xl border transition-all space-y-2 shadow-2xs ${getPhaseColor(idx)}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-black/10 dark:border-white/10 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center font-athletic font-black text-xs">
                          {idx + 1}
                        </span>
                        <div>
                          <h5 className="font-bold text-xs sm:text-sm">
                            {phase.phaseName}
                          </h5>
                          <span className="text-[10px] opacity-80 font-mono">
                            거리: {phase.distanceRange} ({phase.percentageRange})
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <div className="text-right">
                          <span className="text-[10px] opacity-80 block">목표 권장 페이스</span>
                          <span className="font-athletic font-extrabold text-sm text-rose-900 dark:text-rose-300">
                            {phase.targetPace}
                          </span>
                        </div>
                        <div className="h-6 w-px bg-black/15 dark:bg-white/15" />
                        <div className="text-left">
                          <span className="text-[10px] opacity-80 block">심박 관리 존</span>
                          <span className="text-xs font-bold font-mono">
                            {phase.heartRateZone}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] pt-0.5">
                      <div className="bg-white/80 dark:bg-stone-900/60 p-2 rounded-lg border border-black/5 dark:border-white/10 space-y-0.5">
                        <span className="font-bold text-stone-900 dark:text-white flex items-center gap-1">
                          <Activity className="w-3 h-3 text-emerald-600" />
                          <span>실전 주행 요령</span>
                        </span>
                        <p className="text-stone-700 dark:text-stone-300 leading-snug">
                          {phase.tacticalTip}
                        </p>
                      </div>

                      <div className="bg-white/80 dark:bg-stone-900/60 p-2 rounded-lg border border-black/5 dark:border-white/10 space-y-0.5">
                        <span className="font-bold text-stone-900 dark:text-white flex items-center gap-1">
                          <Heart className="w-3 h-3 text-rose-600" />
                          <span>마인드셋 & 멘탈 큐</span>
                        </span>
                        <p className="text-stone-700 dark:text-stone-300 leading-snug italic">
                          "{phase.mentalCue}"
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Key Race Tactics */}
              {tipsData.pacing.keyTactics.length > 0 && (
                <div className="p-3.5 rounded-xl bg-white dark:bg-stone-850 border border-stone-200 dark:border-stone-750 text-xs space-y-1.5 shadow-2xs">
                  <span className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>마스터즈 레이스 핵심 승부 전략 요령</span>
                  </span>
                  <ul className="space-y-1.5 text-[11px] text-stone-700 dark:text-stone-300 list-disc list-inside">
                    {tipsData.pacing.keyTactics.map((tac, idx) => (
                      <li key={idx} className="leading-relaxed">{tac}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: 당일 필수 체크리스트 (Gear & Preparation) */}
          {activeSubTab === 'checklist' && (
            <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-stone-850 border border-purple-300 dark:border-purple-800 text-xs space-y-3 shadow-2xs animate-fadeIn">
              <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-750 pb-2">
                <span className="font-bold text-stone-900 dark:text-white flex items-center gap-1.5 text-sm">
                  <CheckCircle2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <span>대회 당일 아침 출발 전 필수 체크리스트</span>
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  총 {tipsData.keyChecklist.length}가지 점검 사항
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tipsData.keyChecklist.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 p-2.5 rounded-lg bg-purple-50/60 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-850 text-[11px] text-stone-800 dark:text-stone-200"
                  >
                    <CheckCircle2 className="w-4 h-4 text-purple-700 dark:text-purple-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-950 dark:text-amber-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>주의:</strong> 대회 당일 새로운 러닝화, 처음 먹어보는 브랜드의 에너지젤 또는 스포츠음료는 절대 착용/섭취하지 마세요. 모든 것은 평소 LSD 훈련에서 충분히 검증된 것만 사용합니다.
                </div>
              </div>
            </div>
          )}

          {/* Bottom Collapse Button */}
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-xs text-stone-500 dark:text-stone-400 hover:text-emerald-700 dark:hover:text-emerald-400 flex items-center gap-1 cursor-pointer transition-colors font-medium"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>레이스 전략 팁 접기</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
