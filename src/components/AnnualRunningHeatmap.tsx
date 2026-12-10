import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Calendar,
  Flame,
  Award,
  Zap,
  TrendingUp,
  Info,
  Footprints,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { TrainingSession } from '../types';
import { formatPace } from '../lib/vdot';

interface AnnualRunningHeatmapProps {
  sessions: TrainingSession[];
}

interface DayCell {
  dateStr: string; // YYYY-MM-DD
  date: Date;
  dayOfWeek: number; // 0: Mon, 1: Tue, ... 6: Sun
  month: number; // 0-11
  totalDistanceKm: number;
  sessionCount: number;
  sessions: TrainingSession[];
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

const DAY_LABELS = ['월', '', '수', '', '금', '', '일'];
const MONTH_NAMES = [
  '1월',
  '2월',
  '3월',
  '4월',
  '5월',
  '6월',
  '7월',
  '8월',
  '9월',
  '10월',
  '11월',
  '12월',
];

export const AnnualRunningHeatmap: React.FC<AnnualRunningHeatmapProps> = ({ sessions }) => {
  const currentYear = new Date().getFullYear();

  // Extract all distinct recorded years from sessions in ascending order
  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    for (const s of sessions) {
      if (!s.date) continue;
      const y = parseInt(s.date.slice(0, 4), 10);
      if (!isNaN(y) && y >= 2000 && y <= 2100) {
        yearSet.add(y);
      }
    }
    // Always include currentYear if recorded or if no sessions exist
    if (yearSet.size === 0 || yearSet.has(currentYear)) {
      yearSet.add(currentYear);
    }
    return Array.from(yearSet).sort((a, b) => a - b);
  }, [sessions, currentYear]);

  // Default to currentYear if present in availableYears, otherwise latest recorded year
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    return currentYear;
  });

  // Keep selectedYear valid when availableYears changes
  useEffect(() => {
    if (!availableYears.includes(selectedYear)) {
      const fallback = availableYears.includes(currentYear)
        ? currentYear
        : availableYears[availableYears.length - 1] ?? currentYear;
      setSelectedYear(fallback);
    }
  }, [availableYears, currentYear, selectedYear]);

  const currentYearIndex = availableYears.indexOf(selectedYear);
  const hasPrevYear = currentYearIndex > 0;
  const hasNextYear = currentYearIndex < availableYears.length - 1;

  const handlePrevYear = () => {
    if (hasPrevYear) {
      setSelectedYear(availableYears[currentYearIndex - 1]);
    }
  };

  const handleNextYear = () => {
    if (hasNextYear) {
      setSelectedYear(availableYears[currentYearIndex + 1]);
    }
  };

  const [hoveredCell, setHoveredCell] = useState<DayCell | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Group all sessions by YYYY-MM-DD
  const sessionsByDate = useMemo(() => {
    const map = new Map<string, TrainingSession[]>();
    for (const s of sessions) {
      if (!s.date) continue;
      const key = s.date.slice(0, 10);
      const arr = map.get(key) || [];
      arr.push(s);
      map.set(key, arr);
    }
    return map;
  }, [sessions]);

  // Compute heatmap grid for the calendar year (Jan 1 to Dec 31)
  const { weeks, monthLabels, stats } = useMemo(() => {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    const yr = selectedYear;
    const startDate = new Date(yr, 0, 1);
    // Align startDate back to previous Monday
    const startDay = startDate.getDay();
    const diffToMon = startDay === 0 ? -6 : 1 - startDay;
    startDate.setDate(startDate.getDate() + diffToMon);

    const endDate = new Date(yr, 11, 31);
    // Align endDate forward to Sunday
    const endDay = endDate.getDay();
    const diffToSun = endDay === 0 ? 0 : 7 - endDay;
    endDate.setDate(endDate.getDate() + diffToSun);

    const weeksList: DayCell[][] = [];
    let currentWeek: DayCell[] = [];

    let totalDist = 0;
    let totalRuns = 0;
    let activeDays = 0;
    let maxDistanceDay = { date: '', dist: 0 };

    // Continuous day streak tracking
    let currentStreak = 0;
    let longestStreak = 0;
    let tempStreak = 0;

    const iterDate = new Date(startDate);
    let colIndex = 0;

    while (iterDate <= endDate) {
      const y = iterDate.getFullYear();
      const m = String(iterDate.getMonth() + 1).padStart(2, '0');
      const d = String(iterDate.getDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${d}`;
      const isToday = dateStr === todayStr;
      const isFuture = dateStr > todayStr;

      // Monday is 0, Sunday is 6
      const jsDay = iterDate.getDay();
      const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;
      const currentMonth = iterDate.getMonth();

      const daySessions = sessionsByDate.get(dateStr) || [];
      const dist = Math.round(daySessions.reduce((acc, s) => acc + (s.totalDistanceKm || 0), 0) * 100) / 100;
      const count = daySessions.length;

      // Determine level (0 to 4)
      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (dist > 20) level = 4;
      else if (dist > 10) level = 3;
      else if (dist > 5) level = 2;
      else if (dist > 0) level = 1;

      if (!isFuture && y === selectedYear) {
        if (dist > 0) {
          totalDist += dist;
          totalRuns += count;
          activeDays++;
          tempStreak++;
          if (tempStreak > longestStreak) {
            longestStreak = tempStreak;
          }
          if (dist > maxDistanceDay.dist) {
            maxDistanceDay = { date: dateStr, dist };
          }
        } else {
          tempStreak = 0;
        }
      }

      currentWeek.push({
        dateStr,
        date: new Date(iterDate),
        dayOfWeek,
        month: currentMonth,
        totalDistanceKm: dist,
        sessionCount: count,
        sessions: daySessions,
        level,
        isToday,
        isFuture,
      });

      if (dayOfWeek === 6) {
        weeksList.push(currentWeek);
        currentWeek = [];
        colIndex++;
      }

      iterDate.setDate(iterDate.getDate() + 1);
    }

    if (currentWeek.length > 0) {
      weeksList.push(currentWeek);
    }

    // Build precise month labels by checking each week column
    const monthHeaderPositions: {
      colIndex: number;
      month: number;
      monthName: string;
      isNextYear: boolean;
    }[] = [];
    let lastLabeledMonth = -1;

    weeksList.forEach((week, wIdx) => {
      // Find if this week contains the start of a new month (dates 1~7)
      const startOfMonthCell = week.find(
        (cell) => cell.month !== lastLabeledMonth && cell.date.getDate() <= 7
      );
      if (startOfMonthCell) {
        const prev = monthHeaderPositions[monthHeaderPositions.length - 1];
        if (!prev || wIdx - prev.colIndex >= 2) {
          monthHeaderPositions.push({
            colIndex: wIdx,
            month: startOfMonthCell.month,
            monthName: MONTH_NAMES[startOfMonthCell.month],
            isNextYear: startOfMonthCell.date.getFullYear() > selectedYear,
          });
          lastLabeledMonth = startOfMonthCell.month;
        }
      }
    });

    // Calculate current running streak backward from today
    let checkDate = new Date(today);
    // If today hasn't run yet, check starting from yesterday
    const todaySess = sessionsByDate.get(todayStr) || [];
    if (todaySess.length > 0) {
      currentStreak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      checkDate.setDate(checkDate.getDate() - 1);
    }

    while (true) {
      const cy = checkDate.getFullYear();
      const cm = String(checkDate.getMonth() + 1).padStart(2, '0');
      const cd = String(checkDate.getDate()).padStart(2, '0');
      const cStr = `${cy}-${cm}-${cd}`;
      const s = sessionsByDate.get(cStr) || [];
      if (s.length > 0) {
        currentStreak++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }

    return {
      weeks: weeksList,
      monthLabels: monthHeaderPositions,
      stats: {
        totalDist: Math.round(totalDist * 100) / 100,
        totalRuns,
        activeDays,
        currentStreak,
        longestStreak,
        maxDistanceDay,
      },
    };
  }, [sessionsByDate, selectedYear]);

  // Auto-scroll to the rightmost (recent) weeks on mount when scrollable
  useEffect(() => {
    const syncScroll = () => {
      const el = scrollContainerRef.current;
      if (!el) return;
      el.scrollLeft = el.scrollWidth > el.clientWidth ? el.scrollWidth : 0;
    };
    syncScroll();
    window.addEventListener('resize', syncScroll);
    return () => window.removeEventListener('resize', syncScroll);
  }, [weeks]);

  // Color classes for intensity levels
  const getCellClasses = (cell: DayCell) => {
    if (cell.isFuture) {
      return 'bg-stone-200/40 dark:bg-stone-800/40 border-stone-200 dark:border-stone-800 xl:border-0 rounded-[3px] xl:rounded-[1.5px] opacity-40 cursor-default';
    }

    let base =
      'transition-transform hover:scale-125 hover:z-20 cursor-pointer rounded-[3px] xl:rounded-[1.5px] border xl:border-0 ';

    if (cell.isToday) {
      base +=
        'ring-2 xl:ring-1 ring-emerald-600 ring-offset-1 xl:ring-offset-0 ring-offset-white dark:ring-offset-stone-900 ';
    }

    switch (cell.level) {
      case 4:
        return base + 'bg-emerald-600 dark:bg-emerald-500 border-emerald-700 dark:border-emerald-400 shadow-2xs';
      case 3:
        return base + 'bg-emerald-500 dark:bg-emerald-600 border-emerald-600 dark:border-emerald-500';
      case 2:
        return base + 'bg-emerald-300 dark:bg-emerald-700 border-emerald-400 dark:border-emerald-600';
      case 1:
        return base + 'bg-emerald-100 xl:bg-emerald-200 dark:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800';
      default:
        return (
          base +
          'bg-stone-100 xl:bg-stone-200/75 dark:bg-stone-800 border-stone-200 dark:border-stone-750 hover:border-stone-300 dark:hover:border-stone-600'
        );
    }
  };

  return (
    <section className="w-full glass-panel rounded-2xl p-5 sm:p-6 xl:p-4 mb-6 border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 shadow-md relative overflow-hidden text-stone-800 dark:text-stone-100">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 xl:gap-2 mb-5 xl:mb-3 pb-4 xl:pb-2.5 border-b border-stone-200 dark:border-stone-800 relative z-10">
        <div className="flex items-center gap-3 xl:gap-1.5 min-w-0">
          <div className="p-2.5 xl:p-1.5 rounded-xl xl:rounded-lg bg-gradient-to-br from-rose-800 to-rose-950 text-white border border-rose-700/40 shadow-sm shrink-0">
            <Footprints className="w-5 h-5 xl:w-3.5 xl:h-3.5 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg xl:text-[13px] font-bold text-stone-900 dark:text-white flex items-center gap-2 whitespace-nowrap">
                <span className="whitespace-nowrap">연간 러닝 활동 히트맵</span>
                <span className="xl:hidden text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 font-bold border border-emerald-300 dark:border-emerald-700">
                  Annual Contribution
                </span>
              </h3>
            </div>
          </div>
        </div>

        {/* Calendar-style Year Navigation with Arrow Buttons */}
        <div className="flex items-center gap-1.5 xl:gap-0.5 p-1 xl:p-0.5 bg-stone-100 dark:bg-stone-800 rounded-xl xl:rounded-lg border border-stone-200 dark:border-stone-700 text-xs self-start sm:self-auto shadow-xs shrink-0">
          <button
            type="button"
            onClick={handlePrevYear}
            disabled={!hasPrevYear}
            className={`p-1.5 xl:p-1 rounded-lg xl:rounded-md transition-all ${
              hasPrevYear
                ? 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-white dark:hover:bg-stone-700 cursor-pointer active:scale-95 shadow-2xs'
                : 'text-stone-300 dark:text-stone-600 cursor-not-allowed opacity-40'
            }`}
            title={hasPrevYear ? `이전 연도 (${availableYears[currentYearIndex - 1]}년)로 이동` : '이전 기록 연도 없음'}
            aria-label="이전 연도"
          >
            <ChevronLeft className="w-4 h-4 xl:w-3.5 xl:h-3.5" />
          </button>

          <div className="px-3 xl:px-1.5 py-1 xl:py-0.5 flex items-center gap-1.5 font-bold font-athletic text-sm sm:text-base xl:text-xs text-stone-900 dark:text-white tracking-wide whitespace-nowrap">
            <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 xl:hidden" />
            <span>{selectedYear}년</span>
          </div>

          <button
            type="button"
            onClick={handleNextYear}
            disabled={!hasNextYear}
            className={`p-1.5 xl:p-1 rounded-lg xl:rounded-md transition-all ${
              hasNextYear
                ? 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white hover:bg-white dark:hover:bg-stone-700 cursor-pointer active:scale-95 shadow-2xs'
                : 'text-stone-300 dark:text-stone-600 cursor-not-allowed opacity-40'
            }`}
            title={hasNextYear ? `다음 연도 (${availableYears[currentYearIndex + 1]}년)로 이동` : '다음 기록 연도 없음'}
            aria-label="다음 연도"
          >
            <ChevronRight className="w-4 h-4 xl:w-3.5 xl:h-3.5" />
          </button>
        </div>
      </div>

      {/* 4 Summary Stat Badges Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5 sm:gap-3 xl:gap-2 mb-5 xl:mb-3 relative z-10">
        <div className="p-3 xl:p-2.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-2xs min-w-0">
          <div className="text-[11px] xl:text-[10px] text-stone-500 dark:text-stone-400 flex items-center justify-between gap-1 mb-1 xl:mb-0.5">
            <span className="truncate">{selectedYear}년 누적 거리</span>
            <TrendingUp className="w-3.5 h-3.5 xl:w-3 xl:h-3 text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl xl:text-base font-black text-stone-900 dark:text-white font-athletic tabular-nums leading-tight">
              {stats.totalDist.toFixed(1)}
            </span>
            <span className="text-xs xl:text-[10px] font-bold text-emerald-800 dark:text-emerald-400">km</span>
          </div>
          <div className="text-[10px] xl:text-[9px] text-stone-500 dark:text-stone-400 mt-0.5 truncate whitespace-nowrap">
            총 {stats.totalRuns}회 세션
          </div>
        </div>

        <div className="p-3 xl:p-2.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-2xs min-w-0">
          <div className="text-[11px] xl:text-[10px] text-stone-500 dark:text-stone-400 flex items-center justify-between gap-1 mb-1 xl:mb-0.5">
            <span className="truncate whitespace-nowrap">달린 날 (활동 빈도)</span>
            <Calendar className="w-3.5 h-3.5 xl:w-3 xl:h-3 text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl xl:text-base font-black text-stone-900 dark:text-white font-athletic tabular-nums leading-tight">
              {stats.activeDays}
            </span>
            <span className="text-xs xl:text-[10px] font-bold text-stone-500 dark:text-stone-400">일</span>
          </div>
          <div className="text-[10px] xl:text-[9px] text-stone-500 dark:text-stone-400 mt-0.5 truncate whitespace-nowrap">
            {selectedYear}년 {((selectedYear % 4 === 0 && selectedYear % 100 !== 0) || (selectedYear % 400 === 0)) ? 366 : 365}일 중{' '}
            {Math.round((stats.activeDays / (((selectedYear % 4 === 0 && selectedYear % 100 !== 0) || (selectedYear % 400 === 0)) ? 366 : 365)) * 100)}% 실천
          </div>
        </div>

        <div className="p-3 xl:p-2.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-2xs min-w-0">
          <div className="text-[11px] xl:text-[10px] text-stone-500 dark:text-stone-400 flex items-center justify-between gap-1 mb-1 xl:mb-0.5">
            <span className="truncate whitespace-nowrap">현재 연속 러닝</span>
            <Flame className="w-3.5 h-3.5 xl:w-3 xl:h-3 text-rose-700 dark:text-rose-400 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl xl:text-base font-black text-rose-900 dark:text-rose-300 font-athletic tabular-nums leading-tight">
              {stats.currentStreak}
            </span>
            <span className="text-xs xl:text-[10px] font-bold text-rose-800 dark:text-rose-300">일 연속</span>
          </div>
          <div className="text-[10px] xl:text-[9px] text-stone-500 dark:text-stone-400 mt-0.5 truncate whitespace-nowrap">
            최장 연속 기록: {stats.longestStreak}일
          </div>
        </div>

        <div className="p-3 xl:p-2.5 rounded-xl bg-stone-50/90 dark:bg-stone-850/90 border border-stone-200 dark:border-stone-800 shadow-2xs min-w-0">
          <div className="text-[11px] xl:text-[10px] text-stone-500 dark:text-stone-400 flex items-center justify-between gap-1 mb-1 xl:mb-0.5">
            <span className="truncate whitespace-nowrap">단일 최장 훈련</span>
            <Award className="w-3.5 h-3.5 xl:w-3 xl:h-3 text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl xl:text-base font-black text-stone-900 dark:text-white font-athletic tabular-nums leading-tight">
              {stats.maxDistanceDay.dist > 0 ? stats.maxDistanceDay.dist.toFixed(1) : '0.0'}
            </span>
            <span className="text-xs xl:text-[10px] font-bold text-amber-800 dark:text-amber-400">km</span>
          </div>
          <div className="text-[10px] xl:text-[9px] text-stone-500 dark:text-stone-400 mt-0.5 truncate whitespace-nowrap">
            {stats.maxDistanceDay.date || '기록 없음'}
          </div>
        </div>
      </div>

      {/* Heatmap Contribution Matrix Container */}
      <div className="relative z-10 bg-emerald-50/40 dark:bg-stone-950/40 p-4 sm:p-5 xl:p-2 rounded-xl border border-emerald-600/15 dark:border-stone-800 overflow-hidden">
        <div
          ref={scrollContainerRef}
          className="w-full overflow-x-auto xl:overflow-hidden pb-2 xl:pb-0 select-none scrollbar-thin scrollbar-thumb-emerald-500/30 scrollbar-track-transparent"
        >
          <div className="min-w-[760px] xl:min-w-0 xl:w-full inline-block xl:block">
            {/* Top Month Labels Header */}
            <div className="relative text-[10px] xl:text-[9px] font-semibold text-stone-500 dark:text-stone-400 mb-2 xl:mb-1 ml-7 xl:ml-3 h-4 xl:h-3.5 overflow-hidden">
              {monthLabels.map((m, idx) => {
                const hideOnXl = m.isNextYear || m.month % 2 === 0;
                const isDecember = !m.isNextYear && m.month === 11;
                return (
                  <span
                    key={idx}
                    className={`absolute top-0 leading-none whitespace-nowrap text-stone-600 dark:text-stone-400 font-mono xl:font-sans tracking-tight ${
                      hideOnXl ? 'xl:hidden' : ''
                    } ${isDecember ? 'xl:left-auto! xl:right-0' : ''}`}
                    style={{ left: `${(m.colIndex / Math.max(weeks.length, 1)) * 100}%` }}
                  >
                    {m.monthName}
                  </span>
                );
              })}
            </div>

            {/* Heatmap Grid Row by Day of Week (Mon -> Sun) */}
            <div className="flex w-full items-stretch">
              {/* Day of Week Labels (Left Column) */}
              <div className="flex flex-col justify-between pr-2 xl:pr-0.5 text-[10px] xl:text-[8px] font-medium text-stone-500 dark:text-stone-400 w-7 xl:w-3 shrink-0 select-none">
                {DAY_LABELS.map((dayLabel, idx) => (
                  <div key={idx} className="h-3 xl:h-[5px] flex items-center justify-end leading-none">
                    {dayLabel}
                  </div>
                ))}
              </div>

              {/* Weeks Columns */}
              <div
                className="flex gap-1 xl:grid xl:flex-1 xl:min-w-0 xl:gap-[1px] xl:grid-cols-[repeat(var(--weeks-count),minmax(0,1fr))]"
                style={{ '--weeks-count': weeks.length } as React.CSSProperties}
              >
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1 xl:gap-[1px] xl:min-w-0">
                    {week.map((cell) => (
                      <div
                        key={cell.dateStr}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onClick={() => setHoveredCell(cell)}
                        className={`w-3 h-3 xl:w-full xl:max-w-[5px] xl:h-[5px] ${getCellClasses(cell)}`}
                        title={`${cell.dateStr}: ${
                          cell.totalDistanceKm > 0
                            ? `${cell.totalDistanceKm}km (${cell.sessionCount}회)`
                            : '러닝 기록 없음'
                        }`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Heatmap Footer: Legend & Interactive Hover Details Card */}
        <div className="flex flex-col sm:flex-row xl:flex-col sm:items-center xl:items-stretch justify-between gap-3 xl:gap-1.5 mt-4 xl:mt-2.5 pt-3 xl:pt-2 border-t border-emerald-600/15 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-300">
          {/* Hover Cell Inspector */}
          <div className="min-h-[24px] xl:min-h-[16px] flex items-center gap-2 min-w-0">
            {hoveredCell ? (
              <div className="flex items-center flex-wrap gap-x-2 xl:gap-x-1.5 gap-y-0.5 font-mono text-xs xl:text-[10px] text-stone-900 dark:text-white min-w-0">
                <span className="font-sans text-stone-600 dark:text-stone-300 font-semibold whitespace-nowrap">
                  {hoveredCell.dateStr}
                </span>
                <span className="font-bold whitespace-nowrap">
                  {hoveredCell.totalDistanceKm > 0 ? (
                    <span className="text-emerald-800 dark:text-emerald-400">
                      {hoveredCell.totalDistanceKm} km ({hoveredCell.sessionCount}회 러닝)
                    </span>
                  ) : hoveredCell.isFuture ? (
                    <span className="text-stone-400 dark:text-stone-500">예정된 날</span>
                  ) : (
                    <span className="text-stone-400 dark:text-stone-500">휴식일 (0 km)</span>
                  )}
                </span>
                {hoveredCell.sessions.length > 0 && hoveredCell.sessions[0].avgPace && (
                  <span className="text-[11px] xl:text-[10px] text-rose-900 dark:text-rose-300 font-sans font-bold whitespace-nowrap">
                    평균 페이스: {hoveredCell.sessions[0].avgPace}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-[11px] xl:text-[10px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5 min-w-0">
                <Info className="w-3.5 h-3.5 xl:w-3 xl:h-3 text-stone-400 dark:text-stone-500 shrink-0" />
                <span className="xl:hidden">
                  잔디밭 타일에 마우스를 올리면 해당 일자의 훈련 상세 거리를 확인할 수 있습니다.
                </span>
                <span className="hidden xl:inline truncate">
                  타일에 마우스를 올리면 일자별 상세 기록이 표시됩니다.
                </span>
              </span>
            )}
          </div>

          {/* Color Legend (적음 -> 많음) */}
          <div className="flex items-center gap-1.5 xl:gap-1 self-end sm:self-auto xl:self-end text-[11px] xl:text-[9px] whitespace-nowrap shrink-0">
            <span className="text-stone-500 dark:text-stone-400">적음</span>
            <div
              className="w-3 h-3 xl:w-2 xl:h-2 rounded-[3px] xl:rounded-[1.5px] bg-stone-100 xl:bg-stone-200/80 dark:bg-stone-800 border border-stone-200 dark:border-stone-700"
              title="0 km (휴식)"
            />
            <div
              className="w-3 h-3 xl:w-2 xl:h-2 rounded-[3px] xl:rounded-[1.5px] bg-emerald-100 xl:bg-emerald-200 dark:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800"
              title="0.1 ~ 5 km (가벼운 조깅)"
            />
            <div
              className="w-3 h-3 xl:w-2 xl:h-2 rounded-[3px] xl:rounded-[1.5px] bg-emerald-300 dark:bg-emerald-700 border border-emerald-400 dark:border-emerald-600"
              title="5.1 ~ 10 km (기본 조깅)"
            />
            <div
              className="w-3 h-3 xl:w-2 xl:h-2 rounded-[3px] xl:rounded-[1.5px] bg-emerald-500 dark:bg-emerald-600 border border-emerald-600 dark:border-emerald-500"
              title="10.1 ~ 20 km (지속주/포인트)"
            />
            <div
              className="w-3 h-3 xl:w-2 xl:h-2 rounded-[3px] xl:rounded-[1.5px] bg-emerald-600 dark:bg-emerald-500 border border-emerald-700 dark:border-emerald-400 shadow-2xs"
              title="20 km 초과 (LSD 장거리)"
            />
            <span className="text-stone-700 dark:text-stone-300 font-semibold">많음 (20km+)</span>
          </div>
        </div>
      </div>
    </section>
  );
};
