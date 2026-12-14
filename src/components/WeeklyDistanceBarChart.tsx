import React, { useState, useMemo } from 'react';
import {
  BarChart2,
  Calendar,
  Flame,
  TrendingUp,
  Activity,
  ChevronRight,
  Info,
  Clock,
  Award,
  Sparkles,
  Footprints,
  Heart,
} from 'lucide-react';
import { HrZoneSeconds, TrainingSession } from '../types';
import {
  calculateHeartRateZones,
  formatPace,
  formatSecondsToTime,
  parseTimeToSeconds,
} from '../lib/vdot';

interface WeeklyDistanceBarChartProps {
  sessions: TrainingSession[];
  maxHr?: number;
  thresholdHr?: number;
  onOpenPaceCalculator?: () => void;
  onNavigateToRecords?: () => void;
  isNested?: boolean;
}

interface DayData {
  dateStr: string; // YYYY-MM-DD
  dayLabel: string; // 월, 화, 수...
  shortDate: string; // 09.24
  fullDateLabel: string; // 2026.09.24 (수)
  isToday: boolean;
  totalDistanceKm: number;
  totalSeconds: number;
  sessions: TrainingSession[];
  avgPaceStr: string;
  zoneSeconds: HrZoneSeconds;
  zoneTotalSeconds: number;
  hasZoneData: boolean;
}

const KOREAN_DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const ZONE_KEYS: (keyof HrZoneSeconds)[] = ['z1', 'z2', 'z3', 'z4', 'z5'];
const ZONE_SHORT_LABELS = ['회복', '유산소', '템포', '역치', '최대'] as const;

function createEmptyZoneSeconds(): HrZoneSeconds {
  return { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
}

function sumZoneSeconds(list: TrainingSession[]): {
  zoneSeconds: HrZoneSeconds;
  zoneTotalSeconds: number;
  hasZoneData: boolean;
} {
  const acc = createEmptyZoneSeconds();
  for (const s of list) {
    const hz = s.hrZoneSeconds;
    if (!hz) continue;
    for (const key of ZONE_KEYS) {
      const val = hz[key];
      if (typeof val === 'number' && isFinite(val) && val > 0) {
        acc[key] += val;
      }
    }
  }
  const zoneTotalSeconds = acc.z1 + acc.z2 + acc.z3 + acc.z4 + acc.z5;
  return {
    zoneSeconds: acc,
    zoneTotalSeconds,
    hasZoneData: zoneTotalSeconds > 0,
  };
}

function formatZoneDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s === 0) return '0m';
  if (s < 60) return `${s}s`;
  const totalMin = Math.round(s / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/** 0초 초과 존에 대해 최소 1%를 보장하면서 합계 100%로 맞춘 세그먼트 비율 계산 */
function computeAdjustedZonePcts(zoneSeconds: HrZoneSeconds, totalSec: number): number[] {
  if (totalSec <= 0) return [0, 0, 0, 0, 0];
  const raw = ZONE_KEYS.map((k) => {
    const sec = zoneSeconds[k];
    return sec > 0 ? (sec / totalSec) * 100 : 0;
  });

  let deficit = 0;
  const adjusted = raw.map((pct) => {
    if (pct > 0 && pct < 1) {
      deficit += 1 - pct;
      return 1;
    }
    return pct;
  });

  if (deficit > 0) {
    const reducibleSum = adjusted.reduce((sum, pct) => sum + (pct > 1 ? pct - 1 : 0), 0);
    if (reducibleSum > 0) {
      for (let i = 0; i < adjusted.length; i++) {
        if (adjusted[i] > 1) {
          adjusted[i] -= deficit * ((adjusted[i] - 1) / reducibleSum);
        }
      }
    }
  }

  return adjusted;
}

/** 합계 100% 정수 백분율(최대 잔여법) */
function computeRoundedZonePcts(zoneSeconds: HrZoneSeconds, totalSec: number): number[] {
  if (totalSec <= 0) return [0, 0, 0, 0, 0];
  const items = ZONE_KEYS.map((k, idx) => {
    const exact = (zoneSeconds[k] / totalSec) * 100;
    const base = Math.floor(exact);
    return { idx, sec: zoneSeconds[k], base, frac: exact - base };
  });
  let rem = 100 - items.reduce((sum, item) => sum + item.base, 0);
  [...items]
    .sort((a, b) => b.frac - a.frac || b.sec - a.sec)
    .forEach((item) => {
      if (rem > 0) {
        items[item.idx].base += 1;
        rem -= 1;
      }
    });
  return items.map((item) => item.base);
}

function getZoneIntensityVerdict(highPct: number): {
  label: string;
  badgeClass: string;
} {
  if (highPct < 5) {
    return {
      label: '저강도 위주',
      badgeClass:
        'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-800',
    };
  }
  if (highPct <= 15) {
    return {
      label: '저강도 중심 안정',
      badgeClass:
        'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
    };
  }
  if (highPct <= 25) {
    return {
      label: '80/20 균형 양호',
      badgeClass:
        'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700',
    };
  }
  return {
    label: '중·고강도 과다',
    badgeClass:
      'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800',
  };
}

export const WeeklyDistanceBarChart: React.FC<WeeklyDistanceBarChartProps> = ({
  sessions,
  maxHr = 190,
  thresholdHr,
  onNavigateToRecords,
  isNested = false,
}) => {
  const hrZones = useMemo(
    () => calculateHeartRateZones(maxHr > 0 ? maxHr : 190, thresholdHr),
    [maxHr, thresholdHr]
  );
  // Mode: 'rolling7' (최근 7일) or 'calendarWeek' (이번 주 월~일)
  const [viewMode, setViewMode] = useState<'rolling7' | 'calendarWeek'>('rolling7');
  const [hoveredDay, setHoveredDay] = useState<DayData | null>(null);
  const [selectedDayDateStr, setSelectedDayDateStr] = useState<string | null>(null);

  // Compute reference date: today or latest session date if today has no data and latest session is recent
  const referenceDate = useMemo(() => {
    const now = new Date();
    // Check if sessions has dates
    if (sessions && sessions.length > 0) {
      const dates = sessions
        .map((s) => new Date(s.date).getTime())
        .filter((t) => !isNaN(t));
      if (dates.length > 0) {
        const maxSessionTime = Math.max(...dates);
        // If max session date is after or equal to now (or close), use the max
        if (maxSessionTime > now.getTime()) {
          return new Date(maxSessionTime);
        }
      }
    }
    return now;
  }, [sessions]);

  // Generate 7 days data
  const daysData = useMemo<DayData[]>(() => {
    const list: DayData[] = [];
    const base = new Date(referenceDate);

    // Group all sessions by dateStr
    const sessionMap: Record<string, TrainingSession[]> = {};
    for (const s of sessions) {
      if (!s.date) continue;
      const dKey = s.date.trim().substring(0, 10);
      if (!sessionMap[dKey]) sessionMap[dKey] = [];
      sessionMap[dKey].push(s);
    }

    const buildDayData = (d: Date, isToday: boolean): DayData => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;
      const dayOfWeek = KOREAN_DAYS[d.getDay()];

      const daySessions = sessionMap[dateStr] || [];
      const distSum = daySessions.reduce((acc, cur) => acc + (cur.totalDistanceKm || 0), 0);
      const secSum = daySessions.reduce(
        (acc, cur) => acc + parseTimeToSeconds(cur.totalTime || ''),
        0
      );

      let paceStr = "-'--\"";
      if (distSum > 0 && secSum > 0) {
        paceStr = formatPace(secSum / distSum);
      }

      const { zoneSeconds, zoneTotalSeconds, hasZoneData } = sumZoneSeconds(daySessions);

      return {
        dateStr,
        dayLabel: dayOfWeek,
        shortDate: `${month}.${day}`,
        fullDateLabel: `${year}.${month}.${day} (${dayOfWeek})`,
        isToday,
        totalDistanceKm: Math.round(distSum * 100) / 100,
        totalSeconds: secSum,
        sessions: daySessions,
        avgPaceStr: paceStr,
        zoneSeconds,
        zoneTotalSeconds,
        hasZoneData,
      };
    };

    if (viewMode === 'rolling7') {
      // D-6 to D-0 (7 days ending at referenceDate)
      for (let i = 6; i >= 0; i--) {
        const d = new Date(base);
        d.setDate(base.getDate() - i);
        list.push(buildDayData(d, i === 0));
      }
    } else {
      // Calendar Week: Monday ~ Sunday of referenceDate's week
      const currentDayOfWeek = base.getDay(); // 0 is Sun, 1 is Mon...
      const diffToMonday = currentDayOfWeek === 0 ? -6 : 1 - currentDayOfWeek;
      const monday = new Date(base);
      monday.setDate(base.getDate() + diffToMonday);

      const todayYear = base.getFullYear();
      const todayMonth = String(base.getMonth() + 1).padStart(2, '0');
      const todayDay = String(base.getDate()).padStart(2, '0');
      const todayDateStr = `${todayYear}-${todayMonth}-${todayDay}`;

      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        list.push(buildDayData(d, `${year}-${month}-${day}` === todayDateStr));
      }
    }

    return list;
  }, [sessions, referenceDate, viewMode]);

  // Aggregate Metrics for the 7 Days
  const summary = useMemo(() => {
    let totalDist = 0;
    let totalSec = 0;
    let activeDaysCount = 0;
    let maxDayDist = 0;
    let maxDayLabel = '';

    for (const d of daysData) {
      totalDist += d.totalDistanceKm;
      totalSec += d.totalSeconds;
      if (d.totalDistanceKm > 0) {
        activeDaysCount++;
        if (d.totalDistanceKm > maxDayDist) {
          maxDayDist = d.totalDistanceKm;
          maxDayLabel = `${d.shortDate} (${d.dayLabel}) ${d.totalDistanceKm}km`;
        }
      }
    }

    const avgDailyDist = totalDist > 0 ? (totalDist / 7).toFixed(1) : '0.0';
    const overallPace =
      totalDist > 0 && totalSec > 0 ? formatPace(totalSec / totalDist) : "-'--\"";

    return {
      totalDist: Math.round(totalDist * 100) / 100,
      totalSec,
      totalTimeFormatted: formatSecondsToTime(totalSec, true),
      activeDaysCount,
      restDaysCount: 7 - activeDaysCount,
      avgDailyDist,
      overallPace,
      maxDayDist,
      maxDayLabel,
    };
  }, [daysData]);

  // Period-wide HR zone aggregation (7일 또는 이번 주 월~일)
  const periodZoneSummary = useMemo(() => {
    const totals = createEmptyZoneSeconds();
    for (const d of daysData) {
      if (!d.hasZoneData) continue;
      for (const key of ZONE_KEYS) {
        totals[key] += d.zoneSeconds[key];
      }
    }
    const totalSec = totals.z1 + totals.z2 + totals.z3 + totals.z4 + totals.z5;
    const hasData = totalSec > 0;
    const roundedPcts = computeRoundedZonePcts(totals, totalSec);
    const adjustedPcts = computeAdjustedZonePcts(totals, totalSec);

    const lowSec = totals.z1 + totals.z2;
    const highSec = totals.z3 + totals.z4 + totals.z5;
    const highExactPct = hasData ? (highSec / totalSec) * 100 : 0;
    const highPct = hasData ? Math.round(highExactPct) : 0;
    const lowPct = hasData ? 100 - highPct : 0;
    const verdict = getZoneIntensityVerdict(highExactPct);

    return {
      totals,
      totalSec,
      hasData,
      roundedPcts,
      adjustedPcts,
      lowSec,
      highSec,
      lowPct,
      highPct,
      verdict,
    };
  }, [daysData]);

  // Max value for chart Y-axis scale (minimum 15km to look balanced)
  const chartMaxY = Math.max(15, Math.ceil((summary.maxDayDist + 2) / 5) * 5);

  // Active display day for the permanent fixed detail section
  const activeDay = useMemo<DayData | null>(() => {
    if (hoveredDay) return hoveredDay;
    if (selectedDayDateStr) {
      const found = daysData.find((d) => d.dateStr === selectedDayDateStr);
      if (found) return found;
    }
    // Default fallback: today or the most recent day with runs, or the last day
    const todayItem = daysData.find((d) => d.isToday);
    if (todayItem) return todayItem;
    const latestRunItem = [...daysData].reverse().find((d) => d.totalDistanceKm > 0);
    if (latestRunItem) return latestRunItem;
    return daysData[daysData.length - 1] || null;
  }, [hoveredDay, selectedDayDateStr, daysData]);

  return (
    <section className={isNested ? "w-full relative overflow-hidden text-stone-800 dark:text-stone-100" : "w-full glass-panel rounded-2xl p-4 sm:p-6 mb-6 border border-emerald-600/20 dark:border-stone-800 shadow-md relative overflow-hidden bg-white/95 dark:bg-stone-900/95 text-stone-800 dark:text-stone-100"}>
      {/* Top Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 relative z-10">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-rose-800 to-rose-950 text-white font-bold shadow-sm border border-rose-700/40">
            <BarChart2 className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white font-athletic">
                최근 7일간 훈련 마일리지 대시보드
              </h2>
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-300">
              잔디밭과 트랙 위에서 달린 7일간의 총 러닝 거리를 일별 막대 그래프와 함께 집계합니다.
            </p>
          </div>
        </div>

        {/* Action Controls & Mode Switch */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Mode Switch Buttons */}
          <div className="flex items-center p-1 bg-stone-100 dark:bg-stone-800 rounded-xl border border-stone-200 dark:border-stone-700 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('rolling7')}
              className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                viewMode === 'rolling7'
                  ? 'bg-white dark:bg-stone-700 text-emerald-900 dark:text-emerald-300 shadow-xs border border-stone-200 dark:border-stone-600'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              최근 7일
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendarWeek')}
              className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                viewMode === 'calendarWeek'
                  ? 'bg-white dark:bg-stone-700 text-emerald-900 dark:text-emerald-300 shadow-xs border border-stone-200 dark:border-stone-600'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              이번 주 (월~일)
            </button>
          </div>
        </div>
      </div>

      {/* 4 Key Stat Badges Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 mb-6 relative z-10">
        {/* Total Distance Card */}
        <div className="p-3 sm:p-3.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
            <span>7일간 총 러닝 거리</span>
            <Footprints className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-black text-stone-900 dark:text-white font-athletic tracking-tight">
              {summary.totalDist.toFixed(1)}
            </span>
            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400">km</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
            일평균 <span className="text-emerald-800 dark:text-emerald-400 font-bold">{summary.avgDailyDist}km</span> 달림
          </div>
        </div>

        {/* Total Time & Pace Card */}
        <div className="p-3 sm:p-3.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
            <span>평균 페이스 & 시간</span>
            <Clock className="w-3.5 h-3.5 text-rose-700 dark:text-rose-400" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-black text-rose-900 dark:text-rose-300 font-athletic tracking-tight">
              {summary.overallPace}
            </span>
            <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">/km</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
            총 러닝 시간: <span className="text-stone-800 dark:text-stone-200 font-mono font-semibold">{summary.totalTimeFormatted}</span>
          </div>
        </div>

        {/* Workout Days Card */}
        <div className="p-3 sm:p-3.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
            <span>훈련 주기 & 일수</span>
            <Calendar className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-black text-stone-900 dark:text-white font-athletic tracking-tight">
              {summary.activeDaysCount}
            </span>
            <span className="text-xs font-bold text-amber-800 dark:text-amber-400">일 러닝</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
            휴식 {summary.restDaysCount}일 / 총 7일
          </div>
        </div>

        {/* Longest Run Card */}
        <div className="p-3 sm:p-3.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-xs">
          <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
            <span>최장 러닝 (LSD)</span>
            <Award className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-black text-emerald-800 dark:text-emerald-400 font-athletic tracking-tight">
              {summary.maxDayDist.toFixed(1)}
            </span>
            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400">km</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
            {summary.maxDayLabel ? summary.maxDayLabel : '기록 없음'}
          </div>
        </div>
      </div>

      {/* Main Bar Chart Section */}
      <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50/40 dark:bg-stone-950/40 border border-emerald-600/15 dark:border-stone-800 relative z-10">
        {/* Scale reference info */}
        <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-4 pb-2 border-b border-emerald-600/15 dark:border-stone-800">
          <span className="flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>막대를 마우스로 올리거나 터치하면 일자별 세부 훈련 세션이 표시됩니다.</span>
          </span>
          <span className="font-mono text-stone-500 dark:text-stone-400 hidden sm:inline">
            최대 기준 눈금: {chartMaxY}km
          </span>
        </div>

        {/* Vertical Bars Flex Layout */}
        <div className="relative pt-6 pb-2">
          {/* Subtle horizontal grid lines */}
          <div className="absolute inset-x-0 top-6 bottom-10 flex flex-col justify-between pointer-events-none opacity-25">
            <div className="w-full border-b border-dashed border-emerald-700 text-[10px] text-emerald-800 pr-1 text-right">
              {chartMaxY}km
            </div>
            <div className="w-full border-b border-dashed border-stone-400 text-[10px] text-stone-500 pr-1 text-right">
              {(chartMaxY / 2).toFixed(0)}km
            </div>
            <div className="w-full border-b border-stone-400 text-[10px] text-stone-500 pr-1 text-right">
              0km
            </div>
          </div>

          {/* 7 Bars Grid */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-4 items-end h-48 sm:h-56 relative z-10 px-1 sm:px-3">
            {daysData.map((d) => {
              const heightPct =
                chartMaxY > 0 ? Math.min(100, Math.max(6, (d.totalDistanceKm / chartMaxY) * 100)) : 6;
              const hasRun = d.totalDistanceKm > 0;
              const isActive = activeDay?.dateStr === d.dateStr;
              const isHovered = hoveredDay?.dateStr === d.dateStr;

              return (
                <div
                  key={d.dateStr}
                  className="flex flex-col items-center h-full justify-end group cursor-pointer"
                  onMouseEnter={() => setHoveredDay(d)}
                  onMouseLeave={() => setHoveredDay(null)}
                  onClick={() => setSelectedDayDateStr(d.dateStr)}
                >
                  {/* Distance text on top of bar */}
                  <div
                    className={`mb-1.5 text-center transition-all ${
                      isActive ? 'scale-110 -translate-y-1' : ''
                    }`}
                  >
                    {hasRun ? (
                      <span
                        className={`inline-block px-1 sm:px-2 py-0.5 rounded-md border text-[10px] sm:text-xs font-black font-athletic shadow-2xs transition-all ${
                          isActive
                            ? 'bg-emerald-600 text-white border-emerald-500 ring-2 ring-emerald-400/40'
                            : 'bg-white dark:bg-stone-800 border-emerald-600/30 dark:border-stone-700 text-emerald-900 dark:text-emerald-300'
                        }`}
                      >
                        {d.totalDistanceKm.toFixed(1)}
                        <span className="text-[9px] font-normal hidden sm:inline ml-0.5">k</span>
                      </span>
                    ) : (
                      <span
                        className={`text-[10px] sm:text-[11px] font-medium transition-all ${
                          isActive
                            ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                            : 'text-stone-400 dark:text-stone-500'
                        }`}
                      >
                        휴식
                      </span>
                    )}
                  </div>

                  {/* Vertical Bar Graphic */}
                  <div className="w-full max-w-[48px] flex items-end justify-center h-full max-h-[140px] sm:max-h-[160px]">
                    {hasRun && d.hasZoneData ? (
                      (() => {
                        const segPcts = computeAdjustedZonePcts(d.zoneSeconds, d.zoneTotalSeconds);
                        const daySummaryTitle = ZONE_KEYS.map((k, idx) =>
                          d.zoneSeconds[k] > 0
                            ? `Z${idx + 1} ${ZONE_SHORT_LABELS[idx]} ${formatZoneDuration(d.zoneSeconds[k])}`
                            : null
                        )
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <div
                            style={{ height: `${heightPct}%` }}
                            title={daySummaryTitle}
                            className={`w-full rounded-t-xl transition-all duration-300 ease-out relative overflow-hidden flex flex-col-reverse shadow-sm ${
                              d.isToday ? 'shadow-md border-t-2 border-emerald-400' : ''
                            } ${
                              isActive
                                ? 'ring-2 ring-emerald-500 scale-[1.04]'
                                : isHovered
                                  ? 'ring-1 ring-emerald-400/60'
                                  : ''
                            }`}
                          >
                            {ZONE_KEYS.map((k, idx) => {
                              const sec = d.zoneSeconds[k];
                              const pct = segPcts[idx];
                              if (sec <= 0 || pct <= 0) return null;
                              const exactPct = Math.round((sec / d.zoneTotalSeconds) * 100);
                              return (
                                <div
                                  key={k}
                                  style={{
                                    height: `${pct}%`,
                                    backgroundColor: hrZones[idx]?.color,
                                  }}
                                  title={`Z${idx + 1} ${ZONE_SHORT_LABELS[idx]}: ${formatZoneDuration(sec)} (${exactPct}%)`}
                                  className="w-full shrink-0"
                                />
                              );
                            })}
                            {/* Top highlight cap */}
                            <div className="pointer-events-none absolute top-0 inset-x-0 h-1.5 rounded-t-xl bg-white/30" />
                          </div>
                        );
                      })()
                    ) : (
                      <div
                        style={{ height: `${hasRun ? heightPct : 6}%` }}
                        className={`w-full rounded-t-xl transition-all duration-300 ease-out relative ${
                          hasRun
                            ? d.isToday
                              ? 'bg-gradient-to-t from-[#881337] via-[#16a34a] to-[#22c55e] shadow-md border-t-2 border-emerald-400'
                              : 'bg-gradient-to-t from-[#881337] via-[#15803d] to-[#4ade80] hover:from-[#991b1b] hover:via-[#16a34a] hover:to-[#86efac] shadow-sm'
                            : 'bg-stone-200/60 dark:bg-stone-800/60 border border-dashed border-stone-300 dark:border-stone-700'
                        } ${isActive ? 'ring-2 ring-emerald-500 scale-[1.04]' : isHovered ? 'ring-1 ring-emerald-400/60' : ''}`}
                      >
                        {/* Top highlight cap */}
                        {hasRun && (
                          <div className="absolute top-0 inset-x-0 h-1.5 rounded-t-xl bg-white/40" />
                        )}
                      </div>
                    )}
                  </div>

                  {/* Day of week & Date label below bar */}
                  <div className="mt-2 text-center">
                    <div
                      className={`text-xs sm:text-sm font-bold leading-tight ${
                        d.isToday
                          ? 'text-emerald-800 dark:text-emerald-400 font-black'
                          : isActive
                          ? 'text-emerald-900 dark:text-emerald-300 font-bold'
                          : 'text-stone-700 dark:text-stone-300'
                      }`}
                    >
                      {d.dayLabel}
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 leading-tight">{d.shortDate}</div>
                    {d.isToday && (
                      <span className="inline-block mt-0.5 px-1 py-0.2 rounded bg-emerald-600 text-white text-[9px] font-black leading-none uppercase">
                        오늘
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Z1~Z5 심박존 범례 */}
        <div className="mt-2 pt-2.5 border-t border-emerald-600/15 dark:border-stone-800 flex flex-wrap items-center justify-center sm:justify-between gap-x-4 gap-y-1.5 text-[11px] text-stone-600 dark:text-stone-300">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            {ZONE_KEYS.map((k, idx) => (
              <span
                key={k}
                className="inline-flex items-center gap-1.5"
                title={
                  hrZones[idx]
                    ? `Z${idx + 1} ${ZONE_SHORT_LABELS[idx]} (${hrZones[idx].minHr}~${hrZones[idx].maxHr} bpm)`
                    : undefined
                }
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: hrZones[idx]?.color }}
                />
                <span className="font-mono font-semibold text-stone-700 dark:text-stone-200">
                  Z{idx + 1}
                </span>
                <span className="text-stone-500 dark:text-stone-400">{ZONE_SHORT_LABELS[idx]}</span>
              </span>
            ))}
          </div>
          <span className="text-[10px] text-stone-400 dark:text-stone-500 hidden sm:inline">
            TCX 심박존 기록 시 막대 내부 표시
          </span>
        </div>

        {/* Fixed Day Detail Section (고정 영역: 마우스 이동 시 흔들림 방지) */}
        <div className="mt-4 p-3.5 rounded-xl bg-white/95 dark:bg-stone-850/95 border border-emerald-600/25 dark:border-stone-700 shadow-xs text-stone-800 dark:text-stone-100 min-h-[114px] flex flex-col justify-between">
          {activeDay ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-200/80 dark:border-stone-750 pb-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-stone-900 dark:text-white flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>{activeDay.fullDateLabel}</span>
                  </span>
                  {activeDay.isToday && (
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-300 dark:border-emerald-700">
                      오늘
                    </span>
                  )}
                  {activeDay.dateStr === selectedDayDateStr && !activeDay.isToday && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                      선택됨
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs flex-wrap">
                  <span className="text-stone-600 dark:text-stone-300">
                    총 거리:{' '}
                    <span className="text-emerald-800 dark:text-emerald-400 font-bold font-athletic text-sm">
                      {activeDay.totalDistanceKm.toFixed(1)}km
                    </span>
                  </span>
                  {activeDay.totalDistanceKm > 0 && (
                    <>
                      <span className="text-stone-600 dark:text-stone-300">
                        평균 페이스:{' '}
                        <span className="text-rose-900 dark:text-rose-300 font-bold font-athletic">
                          {activeDay.avgPaceStr}
                        </span>
                      </span>
                      <span className="text-stone-600 dark:text-stone-300">
                        시간:{' '}
                        <span className="text-stone-900 dark:text-stone-100 font-mono font-semibold">
                          {formatSecondsToTime(activeDay.totalSeconds, true)}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* List of training sessions on this day */}
              <div className="min-h-[46px] flex flex-col justify-center">
                {activeDay.sessions.length > 0 ? (
                  <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                    {activeDay.sessions.map((sess, idx) => (
                      <div
                        key={`bar_sess_${sess.id || 'sess'}_${idx}`}
                        className="flex flex-wrap items-center justify-between p-2 rounded-lg bg-stone-50 dark:bg-stone-800 text-xs border border-stone-200/90 dark:border-stone-700/90"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Flame className="w-3.5 h-3.5 text-rose-700 dark:text-rose-400 shrink-0" />
                          <span className="font-semibold text-stone-900 dark:text-stone-100 truncate">{sess.title}</span>
                          {sess.shoeName && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                              👟 {sess.shoeName}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-stone-600 dark:text-stone-300 font-mono text-[11px] shrink-0">
                          <span>{sess.totalDistanceKm}km</span>
                          <span>{sess.totalTime}</span>
                          <span className="text-emerald-800 dark:text-emerald-400 font-semibold">{sess.avgPace}/km</span>
                          {sess.avgHr && <span>심박 {sess.avgHr}bpm</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-stone-500 dark:text-stone-400 py-1.5 flex items-center gap-2">
                    <span>🛌 휴식일(Rest Day)</span>
                  </div>
                )}
              </div>

              {/* 선택한 날짜 심박존 분포 미니 스택 바 (데이터 있는 날만) */}
              {activeDay.hasZoneData && (
                (() => {
                  const dayAdjPcts = computeAdjustedZonePcts(
                    activeDay.zoneSeconds,
                    activeDay.zoneTotalSeconds
                  );
                  const dayRoundedPcts = computeRoundedZonePcts(
                    activeDay.zoneSeconds,
                    activeDay.zoneTotalSeconds
                  );
                  return (
                    <div className="mt-2.5 pt-2.5 border-t border-stone-200/80 dark:border-stone-750 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-stone-700 dark:text-stone-300 flex items-center gap-1">
                          <Heart className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                          <span>이날 심박존 분포</span>
                        </span>
                        <span className="font-mono text-stone-500 dark:text-stone-400 tabular-nums">
                          총 {formatZoneDuration(activeDay.zoneTotalSeconds)}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-md overflow-hidden flex bg-stone-200 dark:bg-stone-800">
                        {ZONE_KEYS.map((k, idx) => {
                          const sec = activeDay.zoneSeconds[k];
                          const pct = dayAdjPcts[idx];
                          if (sec <= 0 || pct <= 0) return null;
                          return (
                            <div
                              key={k}
                              style={{
                                width: `${pct}%`,
                                backgroundColor: hrZones[idx]?.color,
                              }}
                              title={`Z${idx + 1} ${ZONE_SHORT_LABELS[idx]}: ${formatZoneDuration(sec)} (${dayRoundedPcts[idx]}%)`}
                              className="h-full shrink-0"
                            />
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums text-stone-600 dark:text-stone-400">
                        {ZONE_KEYS.map((k, idx) => {
                          const sec = activeDay.zoneSeconds[k];
                          if (sec <= 0) return null;
                          return (
                            <span key={k} className="inline-flex items-center gap-1">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: hrZones[idx]?.color }}
                              />
                              <span>
                                Z{idx + 1} {formatZoneDuration(sec)} ({dayRoundedPcts[idx]}%)
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              )}
            </>
          ) : (
            <div className="text-xs text-stone-400 py-4 text-center">
              막대를 마우스로 올리거나 클릭하면 일자별 세부 훈련 세션이 여기에 표시됩니다.
            </div>
          )}
        </div>

        {/* 이 기간 심박존 체류 시간 요약 블록 */}
        <div className="mt-4 p-3.5 sm:p-4 rounded-xl bg-white/95 dark:bg-stone-850/95 border border-stone-200 dark:border-stone-700 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Heart className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                이 기간 심박존 체류 시간
              </h3>
            </div>
            {periodZoneSummary.hasData && (
              <span className="text-[11px] font-mono font-semibold text-stone-600 dark:text-stone-300 tabular-nums">
                총 측정 {formatZoneDuration(periodZoneSummary.totalSec)}
              </span>
            )}
          </div>

          {periodZoneSummary.hasData ? (
            <>
              {/* 기간 합산 스택 바 */}
              <div className="w-full h-3 rounded-lg overflow-hidden flex bg-stone-200 dark:bg-stone-800">
                {ZONE_KEYS.map((k, idx) => {
                  const sec = periodZoneSummary.totals[k];
                  const pct = periodZoneSummary.adjustedPcts[idx];
                  if (sec <= 0 || pct <= 0) return null;
                  return (
                    <div
                      key={k}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: hrZones[idx]?.color,
                      }}
                      title={`Z${idx + 1} ${ZONE_SHORT_LABELS[idx]}: ${formatZoneDuration(sec)} (${periodZoneSummary.roundedPcts[idx]}%)`}
                      className="h-full shrink-0"
                    />
                  );
                })}
              </div>

              {/* 존별 시간·% 5열 */}
              <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                {ZONE_KEYS.map((k, idx) => {
                  const sec = periodZoneSummary.totals[k];
                  const pct = periodZoneSummary.roundedPcts[idx];
                  return (
                    <div
                      key={k}
                      className="p-2 rounded-lg bg-stone-50 dark:bg-stone-800/80 border border-stone-200/80 dark:border-stone-700/80 text-center"
                    >
                      <div className="flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-semibold text-stone-700 dark:text-stone-200">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: hrZones[idx]?.color }}
                        />
                        <span>Z{idx + 1}</span>
                        <span className="hidden sm:inline text-stone-500 dark:text-stone-400 font-normal">
                          {ZONE_SHORT_LABELS[idx]}
                        </span>
                      </div>
                      <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-white">
                        {formatZoneDuration(sec)}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                        {pct}%
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 저강도 vs 중·고강도 비율 및 판정 한 줄 */}
              <div className="pt-2 border-t border-stone-200/80 dark:border-stone-750 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-stone-700 dark:text-stone-300">
                  <span>
                    저강도(Z1+Z2){' '}
                    <strong className="text-emerald-800 dark:text-emerald-400">
                      {periodZoneSummary.lowPct}%
                    </strong>
                  </span>
                  <span className="text-stone-300 dark:text-stone-600">|</span>
                  <span>
                    중·고강도(Z3~Z5){' '}
                    <strong className="text-rose-800 dark:text-rose-300">
                      {periodZoneSummary.highPct}%
                    </strong>
                  </span>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${periodZoneSummary.verdict.badgeClass}`}
                >
                  {periodZoneSummary.verdict.label}
                </span>
              </div>
            </>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-400 py-2 text-center">
              TCX로 기록한 세션이 아직 없습니다
            </p>
          )}
        </div>

        {/* Empty State Banner if no distance in last 7 days */}
        {summary.totalDist === 0 && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300">
              <Sparkles className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <span>
                최근 7일간 등록된 러닝 기록이 없습니다. 가민 CSV 파일을 등록하여 그래프를 확인해보세요!
              </span>
            </div>
            {onNavigateToRecords && (
              <button
                type="button"
                onClick={onNavigateToRecords}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer shrink-0 ml-2"
              >
                훈련 기록 등록하기
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
