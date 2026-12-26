import React, { useMemo, useState } from 'react';
import { Pencil, Check, X } from 'lucide-react';
import { ComprehensiveTrainingPlan, TrainingSession } from '../types';
import {
  calculateRollingAcwr,
  formatLocalDateStr,
  getWeekMondayDate,
} from '../lib/trainingPlanGenerator';
import { computeHrDriftPoints, computeRecentEfAverage } from '../lib/hrDrift';
import { getWeekPlannedKm, resolveCurrentPlanWeek } from '../lib/weeklyTarget';
import { verifyRunnerSecurityKey } from '../lib/security';

interface DashboardKpiGridProps {
  sessions: TrainingSession[];
  comprehensivePlan: ComprehensiveTrainingPlan | null;
  onUpdateCurrentWeekTargetKm: (newTargetKm: number) => Promise<void>;
}

interface AcwrStatusMeta {
  label: string;
  textClass: string;
  barClass: string;
  rangeNote: string;
}

function getAcwrStatusMeta(acwr: number, chronicLoadKm: number): AcwrStatusMeta {
  if (chronicLoadKm <= 0) {
    return {
      label: '기준 수집중',
      textClass: 'text-stone-600 dark:text-stone-400',
      barClass: 'bg-stone-400 dark:bg-stone-600',
      rangeNote: '28일 누적 데이터 필요',
    };
  }
  if (acwr > 1.5) {
    return {
      label: '위험',
      textClass: 'text-rose-700 dark:text-rose-400',
      barClass: 'bg-rose-600 dark:bg-rose-500',
      rangeNote: '급격한 부하 증가 (>1.5)',
    };
  }
  if (acwr > 1.3) {
    return {
      label: '주의',
      textClass: 'text-amber-700 dark:text-amber-400',
      barClass: 'bg-amber-500 dark:bg-amber-400',
      rangeNote: '과부하 경계 (1.31~1.5)',
    };
  }
  if (acwr >= 0.8) {
    return {
      label: '안전',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      barClass: 'bg-emerald-600 dark:bg-emerald-500',
      rangeNote: '스위트스팟 (0.8~1.3)',
    };
  }
  return {
    label: '주의',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-500 dark:bg-amber-400',
    rangeNote: '저부하·회복 구간 (<0.8)',
  };
}

function getDriftSummaryStatus(pct: number): {
  label: '양호' | '보통' | '주의';
  textClass: string;
  note: string;
} {
  if (pct <= 5) {
    return {
      label: '양호',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      note: '유산소 효율 안정',
    };
  }
  if (pct <= 10) {
    return {
      label: '보통',
      textClass: 'text-amber-700 dark:text-amber-400',
      note: '후반 심박 상승 주의',
    };
  }
  return {
    label: '주의',
    textClass: 'text-rose-700 dark:text-rose-400',
    note: '피로·수분·페이스 점검',
  };
}

function formatDriftPct(pct: number): string {
  const fixed = pct.toFixed(1);
  return pct > 0 ? `+${fixed}%` : `${fixed}%`;
}

export const DashboardKpiGrid: React.FC<DashboardKpiGridProps> = ({
  sessions,
  comprehensivePlan,
  onUpdateCurrentWeekTargetKm,
}) => {
  const [isEditingTarget, setIsEditingTarget] = useState(false);
  const [draftTargetKm, setDraftTargetKm] = useState('');
  const [isSavingTarget, setIsSavingTarget] = useState(false);

  // 1. 주간 달성률 (플랜 탭 주간 계획을 단일 소스로 사용)
  const weeklyProgress = useMemo(() => {
    const now = new Date();
    const monday = getWeekMondayDate(now);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    const mondayKey = formatLocalDateStr(monday);
    const sundayKey = formatLocalDateStr(sunday);

    const resolvedWeek = resolveCurrentPlanWeek(comprehensivePlan);
    const planWeek = resolvedWeek?.week || null;

    // 주간 계획과 동일한 날짜 범위(월~일) 기준 누적 기록 집계
    const rangeStart = planWeek && mondayKey >= planWeek.startDateStr && mondayKey <= planWeek.endDateStr
      ? planWeek.startDateStr
      : mondayKey;
    const rangeEnd = planWeek && mondayKey >= planWeek.startDateStr && mondayKey <= planWeek.endDateStr
      ? planWeek.endDateStr
      : sundayKey;

    let loggedKm = 0;
    let thisWeekSessions = 0;
    for (const s of sessions || []) {
      if (!s.date) continue;
      const key = s.date.trim().substring(0, 10);
      if (key >= rangeStart && key <= rangeEnd) {
        loggedKm += Number(s.totalDistanceKm) || 0;
        thisWeekSessions += 1;
      }
    }

    const roundedTarget = getWeekPlannedKm(planWeek);
    const roundedLogged = Math.round(loggedKm * 10) / 10;
    const pct = roundedTarget > 0 ? Math.round((roundedLogged / roundedTarget) * 100) : 0;
    const remainingKm = Math.max(0, Math.round((roundedTarget - roundedLogged) * 10) / 10);

    const formatMD = (d: Date) =>
      `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

    return {
      loggedKm: roundedLogged,
      targetKm: roundedTarget,
      pct,
      barPct: Math.min(100, Math.max(0, pct)),
      remainingKm,
      thisWeekSessions,
      weekRangeLabel: `${formatMD(monday)} ~ ${formatMD(sunday)}`,
    };
  }, [sessions, comprehensivePlan]);

  const handleStartEditTarget = () => {
    setDraftTargetKm(String(weeklyProgress.targetKm));
    setIsEditingTarget(true);
  };

  const handleCancelEditTarget = () => {
    setIsEditingTarget(false);
    setDraftTargetKm('');
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(draftTargetKm);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
      return;
    }
    const ok = await verifyRunnerSecurityKey('이번 주 목표 거리 수정');
    if (!ok) return;

    setIsSavingTarget(true);
    try {
      await onUpdateCurrentWeekTargetKm(Math.round(parsed * 10) / 10);
      setIsEditingTarget(false);
    } finally {
      setIsSavingTarget(false);
    }
  };

  // 2. ACWR / 컨디션 (어제 기준 롤링 윈도우 단일 소스 재사용)
  const acwrMetrics = useMemo(() => {
    const rolling = calculateRollingAcwr(sessions || []);
    const status = getAcwrStatusMeta(rolling.acwr, rolling.chronicLoadKm);
    const gaugePct =
      rolling.chronicLoadKm > 0
        ? Math.min(100, Math.max(4, Math.round((rolling.acwr / 1.8) * 100)))
        : 0;
    return {
      rolling,
      status,
      gaugePct,
    };
  }, [sessions]);

  // 3. 월간 누적 거리 (이번 달 총 거리 + 세션 수 + 전월 동일 기간 대비 ±%)
  const monthlyMetrics = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const todayDay = now.getDate();

    const curStartKey = formatLocalDateStr(new Date(year, month, 1));
    const curEndKey = formatLocalDateStr(new Date(year, month + 1, 0));

    const prevMonthDate = new Date(year, month - 1, 1);
    const prevYear = prevMonthDate.getFullYear();
    const prevMonth = prevMonthDate.getMonth();
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    const prevSameDay = Math.min(todayDay, prevMonthLastDay);
    const prevStartKey = formatLocalDateStr(new Date(prevYear, prevMonth, 1));
    const prevEndKey = formatLocalDateStr(new Date(prevYear, prevMonth, prevSameDay));

    let curKm = 0;
    let curSessions = 0;
    let prevKm = 0;

    for (const s of sessions || []) {
      if (!s.date) continue;
      const key = s.date.trim().substring(0, 10);
      const dist = Number(s.totalDistanceKm) || 0;
      if (key >= curStartKey && key <= curEndKey) {
        curKm += dist;
        curSessions += 1;
      } else if (key >= prevStartKey && key <= prevEndKey) {
        prevKm += dist;
      }
    }

    const roundedCur = Math.round(curKm * 10) / 10;
    const roundedPrev = Math.round(prevKm * 10) / 10;
    const momPct =
      roundedPrev > 0 ? Math.round(((roundedCur - roundedPrev) / roundedPrev) * 100) : null;

    return {
      monthLabel: `${year}.${String(month + 1).padStart(2, '0')}월`,
      totalKm: roundedCur,
      sessionCount: curSessions,
      momPct,
    };
  }, [sessions]);

  // 4. 심박 드리프트 · EF (기존 hrDrift / EF 계산 재사용)
  const driftEfMetrics = useMemo(() => {
    const driftPoints = computeHrDriftPoints(sessions || [], 16);
    const efResult = computeRecentEfAverage(sessions || [], 16);

    const avgDriftPct =
      driftPoints.length > 0
        ? Math.round(
            (driftPoints.reduce((sum, p) => sum + p.decouplingPct, 0) / driftPoints.length) * 10
          ) / 10
        : null;

    const status = avgDriftPct !== null ? getDriftSummaryStatus(avgDriftPct) : null;

    return {
      avgDriftPct,
      driftCount: driftPoints.length,
      avgEf: efResult ? efResult.avgEf : null,
      efCount: efResult ? efResult.count : 0,
      status,
      hasData: avgDriftPct !== null || efResult !== null,
    };
  }, [sessions]);

  return (
    <div
      aria-label="핵심 러닝 지표 요약"
      className="grid grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3 mb-5"
    >
      {/* 1. 주간 달성률 */}
      <article className="glass-panel rounded-2xl p-3 sm:p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
          <h3 className="text-[10.5px] sm:text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            주간 달성률
          </h3>
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
            <span className="text-[9px] sm:text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap truncate">
              {weeklyProgress.weekRangeLabel}
            </span>
            {!isEditingTarget && (
              <button
                type="button"
                onClick={handleStartEditTarget}
                aria-label="이번 주 목표 거리 수정"
                title="이번 주 목표 거리 수정"
                className="p-0.5 rounded text-stone-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="my-1.5">
          {isEditingTarget ? (
            <form onSubmit={handleSaveTarget} className="flex items-center gap-1 py-0.5">
              <input
                type="number"
                step="0.5"
                min="0"
                max="500"
                value={draftTargetKm}
                onChange={(e) => setDraftTargetKm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') handleCancelEditTarget();
                }}
                autoFocus
                aria-label="이번 주 목표 거리 (km)"
                className="w-full min-w-0 h-7 px-2 rounded-lg border border-emerald-500 bg-white dark:bg-stone-800 text-xs font-mono font-bold text-stone-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 shrink-0">
                km
              </span>
              <button
                type="submit"
                disabled={isSavingTarget}
                aria-label="목표 거리 저장"
                title="저장"
                className="h-7 w-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCancelEditTarget}
                disabled={isSavingTarget}
                aria-label="취소"
                title="취소"
                className="h-7 w-7 rounded-lg bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-baseline justify-between gap-1">
              <div className="flex items-baseline gap-0.5">
                <span className="text-xl sm:text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-emerald-800 dark:text-emerald-300">
                  {weeklyProgress.pct}
                </span>
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  %
                </span>
              </div>
              <span className="text-[10px] sm:text-[11px] font-mono font-semibold tabular-nums text-stone-700 dark:text-stone-200 whitespace-nowrap">
                {weeklyProgress.loggedKm.toFixed(1)}/{weeklyProgress.targetKm.toFixed(1)}km
              </span>
            </div>
          )}

          <div
            className="mt-2 w-full h-1.5 rounded-full bg-stone-200/90 dark:bg-stone-800 overflow-hidden"
            role="progressbar"
            aria-valuenow={weeklyProgress.barPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="이번 주 목표 거리 달성률"
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                weeklyProgress.pct >= 100
                  ? 'bg-gradient-to-r from-emerald-600 to-rose-600'
                  : 'bg-gradient-to-r from-emerald-600 to-emerald-400'
              }`}
              style={{ width: `${weeklyProgress.barPct}%` }}
            />
          </div>
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-stone-600 dark:text-stone-400">
          <span className="tabular-nums whitespace-nowrap">{weeklyProgress.thisWeekSessions}회 완료</span>
          <span className="tabular-nums font-medium text-stone-800 dark:text-stone-200 truncate">
            {weeklyProgress.remainingKm > 0
              ? `잔여 ${weeklyProgress.remainingKm.toFixed(1)}km`
              : '목표 달성'}
          </span>
        </div>
      </article>

      {/* 2. ACWR · 컨디션 */}
      <article className="glass-panel rounded-2xl p-3 sm:p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1">
          <h3 className="text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            ACWR · 컨디션
          </h3>
          <span className="text-[9.5px] sm:text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {acwrMetrics.rolling.baseDateLabel} 기준
          </span>
        </div>

        <div className="my-1.5">
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-xl sm:text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
              {acwrMetrics.rolling.chronicLoadKm > 0
                ? acwrMetrics.rolling.acwr.toFixed(2)
                : 'N/A'}
            </span>
            <span className={`text-xs font-extrabold tracking-tight whitespace-nowrap ${acwrMetrics.status.textClass}`}>
              {acwrMetrics.status.label}
            </span>
          </div>

          <div className="mt-2 w-full h-1.5 rounded-full bg-stone-200/90 dark:bg-stone-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${acwrMetrics.status.barClass}`}
              style={{ width: `${acwrMetrics.gaugePct}%` }}
            />
          </div>
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-stone-600 dark:text-stone-400">
          <span className="whitespace-normal leading-tight">{acwrMetrics.status.rangeNote}</span>
          <span className="font-mono text-[9.5px] sm:text-[10px] tabular-nums whitespace-nowrap text-stone-700 dark:text-stone-300">
            {acwrMetrics.rolling.acuteLoadKm}/{acwrMetrics.rolling.chronicLoadKm}
          </span>
        </div>
      </article>

      {/* 3. 월간 누적 거리 */}
      <article className="glass-panel rounded-2xl p-3 sm:p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1">
          <h3 className="text-[10.5px] sm:text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            월간 누적 거리
          </h3>
          <span className="text-[9px] sm:text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {monthlyMetrics.monthLabel}
          </span>
        </div>

        <div className="my-2 flex items-baseline gap-1">
          <span className="text-xl sm:text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
            {monthlyMetrics.totalKm.toFixed(1)}
          </span>
          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
            km
          </span>
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-stone-600 dark:text-stone-400">
          <span className="font-medium text-stone-800 dark:text-stone-200 tabular-nums whitespace-nowrap">
            {monthlyMetrics.sessionCount}회 세션
          </span>
          <span
            className={`tabular-nums truncate font-semibold ${
              monthlyMetrics.momPct === null
                ? 'text-stone-500 dark:text-stone-400 font-normal'
                : monthlyMetrics.momPct >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {monthlyMetrics.momPct !== null
              ? `전월 대비 ${monthlyMetrics.momPct > 0 ? `+${monthlyMetrics.momPct}` : monthlyMetrics.momPct}%`
              : monthlyMetrics.sessionCount > 0
              ? '전월 기준 없음'
              : '기록 없음'}
          </span>
        </div>
      </article>

      {/* 4. 심박 드리프트 · EF */}
      <article className="glass-panel rounded-2xl p-3 sm:p-3.5 lg:p-3 border border-rose-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1">
          <h3 className="text-[10.5px] sm:text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap truncate">
            심박 드리프트 · EF
          </h3>
          <span className="text-[9px] sm:text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0">
            {driftEfMetrics.driftCount > 0
              ? `최근 ${driftEfMetrics.driftCount}회`
              : driftEfMetrics.efCount > 0
              ? `최근 ${driftEfMetrics.efCount}회`
              : 'TCX 기준'}
          </span>
        </div>

        <div className="my-2">
          {driftEfMetrics.hasData ? (
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-xl sm:text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white whitespace-nowrap">
                {driftEfMetrics.avgDriftPct !== null
                  ? formatDriftPct(driftEfMetrics.avgDriftPct)
                  : `EF ${driftEfMetrics.avgEf!.toFixed(2)}`}
              </span>
              {driftEfMetrics.status && (
                <span className={`text-xs font-extrabold tracking-tight whitespace-nowrap ${driftEfMetrics.status.textClass}`}>
                  {driftEfMetrics.status.label}
                </span>
              )}
            </div>
          ) : (
            <span className="text-base font-bold text-stone-400 dark:text-stone-500 leading-none">
              측정 없음
            </span>
          )}
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-stone-600 dark:text-stone-400">
          <span className="font-mono font-semibold text-stone-800 dark:text-stone-200 tabular-nums whitespace-nowrap">
            {driftEfMetrics.avgEf !== null ? `EF ${driftEfMetrics.avgEf.toFixed(2)}` : 'EF --'}
          </span>
          <span className="truncate">
            {driftEfMetrics.status
              ? driftEfMetrics.status.note
              : driftEfMetrics.hasData
              ? '드리프트 미측정'
              : 'TCX 세션 필요'}
          </span>
        </div>
      </article>
    </div>
  );
};
