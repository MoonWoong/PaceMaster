import React, { useMemo } from 'react';
import {
  RunningGoals,
  RunningRecords,
  TrainingSession,
  WeeklyPlanDay,
  WeeklyPlanSettings,
  RegisteredRace,
} from '../types';
import {
  calculateRollingAcwr,
  formatLocalDateStr,
  generateWeeklyTrainingPlan,
  getWeekMondayDate,
  DayOfWeek,
} from '../lib/trainingPlanGenerator';
import { estimateBestVDOT, parseTimeToSeconds } from '../lib/vdot';

interface DashboardKpiGridProps {
  sessions: TrainingSession[];
  records: RunningRecords;
  goals: RunningGoals;
  races: RegisteredRace[];
  weeklyPlan: WeeklyPlanDay[];
  weeklyPlanSettings?: WeeklyPlanSettings;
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

function formatCompactRecord(timeStr?: string): string {
  if (!timeStr) return '';
  const clean = timeStr.trim();
  if (!clean) return '';
  if (clean.startsWith('00:')) return clean.slice(3);
  return clean;
}

export const DashboardKpiGrid: React.FC<DashboardKpiGridProps> = ({
  sessions,
  records,
  goals,
  races,
  weeklyPlan,
  weeklyPlanSettings,
}) => {
  // 1. 최근 7일 거리 (WeeklyDistanceBarChart의 rolling7 기준과 일치)
  const rolling7Metrics = useMemo(() => {
    const now = new Date();
    let refDate = now;
    if (sessions && sessions.length > 0) {
      const timestamps = sessions
        .map((s) => new Date(s.date).getTime())
        .filter((t) => !isNaN(t));
      if (timestamps.length > 0) {
        const maxTime = Math.max(...timestamps);
        if (maxTime > now.getTime()) {
          refDate = new Date(maxTime);
        }
      }
    }

    const endLocal = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const startLocal = new Date(endLocal.getFullYear(), endLocal.getMonth(), endLocal.getDate() - 6);
    const startKey = formatLocalDateStr(startLocal);
    const endKey = formatLocalDateStr(endLocal);

    let totalKm = 0;
    let sessionCount = 0;
    const activeDaySet = new Set<string>();

    for (const s of sessions || []) {
      if (!s.date) continue;
      const key = s.date.trim().substring(0, 10);
      if (key >= startKey && key <= endKey) {
        totalKm += Number(s.totalDistanceKm) || 0;
        sessionCount += 1;
        if ((Number(s.totalDistanceKm) || 0) > 0) {
          activeDaySet.add(key);
        }
      }
    }

    const formatMD = (d: Date) =>
      `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

    return {
      totalKm: Math.round(totalKm * 10) / 10,
      sessionCount,
      activeDays: activeDaySet.size,
      avgPerRunKm: sessionCount > 0 ? Math.round((totalKm / sessionCount) * 10) / 10 : 0,
      rangeLabel: `${formatMD(startLocal)} ~ ${formatMD(endLocal)}`,
    };
  }, [sessions]);

  // 2. VDOT & 주요 PB 요약
  const pbMetrics = useMemo(() => {
    const best = estimateBestVDOT(records || {});

    const entries: { key: string; label: string; raw: string; display: string; seconds: number }[] = [
      { key: '5K', label: '5K', raw: records?.pb5k || '', display: formatCompactRecord(records?.pb5k), seconds: parseTimeToSeconds(records?.pb5k || '') },
      { key: '10K', label: '10K', raw: records?.pb10k || '', display: formatCompactRecord(records?.pb10k), seconds: parseTimeToSeconds(records?.pb10k || '') },
      { key: '하프', label: '하프', raw: records?.pbHalf || '', display: formatCompactRecord(records?.pbHalf), seconds: parseTimeToSeconds(records?.pbHalf || '') },
      { key: '풀코스', label: '풀', raw: records?.pbFull || '', display: formatCompactRecord(records?.pbFull), seconds: parseTimeToSeconds(records?.pbFull || '') },
    ].filter((item) => item.seconds > 0 && item.display);

    const primaryEntry =
      entries.find((e) => e.key === best.bestDistance) ||
      entries.find((e) => e.key === '풀코스') ||
      entries.find((e) => e.key === '하프') ||
      entries.find((e) => e.key === '10K') ||
      entries[0] ||
      null;

    const secondaryEntries = entries.filter((e) => e.key !== primaryEntry?.key);

    return {
      vdot: best.vdot,
      bestDistance: best.bestDistance,
      primaryEntry,
      secondaryEntries,
    };
  }, [records]);

  // 3. ACWR / 컨디션 (어제 기준 롤링 윈도우 단일 소스 재사용)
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

  // 4. 주간 달성률 (이번 주 월~일 누적 km / 주간 계획 목표 km)
  const weeklyProgress = useMemo(() => {
    const now = new Date();
    const monday = getWeekMondayDate(now);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    const mondayKey = formatLocalDateStr(monday);
    const sundayKey = formatLocalDateStr(sunday);

    let loggedKm = 0;
    let thisWeekSessions = 0;
    for (const s of sessions || []) {
      if (!s.date) continue;
      const key = s.date.trim().substring(0, 10);
      if (key >= mondayKey && key <= sundayKey) {
        loggedKm += Number(s.totalDistanceKm) || 0;
        thisWeekSessions += 1;
      }
    }

    // 주간 목표 거리: 저장된 주간 계획표 합계 우선, 없으면 단일 생성기 결과 합계 사용 (읽기 전용)
    let targetKm = 0;
    if (weeklyPlan && weeklyPlan.length > 0) {
      targetKm = weeklyPlan.reduce((sum, day) => sum + (Number(day.distanceKm) || 0), 0);
    }

    if (targetKm <= 0) {
      const effectiveCourse = weeklyPlanSettings?.targetRaceCourse || '풀코스';
      const generated = generateWeeklyTrainingPlan(pbMetrics.vdot || 45, effectiveCourse, {
        trainingDays:
          weeklyPlanSettings?.trainingDays && weeklyPlanSettings.trainingDays.length > 0
            ? (weeklyPlanSettings.trainingDays as DayOfWeek[])
            : ['화요일', '목요일', '토요일', '일요일'],
        speedDay: (weeklyPlanSettings?.speedDay as DayOfWeek | '없음') || '화요일',
        speedWorkoutType: weeklyPlanSettings?.speedWorkoutType || '인터벌',
        longRunDay: (weeklyPlanSettings?.longRunDay as DayOfWeek | '없음') || '일요일',
        trainingSessions: sessions,
        races,
        goals,
      });
      targetKm = generated.reduce((sum, day) => sum + (Number(day.distanceKm) || 0), 0);
    }

    const roundedLogged = Math.round(loggedKm * 10) / 10;
    const roundedTarget = Math.round(targetKm * 10) / 10;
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
  }, [sessions, weeklyPlan, weeklyPlanSettings, pbMetrics.vdot, races, goals]);

  return (
    <div
      aria-label="핵심 러닝 지표 요약"
      className="hidden lg:grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5"
    >
      {/* 1. 최근 7일 거리 */}
      <article className="glass-panel rounded-2xl p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1.5">
          <h3 className="text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            최근 7일 거리
          </h3>
          <span className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {rolling7Metrics.rangeLabel}
          </span>
        </div>

        <div className="my-2 flex items-baseline gap-1">
          <span className="text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
            {rolling7Metrics.totalKm.toFixed(1)}
          </span>
          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
            km
          </span>
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1.5 text-[11px] text-stone-600 dark:text-stone-400">
          <span className="font-medium text-stone-800 dark:text-stone-200 tabular-nums whitespace-nowrap">
            {rolling7Metrics.sessionCount}회 세션
          </span>
          <span className="tabular-nums truncate">
            {rolling7Metrics.sessionCount > 0
              ? `평균 ${rolling7Metrics.avgPerRunKm.toFixed(1)} km`
              : '기록 없음'}
          </span>
        </div>
      </article>

      {/* 2. 주간 달성률 */}
      <article className="glass-panel rounded-2xl p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1.5">
          <h3 className="text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            주간 달성률
          </h3>
          <span className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {weeklyProgress.weekRangeLabel}
          </span>
        </div>

        <div className="my-1.5">
          <div className="flex items-baseline justify-between gap-1.5">
            <div className="flex items-baseline gap-0.5">
              <span className="text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-emerald-800 dark:text-emerald-300">
                {weeklyProgress.pct}
              </span>
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                %
              </span>
            </div>
            <span className="text-[11px] font-mono font-semibold tabular-nums text-stone-700 dark:text-stone-200 whitespace-nowrap">
              {weeklyProgress.loggedKm.toFixed(1)}/{weeklyProgress.targetKm.toFixed(1)}km
            </span>
          </div>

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

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1.5 text-[11px] text-stone-600 dark:text-stone-400">
          <span className="tabular-nums whitespace-nowrap">{weeklyProgress.thisWeekSessions}회 완료</span>
          <span className="tabular-nums font-medium text-stone-800 dark:text-stone-200 truncate">
            {weeklyProgress.remainingKm > 0
              ? `잔여 ${weeklyProgress.remainingKm.toFixed(1)}km`
              : '목표 달성'}
          </span>
        </div>
      </article>

      {/* 3. ACWR / 컨디션 */}
      <article className="glass-panel rounded-2xl p-3.5 lg:p-3 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1.5">
          <h3 className="text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            ACWR · 컨디션
          </h3>
          <span className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {acwrMetrics.rolling.baseDateLabel} 기준
          </span>
        </div>

        <div className="my-1.5">
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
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

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-1.5 text-[11px] text-stone-600 dark:text-stone-400">
          <span className="truncate">{acwrMetrics.status.rangeNote}</span>
          <span className="font-mono text-[10px] tabular-nums whitespace-nowrap text-stone-700 dark:text-stone-300">
            {acwrMetrics.rolling.acuteLoadKm}/{acwrMetrics.rolling.chronicLoadKm}
          </span>
        </div>
      </article>

      {/* 4. 주요 PB & VDOT */}
      <article className="glass-panel rounded-2xl p-3.5 lg:p-3 border border-rose-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex flex-col justify-between min-w-0 transition-colors">
        <div className="flex items-baseline justify-between gap-1.5">
          <h3 className="text-[11px] font-bold text-stone-600 dark:text-stone-300 tracking-tight whitespace-nowrap">
            주요 PB · VDOT
          </h3>
          <span className="text-[10px] font-mono tabular-nums font-bold text-rose-800 dark:text-rose-300 whitespace-nowrap">
            VDOT {pbMetrics.vdot > 0 ? pbMetrics.vdot.toFixed(1) : '--'}
          </span>
        </div>

        <div className="my-1.5">
          {pbMetrics.primaryEntry ? (
            <div className="flex flex-col">
              <span className="text-2xl lg:text-[26px] font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white whitespace-nowrap">
                {pbMetrics.primaryEntry.display}
              </span>
              <span className="mt-1.5 text-[10px] font-bold text-rose-800 dark:text-rose-300 leading-none whitespace-nowrap">
                {pbMetrics.primaryEntry.label} 최고
              </span>
            </div>
          ) : (
            <span className="text-sm font-bold text-stone-400 dark:text-stone-500">
              등록된 PB 없음
            </span>
          )}
        </div>

        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center gap-x-1.5 gap-y-0.5 flex-wrap text-[10px] text-stone-600 dark:text-stone-400 font-mono tabular-nums">
          {pbMetrics.secondaryEntries.length > 0 ? (
            pbMetrics.secondaryEntries.slice(0, 3).map((item, idx) => (
              <React.Fragment key={item.key}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-stone-300 dark:text-stone-700">
                    ·
                  </span>
                )}
                <span className="whitespace-nowrap">
                  <span className="text-stone-500 dark:text-stone-400 font-sans mr-0.5">
                    {item.label}
                  </span>
                  <strong className="text-stone-800 dark:text-stone-200 font-semibold">
                    {item.display}
                  </strong>
                </span>
              </React.Fragment>
            ))
          ) : (
            <span className="font-sans text-stone-500 dark:text-stone-400 whitespace-nowrap">
              PB 탭에서 기록 관리
            </span>
          )}
        </div>
      </article>
    </div>
  );
};
