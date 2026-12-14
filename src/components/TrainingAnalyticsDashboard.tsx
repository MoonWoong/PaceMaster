import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import {
  TrendingUp,
  Activity,
  Zap,
  ShieldCheck,
  AlertTriangle,
  Award,
  ChevronRight,
  Flame,
  Calendar,
  BarChart3,
  PieChart as PieIcon,
  HelpCircle,
  RefreshCw,
  Heart,
} from 'lucide-react';
import { HrZoneSeconds, TrainingSession } from '../types';
import { calculateHeartRateZones, HeartRateZone } from '../lib/vdot';

const HR_ZONE_KEYS: (keyof HrZoneSeconds)[] = ['z1', 'z2', 'z3', 'z4', 'z5'];
const HR_ZONE_SHORT_LABELS = ['회복', '유산소', '템포', '역치', '최대'] as const;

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

function getPolarizedVerdict(highExactPct: number): {
  label: string;
  badgeClass: string;
} {
  if (highExactPct < 5) {
    return {
      label: '저강도 위주',
      badgeClass:
        'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-800',
    };
  }
  if (highExactPct <= 15) {
    return {
      label: '저강도 중심 안정',
      badgeClass:
        'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
    };
  }
  if (highExactPct <= 25) {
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

function computeAdjustedZonePcts(zoneSeconds: HrZoneSeconds, totalSec: number): number[] {
  if (totalSec <= 0) return [0, 0, 0, 0, 0];
  const raw = HR_ZONE_KEYS.map((k) => {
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

interface TrainingAnalyticsDashboardProps {
  sessions: TrainingSession[];
  maxHr?: number;
  thresholdHr?: number;
  isNested?: boolean;
}

interface WeeklyDataPoint {
  weekKey: string;
  weekLabel: string;
  shortLabel: string;
  mondayDate: Date;
  sundayDate: Date;
  totalDistance: number;
  sessionCount: number;
  avgPaceSeconds: number;
  avgPaceFormatted: string;
  avgHr: number;
  movingAverage: number;
  wowGrowthPct: number | null; // Week over week growth percentage
  zoneSeconds: HrZoneSeconds;
  zoneTotalSeconds: number;
  zoneSessionCount: number;
}

interface IntensityZoneData {
  zone: number;
  name: string;
  nameKo: string;
  color: string;
  distanceKm: number;
  percentage: number;
  sessionCount: number;
  purpose: string;
}

export const TrainingAnalyticsDashboard: React.FC<TrainingAnalyticsDashboardProps> = ({
  sessions,
  maxHr = 190,
  thresholdHr = 172,
  isNested = false,
}) => {
  const [timeRange, setTimeRange] = useState<'4w' | '8w' | '12w' | 'all'>('4w');
  const [hoveredWeek, setHoveredWeek] = useState<WeeklyDataPoint | null>(null);
  const [hoveredZone, setHoveredZone] = useState<IntensityZoneData | null>(null);
  const [hoveredPolarizedIdx, setHoveredPolarizedIdx] = useState<number | null>(null);

  // SVG Refs
  const mileageChartRef = useRef<SVGSVGElement | null>(null);
  const intensityChartRef = useRef<SVGSVGElement | null>(null);

  // 1. Group sessions by Monday-Sunday calendar weeks
  const allWeeklyData = useMemo(() => {
    if (!sessions || sessions.length === 0) return [];

    const weekMap: Record<
      string,
      {
        weekKey: string;
        mondayDate: Date;
        sundayDate: Date;
        sessions: TrainingSession[];
      }
    > = {};

    sessions.forEach((s) => {
      const d = new Date(s.date);
      if (isNaN(d.getTime())) return;

      const day = d.getDay();
      const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(d);
      monday.setDate(diffToMonday);
      monday.setHours(0, 0, 0, 0);

      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);

      const y = monday.getFullYear();
      const m = String(monday.getMonth() + 1).padStart(2, '0');
      const dt = String(monday.getDate()).padStart(2, '0');
      const weekKey = `${y}-${m}-${dt}`;

      if (!weekMap[weekKey]) {
        weekMap[weekKey] = {
          weekKey,
          mondayDate: monday,
          sundayDate: sunday,
          sessions: [],
        };
      }
      weekMap[weekKey].sessions.push(s);
    });

    // Sort weeks chronologically (oldest to newest)
    const sortedWeeks = Object.values(weekMap).sort(
      (a, b) => a.mondayDate.getTime() - b.mondayDate.getTime()
    );

    // Compute metrics and moving average
    const result: WeeklyDataPoint[] = sortedWeeks.map((w, idx) => {
      const totalDistance =
        Math.round(w.sessions.reduce((acc, s) => acc + s.totalDistanceKm, 0) * 10) / 10;
      const sessionCount = w.sessions.length;

      // Calculate weighted avg pace & weekly HR zone accumulation
      let totalPaceSeconds = 0;
      let paceCount = 0;
      let totalHr = 0;
      let hrCount = 0;
      const zoneSeconds: HrZoneSeconds = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
      let zoneSessionCount = 0;

      w.sessions.forEach((s) => {
        if (s.avgPace) {
          const parts = s.avgPace.split("'");
          const min = parseInt(parts[0], 10) || 5;
          const sec = parseInt(parts[1]?.replace('"', '') || '0', 10) || 0;
          totalPaceSeconds += (min * 60 + sec) * s.totalDistanceKm;
          paceCount += s.totalDistanceKm;
        }
        if (s.avgHr && s.avgHr > 0) {
          totalHr += s.avgHr * s.totalDistanceKm;
          hrCount += s.totalDistanceKm;
        }
        if (s.hrZoneSeconds) {
          const z1 = Math.max(0, Number(s.hrZoneSeconds.z1) || 0);
          const z2 = Math.max(0, Number(s.hrZoneSeconds.z2) || 0);
          const z3 = Math.max(0, Number(s.hrZoneSeconds.z3) || 0);
          const z4 = Math.max(0, Number(s.hrZoneSeconds.z4) || 0);
          const z5 = Math.max(0, Number(s.hrZoneSeconds.z5) || 0);
          if (z1 + z2 + z3 + z4 + z5 > 0) {
            zoneSeconds.z1 += z1;
            zoneSeconds.z2 += z2;
            zoneSeconds.z3 += z3;
            zoneSeconds.z4 += z4;
            zoneSeconds.z5 += z5;
            zoneSessionCount += 1;
          }
        }
      });

      const zoneTotalSeconds =
        zoneSeconds.z1 +
        zoneSeconds.z2 +
        zoneSeconds.z3 +
        zoneSeconds.z4 +
        zoneSeconds.z5;

      const avgPaceSec = paceCount > 0 ? Math.round(totalPaceSeconds / paceCount) : 300;
      const paceMin = Math.floor(avgPaceSec / 60);
      const paceRemSec = avgPaceSec % 60;
      const avgPaceFormatted = `${paceMin}'${String(paceRemSec).padStart(2, '0')}"`;
      const avgHr = hrCount > 0 ? Math.round(totalHr / hrCount) : 150;

      // 4-week rolling average
      const windowStart = Math.max(0, idx - 3);
      const windowWeeks = sortedWeeks.slice(windowStart, idx + 1);
      const movingAvg =
        Math.round(
          (windowWeeks.reduce(
            (acc, prev) =>
              acc + prev.sessions.reduce((sAcc, sess) => sAcc + sess.totalDistanceKm, 0),
            0
          ) /
            windowWeeks.length) *
            10
        ) / 10;

      // Week-over-Week growth
      let wowGrowthPct: number | null = null;
      if (idx > 0) {
        const prevDistance = sortedWeeks[idx - 1].sessions.reduce(
          (acc, s) => acc + s.totalDistanceKm,
          0
        );
        if (prevDistance > 0) {
          wowGrowthPct = Math.round(((totalDistance - prevDistance) / prevDistance) * 100);
        }
      }

      const monM = String(w.mondayDate.getMonth() + 1).padStart(2, '0');
      const monD = String(w.mondayDate.getDate()).padStart(2, '0');
      const sunM = String(w.sundayDate.getMonth() + 1).padStart(2, '0');
      const sunD = String(w.sundayDate.getDate()).padStart(2, '0');

      return {
        weekKey: w.weekKey,
        weekLabel: `${monM}.${monD} ~ ${sunM}.${sunD}`,
        shortLabel: `${monM}.${monD}`,
        mondayDate: w.mondayDate,
        sundayDate: w.sundayDate,
        totalDistance,
        sessionCount,
        avgPaceSeconds: avgPaceSec,
        avgPaceFormatted,
        avgHr,
        movingAverage: movingAvg,
        wowGrowthPct,
        zoneSeconds,
        zoneTotalSeconds,
        zoneSessionCount,
      };
    });

    return result;
  }, [sessions]);

  // Filter weekly data based on timeRange
  const displayedWeeklyData = useMemo(() => {
    if (allWeeklyData.length === 0) return [];
    if (timeRange === '4w') {
      return allWeeklyData.slice(-4);
    } else if (timeRange === '8w') {
      return allWeeklyData.slice(-8);
    } else if (timeRange === '12w') {
      return allWeeklyData.slice(-12);
    }
    return allWeeklyData;
  }, [allWeeklyData, timeRange]);

  const hrZoneDefs = useMemo(
    () => calculateHeartRateZones(maxHr, thresholdHr),
    [maxHr, thresholdHr]
  );

  // 주차별 심박존 누적 & 80/20 폴라라이즈드 트렌드 데이터 (timeRange 연동)
  const weeklyHrZoneAnalytics = useMemo(() => {
    const measuredWeeks = displayedWeeklyData.filter((w) => w.zoneTotalSeconds > 0);
    if (measuredWeeks.length === 0) return null;

    // 최근 4주(측정 있는 주 기준) 합산 요약
    const recent4Measured = measuredWeeks.slice(-4);
    let r4LowSec = 0;
    let r4HighSec = 0;
    let r4Sessions = 0;
    for (const w of recent4Measured) {
      r4LowSec += w.zoneSeconds.z1 + w.zoneSeconds.z2;
      r4HighSec += w.zoneSeconds.z3 + w.zoneSeconds.z4 + w.zoneSeconds.z5;
      r4Sessions += w.zoneSessionCount;
    }
    const r4TotalSec = r4LowSec + r4HighSec;
    const r4HighExactPct = r4TotalSec > 0 ? (r4HighSec / r4TotalSec) * 100 : 0;
    const r4HighPct = r4TotalSec > 0 ? Math.round(r4HighExactPct) : 0;
    const r4LowPct = r4TotalSec > 0 ? 100 - r4HighPct : 0;
    const verdict = getPolarizedVerdict(r4HighExactPct);

    const weekEntries = displayedWeeklyData.map((w, idx) => {
      const hasData = w.zoneTotalSeconds > 0;
      const highExact = hasData
        ? ((w.zoneSeconds.z3 + w.zoneSeconds.z4 + w.zoneSeconds.z5) / w.zoneTotalSeconds) * 100
        : 0;
      const highPct = hasData ? Math.round(highExact) : 0;
      const lowPct = hasData ? 100 - highPct : 0;
      return {
        idx,
        week: w,
        hasData,
        lowPct,
        highPct,
        adjustedPcts: computeAdjustedZonePcts(w.zoneSeconds, w.zoneTotalSeconds),
      };
    });

    // 측정 없는 주를 건너뛰지 않도록 연속 측정 구간으로 분리
    const lineRuns: (typeof weekEntries)[] = [];
    let currentRun: typeof weekEntries = [];
    for (const entry of weekEntries) {
      if (entry.hasData) {
        currentRun.push(entry);
      } else if (currentRun.length > 0) {
        lineRuns.push(currentRun);
        currentRun = [];
      }
    }
    if (currentRun.length > 0) lineRuns.push(currentRun);

    return {
      weekEntries,
      lineRuns,
      recent4WeeksCount: recent4Measured.length,
      recent4SessionsCount: r4Sessions,
      recent4TotalSec: r4TotalSec,
      recent4LowPct: r4LowPct,
      recent4HighPct: r4HighPct,
      verdict,
    };
  }, [displayedWeeklyData]);

  // 2. Training Intensity Distribution Calculation
  const intensityData = useMemo(() => {
    const hrZones: HeartRateZone[] = calculateHeartRateZones(maxHr, thresholdHr);

    // Initialize zones
    const zoneDistMap: Record<number, { distance: number; count: number }> = {
      1: { distance: 0, count: 0 },
      2: { distance: 0, count: 0 },
      3: { distance: 0, count: 0 },
      4: { distance: 0, count: 0 },
      5: { distance: 0, count: 0 },
    };

    // Calculate intensity across sessions in the selected range (derived from timeRange)
    const activeWeeksSet = new Set(displayedWeeklyData.map((w) => w.weekKey));
    const activeSessions = sessions.filter((s) => {
      const d = new Date(s.date);
      const day = d.getDay();
      const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(d);
      monday.setDate(diffToMonday);
      const y = monday.getFullYear();
      const m = String(monday.getMonth() + 1).padStart(2, '0');
      const dt = String(monday.getDate()).padStart(2, '0');
      const weekKey = `${y}-${m}-${dt}`;
      return activeWeeksSet.has(weekKey);
    });

    activeSessions.forEach((s) => {
      // If laps exist with heart rate, distribute by lap
      if (s.laps && s.laps.length > 0) {
        s.laps.forEach((lap) => {
          const hr = lap.avgHr || s.avgHr;
          const lapDist = lap.distanceKm || s.totalDistanceKm / s.laps!.length;

          let matchedZone = 2; // Default Zone 2
          for (const z of hrZones) {
            if (hr >= z.minHr && hr <= z.maxHr) {
              matchedZone = z.zone;
              break;
            }
          }
          if (hr > hrZones[4]?.maxHr) matchedZone = 5;
          if (hr < hrZones[0]?.minHr) matchedZone = 1;

          zoneDistMap[matchedZone].distance += lapDist;
          zoneDistMap[matchedZone].count += 1;
        });
      } else {
        // Fallback to session avgHr
        const hr = s.avgHr;
        let matchedZone = 2;
        for (const z of hrZones) {
          if (hr >= z.minHr && hr <= z.maxHr) {
            matchedZone = z.zone;
            break;
          }
        }
        if (hr > hrZones[4]?.maxHr) matchedZone = 5;
        if (hr < hrZones[0]?.minHr) matchedZone = 1;

        zoneDistMap[matchedZone].distance += s.totalDistanceKm;
        zoneDistMap[matchedZone].count += 1;
      }
    });

    const totalDist = Object.values(zoneDistMap).reduce((acc, z) => acc + z.distance, 0);

    const result: IntensityZoneData[] = hrZones.map((z) => {
      const dist = Math.round(zoneDistMap[z.zone].distance * 10) / 10;
      const pct = totalDist > 0 ? Math.round((dist / totalDist) * 100) : 0;
      return {
        zone: z.zone,
        name: z.name,
        nameKo: z.nameKo,
        color: z.color,
        distanceKm: dist,
        percentage: pct,
        sessionCount: zoneDistMap[z.zone].count,
        purpose: z.purpose,
      };
    });

    return result;
  }, [sessions, maxHr, thresholdHr, displayedWeeklyData]);

  // Total mileage in selected intensity range
  const totalIntensityDist = useMemo(() => {
    return Math.round(intensityData.reduce((acc, z) => acc + z.distanceKm, 0) * 10) / 10;
  }, [intensityData]);

  // Polarized 80:20 metric: Zone 1 + Zone 2 = Low, Zone 3 = Medium, Zone 4 + 5 = High
  const polarizedRatio = useMemo(() => {
    const lowDist = (intensityData[0]?.distanceKm || 0) + (intensityData[1]?.distanceKm || 0);
    const medDist = intensityData[2]?.distanceKm || 0;
    const highDist = (intensityData[3]?.distanceKm || 0) + (intensityData[4]?.distanceKm || 0);
    const total = lowDist + medDist + highDist;

    if (total === 0) return { lowPct: 80, medPct: 15, highPct: 5, score: '양호' };

    const lowPct = Math.round((lowDist / total) * 100);
    const medPct = Math.round((medDist / total) * 100);
    const highPct = Math.round((highDist / total) * 100);

    let score = '이상적 (80:20)';
    let badgeColor = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
    let feedback = '유산소 기초(Zone 1-2) 비율이 75% 이상으로 80:20 양극화 훈련 기준을 충족합니다.';

    if (lowPct < 65) {
      score = '고강도 과다 (부상 위험)';
      badgeColor = 'text-rose-400 bg-rose-500/10 border-rose-500/30';
      feedback = '중고강도 훈련 비중이 높습니다. 회복주 및 천천히 달리는 조깅(Zone 2) 거리를 늘려 부상을 예방하세요.';
    } else if (medPct > 25) {
      score = 'Zone 3(블랙홀) 주의';
      badgeColor = 'text-amber-400 bg-amber-500/10 border-amber-500/30';
      feedback = '어정쩡한 중간 강도(Zone 3) 달리기가 많습니다. 가벼운 날은 더 가볍게, 빠른 날은 확실히 빠르게 달리세요.';
    }

    return { lowPct, medPct, highPct, score, badgeColor, feedback };
  }, [intensityData]);

  // Overall KPI metrics
  const currentWeekDistance = displayedWeeklyData[displayedWeeklyData.length - 1]?.totalDistance || 0;
  const rollingAvgDistance = displayedWeeklyData[displayedWeeklyData.length - 1]?.movingAverage || 0;
  const peakWeeklyDistance = Math.max(0, ...displayedWeeklyData.map((d) => d.totalDistance));

  // --------------------------------------------------------------------------
  // D3 Chart 1: Mileage Trend Line & Bar Chart
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!mileageChartRef.current || displayedWeeklyData.length === 0) return;

    const svgEl = mileageChartRef.current;
    d3.select(svgEl).selectAll('*').remove();

    const margin = { top: 25, right: 30, bottom: 45, left: 45 };
    const width = 640;
    const height = 280;
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3
      .select(svgEl)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', '100%');

    // Gradient definitions
    const defs = svg.append('defs');

    // Area Gradient
    const areaGrad = defs
      .append('linearGradient')
      .attr('id', 'mileageAreaGradient')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    areaGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', 0.45);
    areaGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.0);

    // Bar Gradient
    const barGrad = defs
      .append('linearGradient')
      .attr('id', 'mileageBarGradient')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    barGrad.append('stop').attr('offset', '0%').attr('stop-color', '#16a34a').attr('stop-opacity', 0.85);
    barGrad.append('stop').attr('offset', '100%').attr('stop-color', '#15803d').attr('stop-opacity', 0.45);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Scales
    const xScale = d3
      .scaleBand()
      .domain(displayedWeeklyData.map((d) => d.weekKey))
      .range([0, innerWidth])
      .padding(0.35);

    const maxDist = Math.max(peakWeeklyDistance * 1.2, 40);
    const yScale = d3.scaleLinear().domain([0, maxDist]).range([innerHeight, 0]).nice();

    // Horizontal Grid lines
    const yAxisTicks = yScale.ticks(5);
    g.append('g')
      .attr('class', 'grid')
      .selectAll('line')
      .data(yAxisTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', 'rgba(0, 0, 0, 0.06)')
      .attr('stroke-dasharray', '3,3');

    // Bars: Weekly Mileage
    g.selectAll('.bar')
      .data(displayedWeeklyData)
      .enter()
      .append('rect')
      .attr('class', 'bar')
      .attr('x', (d) => xScale(d.weekKey) || 0)
      .attr('y', (d) => yScale(d.totalDistance))
      .attr('width', xScale.bandwidth())
      .attr('height', (d) => innerHeight - yScale(d.totalDistance))
      .attr('fill', 'url(#mileageBarGradient)')
      .attr('rx', 4)
      .attr('ry', 4)
      .attr('stroke', 'rgba(22, 163, 74, 0.5)')
      .attr('stroke-width', 1)
      .style('cursor', 'pointer')
      .on('mouseenter', (event, d) => {
        setHoveredWeek(d);
        d3.select(event.currentTarget as any).attr('fill', '#22c55e').attr('stroke', '#16a34a');
      })
      .on('mouseleave', (event) => {
        setHoveredWeek(null);
        d3.select(event.currentTarget as any).attr('fill', 'url(#mileageBarGradient)').attr('stroke', 'rgba(22, 163, 74, 0.5)');
      });

    // Area: 4-week Moving Average Area
    const areaGen = d3
      .area<WeeklyDataPoint>()
      .x((d) => (xScale(d.weekKey) || 0) + xScale.bandwidth() / 2)
      .y0(innerHeight)
      .y1((d) => yScale(d.movingAverage))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(displayedWeeklyData)
      .attr('fill', 'url(#mileageAreaGradient)')
      .attr('d', areaGen);

    // Line: 4-week Moving Average Trend Line
    const lineGen = d3
      .line<WeeklyDataPoint>()
      .x((d) => (xScale(d.weekKey) || 0) + xScale.bandwidth() / 2)
      .y((d) => yScale(d.movingAverage))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(displayedWeeklyData)
      .attr('fill', 'none')
      .attr('stroke', '#881337')
      .attr('stroke-width', 2.5)
      .attr('d', lineGen);

    // Dots on trend line
    g.selectAll('.dot')
      .data(displayedWeeklyData)
      .enter()
      .append('circle')
      .attr('class', 'dot')
      .attr('cx', (d) => (xScale(d.weekKey) || 0) + xScale.bandwidth() / 2)
      .attr('cy', (d) => yScale(d.movingAverage))
      .attr('r', 3.5)
      .attr('fill', '#881337')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2);

    // X-Axis (Dates)
    const xAxis = d3
      .axisBottom(xScale)
      .tickFormat((d) => {
        const item = displayedWeeklyData.find((w) => w.weekKey === d);
        return item ? item.shortLabel : '';
      });

    const xAxisG = g
      .append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis);

    xAxisG.select('.domain').attr('stroke', '#e7e5e4');
    xAxisG.selectAll('.tick line').attr('stroke', '#e7e5e4');
    xAxisG
      .selectAll('.tick text')
      .attr('fill', '#78716c')
      .attr('font-size', '11px')
      .attr('dy', '1em');

    // Y-Axis (Distance km)
    const yAxis = d3.axisLeft(yScale).ticks(5).tickFormat((d) => `${d}k`);
    const yAxisG = g.append('g').call(yAxis);
    yAxisG.select('.domain').remove();
    yAxisG.selectAll('.tick line').remove();
    yAxisG.selectAll('.tick text').attr('fill', '#78716c').attr('font-size', '11px');

  }, [displayedWeeklyData, peakWeeklyDistance]);

  // --------------------------------------------------------------------------
  // D3 Chart 2: Training Intensity Donut Chart
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!intensityChartRef.current) return;

    const svgEl = intensityChartRef.current;
    d3.select(svgEl).selectAll('*').remove();

    const width = 280;
    const height = 280;
    const radius = Math.min(width, height) / 2 - 15;
    const innerRadius = radius * 0.65; // Donut thickness

    const svg = d3
      .select(svgEl)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', '100%')
      .append('g')
      .attr('transform', `translate(${width / 2},${height / 2})`);

    // Filter out 0 distance zones if all have 0, show default dummy pie
    const validData = intensityData.some((z) => z.distanceKm > 0)
      ? intensityData.filter((z) => z.distanceKm > 0)
      : intensityData;

    const pie = d3
      .pie<IntensityZoneData>()
      .value((d) => (d.distanceKm > 0 ? d.distanceKm : 1))
      .sort(null)
      .padAngle(0.03);

    const arc = d3
      .arc<d3.PieArcDatum<IntensityZoneData>>()
      .innerRadius(innerRadius)
      .outerRadius(radius)
      .cornerRadius(5);

    const arcHover = d3
      .arc<d3.PieArcDatum<IntensityZoneData>>()
      .innerRadius(innerRadius - 3)
      .outerRadius(radius + 7)
      .cornerRadius(6);

    const slices = svg
      .selectAll('.slice')
      .data(pie(validData))
      .enter()
      .append('g')
      .attr('class', 'slice');

    slices
      .append('path')
      .attr('d', arc)
      .attr('fill', (d) => d.data.color)
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2)
      .style('cursor', 'pointer')
      .on('mouseenter', (event, d) => {
        setHoveredZone(d.data);
        d3.select(event.currentTarget as any)
          .transition()
          .duration(150)
          .attr('d', arcHover as any)
          .attr('filter', 'brightness(1.15)');
      })
      .on('mouseleave', (event) => {
        setHoveredZone(null);
        d3.select(event.currentTarget as any)
          .transition()
          .duration(150)
          .attr('d', arc as any)
          .attr('filter', 'none');
      });

    // Center Text: Donut Summary
    const centerG = svg.append('g').attr('text-anchor', 'middle');

    if (hoveredZone) {
      centerG
        .append('text')
        .attr('y', -12)
        .attr('fill', hoveredZone.color)
        .attr('font-size', '14px')
        .attr('font-weight', 'bold')
        .text(`Zone ${hoveredZone.zone}`);

      centerG
        .append('text')
        .attr('y', 14)
        .attr('fill', '#1c1917')
        .attr('font-size', '20px')
        .attr('font-weight', '900')
        .text(`${hoveredZone.percentage}%`);

      centerG
        .append('text')
        .attr('y', 32)
        .attr('fill', '#78716c')
        .attr('font-size', '11px')
        .text(`${hoveredZone.distanceKm} km`);
    } else {
      centerG
        .append('text')
        .attr('y', -14)
        .attr('fill', '#16a34a')
        .attr('font-size', '12px')
        .attr('font-weight', 'bold')
        .text('유산소 기초 (Z1+Z2)');

      centerG
        .append('text')
        .attr('y', 14)
        .attr('fill', '#1c1917')
        .attr('font-size', '24px')
        .attr('font-weight', '900')
        .text(`${polarizedRatio.lowPct}%`);

      centerG
        .append('text')
        .attr('y', 34)
        .attr('fill', '#78716c')
        .attr('font-size', '11px')
        .text('저강도 비율');
    }
  }, [intensityData, hoveredZone, polarizedRatio]);

  return (
    <section className={isNested ? "w-full text-stone-800 dark:text-stone-100 space-y-6" : "glass-panel rounded-2xl p-4 sm:p-6 border border-emerald-600/20 dark:border-stone-800 shadow-sm bg-white/95 dark:bg-stone-900/95 text-stone-800 dark:text-stone-100 space-y-6"}>
      {/* Dashboard Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-stone-200 dark:border-stone-800">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-xs">
              <TrendingUp className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span>주간 마일리지 추세 & 훈련 강도 분석</span>
              </h3>
              <p className="text-xs text-stone-600 dark:text-stone-400">
                훈련 부하 추세(10% 증량 룰)와 80:20 심박존 양극화 훈련 분포를 체계적으로 분석합니다.
              </p>
            </div>
          </div>
        </div>

        {/* Time range filter buttons */}
        <div className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-800 p-1 rounded-xl border border-stone-200 dark:border-stone-700 self-start sm:self-auto shadow-2xs">
          <button
            type="button"
            onClick={() => setTimeRange('4w')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '4w'
                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 4주
          </button>
          <button
            type="button"
            onClick={() => setTimeRange('8w')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '8w'
                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 8주
          </button>
          <button
            type="button"
            onClick={() => setTimeRange('12w')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '12w'
                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 12주
          </button>
          <button
            type="button"
            onClick={() => setTimeRange('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === 'all'
                ? 'bg-emerald-600 text-white font-bold shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            전체 기간
          </button>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 space-y-1 shadow-2xs">
          <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 flex items-center justify-between">
            <span>이번 주 훈련 거리</span>
            <Activity className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-stone-900 dark:text-white font-athletic">
            {currentWeekDistance} <span className="text-xs font-normal text-stone-500 dark:text-stone-400">km</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 font-medium">
            주간 계획 대비 진행 현황
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 space-y-1 shadow-2xs">
          <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 flex items-center justify-between">
            <span>4주 이동 평균 마일리지</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-800 dark:text-emerald-300 font-athletic">
            {rollingAvgDistance} <span className="text-xs font-normal text-stone-500 dark:text-stone-400">km/주</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 font-medium">
            만성 훈련 부하(Chronic Load)
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 space-y-1 shadow-2xs">
          <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 flex items-center justify-between">
            <span>주간 최고 마일리지 (Peak)</span>
            <Award className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-rose-900 dark:text-rose-300 font-athletic">
            {peakWeeklyDistance} <span className="text-xs font-normal text-stone-500 dark:text-stone-400">km</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 font-medium">
            기간 내 달성한 주간 최고 기록
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-800 space-y-1 shadow-2xs">
          <div className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 flex items-center justify-between">
            <span>80:20 양극화 훈련 비율</span>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-800 dark:text-emerald-300 font-athletic">
            {polarizedRatio.lowPct}% <span className="text-xs font-normal text-stone-500 dark:text-stone-400 font-medium">유산소</span>
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate" title={polarizedRatio.score}>
            상태: <strong className="text-stone-800 dark:text-stone-200 font-semibold">{polarizedRatio.score}</strong>
          </div>
        </div>
      </div>

      {/* Main Charts Grid: Mileage Trend → Weekly HR Zone & 80/20 Polarized → Distance Intensity Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Weekly Mileage Trend */}
        <div
          className={`${
            weeklyHrZoneAnalytics ? 'lg:col-span-12' : 'lg:col-span-7'
          } bg-white dark:bg-stone-850 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-2xs flex flex-col justify-between`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                주간 마일리지 추세 (Weekly Mileage Trend)
              </h4>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                <span className="text-stone-600 dark:text-stone-400 font-medium">주간 거리(km)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-rose-900 dark:bg-rose-400" />
                <span className="text-stone-600 dark:text-stone-400 font-medium">4주 이동평균</span>
              </div>
            </div>
          </div>

          {/* D3 Render Area */}
          <div className="relative w-full aspect-[16/8] min-h-[220px]">
            {displayedWeeklyData.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4">
                <p className="text-xs text-stone-500 dark:text-stone-400">등록된 훈련 세션 데이터가 없습니다.</p>
                <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-1">
                  가민 CSV 파일을 업로드하면 주간 마일리지 추세가 자동으로 분석 및 시각화됩니다.
                </p>
              </div>
            ) : (
              <svg ref={mileageChartRef} className="w-full h-full overflow-visible" />
            )}

            {/* Hover Tooltip Overlay */}
            {hoveredWeek && (
              <div className="absolute top-2 right-2 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md p-2.5 rounded-xl border border-emerald-400 dark:border-emerald-600 shadow-xl text-xs space-y-1 pointer-events-none animate-fadeIn z-10 min-w-[170px] text-stone-800 dark:text-stone-100">
                <div className="font-bold text-emerald-900 dark:text-emerald-300 border-b border-stone-200 dark:border-stone-800 pb-1 flex justify-between">
                  <span>{hoveredWeek.weekLabel}</span>
                  <span>{hoveredWeek.sessionCount}회</span>
                </div>
                <div className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span>주간 총 주행거리:</span>
                  <strong className="text-stone-900 dark:text-white font-athletic">{hoveredWeek.totalDistance} km</strong>
                </div>
                <div className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span>평균 페이스:</span>
                  <strong className="text-emerald-800 dark:text-emerald-300">{hoveredWeek.avgPaceFormatted}/km</strong>
                </div>
                <div className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span>4주 이동 평균:</span>
                  <strong className="text-rose-900 dark:text-rose-300 font-athletic">{hoveredWeek.movingAverage} km</strong>
                </div>
                {hoveredWeek.wowGrowthPct !== null && (
                  <div className="flex justify-between pt-0.5 border-t border-stone-200 dark:border-stone-800 text-[11px]">
                    <span className="text-stone-500 dark:text-stone-400">전주 대비 증감:</span>
                    <strong
                      className={
                        hoveredWeek.wowGrowthPct > 15
                          ? 'text-rose-900 dark:text-rose-400'
                          : hoveredWeek.wowGrowthPct >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-stone-600 dark:text-stone-400'
                      }
                    >
                      {hoveredWeek.wowGrowthPct > 0 ? `+${hoveredWeek.wowGrowthPct}%` : `${hoveredWeek.wowGrowthPct}%`}
                    </strong>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-2 pt-2 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between text-[11px] text-stone-600 dark:text-stone-400">
            <span className="flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
              <span>부상 예방 10% 원칙: 주간 마일리지는 전주 대비 최대 10% 내외로 점진적 증량을 권장합니다.</span>
            </span>
          </div>
        </div>

        {/* 새 카드: 주차별 심박존 누적 & 80/20 폴라라이즈드 (존 데이터 있는 주가 1주 이상일 때만 표시) */}
        {weeklyHrZoneAnalytics && (() => {
          const {
            weekEntries,
            lineRuns,
            recent4WeeksCount,
            recent4SessionsCount,
            recent4TotalSec,
            recent4LowPct,
            recent4HighPct,
            verdict,
          } = weeklyHrZoneAnalytics;

          const W = 760;
          const H = 205;
          const pad = { top: 18, right: 24, bottom: 30, left: 42 };
          const innerW = W - pad.left - pad.right;
          const innerH = H - pad.top - pad.bottom;

          const yToPx = (pct: number) => pad.top + ((100 - Math.max(0, Math.min(100, pct))) / 100) * innerH;
          const xToPx = (idx: number) => {
            if (weekEntries.length <= 1) return pad.left + innerW / 2;
            return pad.left + (idx / (weekEntries.length - 1)) * innerW;
          };

          const yTicks = [0, 20, 40, 60, 80, 100];
          const xLabelStep = weekEntries.length > 10 ? 2 : 1;
          const hoveredEntry =
            hoveredPolarizedIdx !== null && weekEntries[hoveredPolarizedIdx]?.hasData
              ? weekEntries[hoveredPolarizedIdx]
              : null;

          return (
            <div className="lg:col-span-12 bg-white dark:bg-stone-850 rounded-xl p-4 sm:p-5 border border-stone-200 dark:border-stone-800 shadow-2xs space-y-4">
              {/* Header & Summary Badge */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-stone-200 dark:border-stone-800">
                <div className="flex items-center gap-2 flex-wrap">
                  <Heart className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
                  <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                    주차별 심박존 누적 &amp; 80/20 폴라라이즈드
                  </h4>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${verdict.badgeClass}`}
                  >
                    {verdict.label}
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  TCX로 측정된 {recent4WeeksCount}주 · {recent4SessionsCount}세션 기준
                </span>
              </div>

              {/* ④ 최근 4주(측정 있는 주 기준) 합산 요약 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    최근 4주 저강도 (Z1+Z2)
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {recent4LowPct}%
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    최근 4주 중·고강도 (Z3~Z5)
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    {recent4HighPct}%
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 flex flex-col justify-between">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    폴라라이즈드 판정 (합산 {formatZoneDuration(recent4TotalSec)})
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${verdict.badgeClass}`}
                    >
                      {verdict.label}
                    </span>
                  </div>
                </div>
              </div>

              {/* ① ② 주차별 100% 스택 막대 */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-700 dark:text-stone-300">
                    주차별 심박존 100% 누적 분포
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-stone-500 dark:text-stone-400">
                    {HR_ZONE_KEYS.map((k, idx) => (
                      <span key={k} className="inline-flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: hrZoneDefs[idx]?.color }}
                        />
                        <span className="font-mono font-semibold text-stone-700 dark:text-stone-300">
                          Z{idx + 1}
                        </span>
                        <span>{HR_ZONE_SHORT_LABELS[idx]}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  {weekEntries.map((entry) => {
                    const { week, hasData, lowPct, highPct, adjustedPcts } = entry;
                    return (
                      <div
                        key={week.weekKey}
                        className="grid grid-cols-12 items-center gap-2 text-xs"
                      >
                        <span
                          className="col-span-2 sm:col-span-1 font-mono tabular-nums text-[11px] text-stone-600 dark:text-stone-400 whitespace-nowrap"
                          title={week.weekLabel}
                        >
                          {week.shortLabel}
                        </span>

                        <div className="col-span-6 sm:col-span-8">
                          {hasData ? (
                            <div className="w-full h-5 rounded-md overflow-hidden flex bg-stone-200 dark:bg-stone-800">
                              {HR_ZONE_KEYS.map((k, idx) => {
                                const sec = week.zoneSeconds[k];
                                const pct = adjustedPcts[idx];
                                if (sec <= 0 || pct <= 0) return null;
                                const exactPct = Math.round((sec / week.zoneTotalSeconds) * 100);
                                return (
                                  <div
                                    key={k}
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: hrZoneDefs[idx]?.color,
                                    }}
                                    title={`${week.weekLabel} · Z${idx + 1} ${HR_ZONE_SHORT_LABELS[idx]}: ${formatZoneDuration(sec)} (${exactPct}%)`}
                                    className="h-full shrink-0"
                                  />
                                );
                              })}
                            </div>
                          ) : (
                            <div
                              title="이 주는 심박존(TCX) 데이터가 없습니다"
                              className="w-full h-5 rounded-md border border-dashed border-stone-300 dark:border-stone-700 flex items-center justify-center bg-[repeating-linear-gradient(-45deg,#e7e5e4_0px,#e7e5e4_4px,#f5f5f4_4px,#f5f5f4_8px)] dark:bg-[repeating-linear-gradient(-45deg,#292524_0px,#292524_4px,#1c1917_4px,#1c1917_8px)]"
                            >
                              <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400 px-1.5 rounded bg-white/75 dark:bg-stone-900/75">
                                미측정
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="col-span-4 sm:col-span-3 text-right font-mono tabular-nums text-[10px] sm:text-[11px] whitespace-nowrap">
                          {hasData ? (
                            <span title={`총 측정 ${formatZoneDuration(week.zoneTotalSeconds)} (${week.zoneSessionCount}세션)`}>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                저 {lowPct}%
                              </span>
                              <span className="text-stone-300 dark:text-stone-600 mx-1">/</span>
                              <span className="font-semibold text-rose-700 dark:text-rose-400">
                                중고 {highPct}%
                              </span>
                            </span>
                          ) : (
                            <span
                              className="text-stone-400 dark:text-stone-500"
                              title="이 주는 심박존(TCX) 데이터가 없습니다"
                            >
                              미측정
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ③ 80/20 폴라라이즈드 꺾은선 트렌드 */}
              <div className="rounded-lg bg-stone-50/70 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-700 dark:text-stone-300">
                    주차별 80/20 비율 추이
                  </span>
                  {hoveredEntry ? (
                    <span className="font-mono tabular-nums text-stone-700 dark:text-stone-200">
                      {hoveredEntry.week.weekLabel} · 저강도{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {hoveredEntry.lowPct}%
                      </strong>{' '}
                      / 중·고강도{' '}
                      <strong className="text-rose-700 dark:text-rose-400">
                        {hoveredEntry.highPct}%
                      </strong>{' '}
                      ({formatZoneDuration(hoveredEntry.week.zoneTotalSeconds)})
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 text-[10px] text-stone-500 dark:text-stone-400">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
                        저강도(Z1+Z2)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-0.5 bg-rose-600 inline-block" />
                        중·고강도(Z3~Z5)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 border-t border-dashed border-emerald-600 inline-block" />
                        80% 기준선
                      </span>
                    </div>
                  )}
                </div>

                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="w-full h-44 sm:h-52 overflow-visible"
                  role="img"
                  aria-label="주차별 저강도 및 중·고강도 80/20 폴라라이즈드 추이 차트"
                >
                  {/* Y축 격자 및 80% 기준 점선 */}
                  {yTicks.map((tick) => {
                    const y = yToPx(tick);
                    const isRef80 = tick === 80;
                    return (
                      <g key={tick}>
                        <line
                          x1={pad.left}
                          x2={W - pad.right}
                          y1={y}
                          y2={y}
                          stroke={isRef80 ? '#059669' : '#d6d3d1'}
                          strokeWidth={isRef80 ? 1.4 : 0.8}
                          strokeDasharray={isRef80 ? '5 3' : '2 3'}
                          strokeOpacity={isRef80 ? 0.85 : 0.65}
                        />
                        <text
                          x={pad.left - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          className="fill-stone-500 dark:fill-stone-400 font-mono"
                        >
                          {tick}%
                        </text>
                      </g>
                    );
                  })}

                  <text
                    x={W - pad.right - 4}
                    y={yToPx(80) - 4}
                    textAnchor="end"
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#047857"
                  >
                    80% 기준
                  </text>

                  {/* 연속 측정 구간별 꺾은선 (미측정 주에서는 선을 잇지 않음) */}
                  {lineRuns.map((run, rIdx) => {
                    if (run.length < 2) return null;
                    const lowPts = run
                      .map((e) => `${xToPx(e.idx).toFixed(1)},${yToPx(e.lowPct).toFixed(1)}`)
                      .join(' ');
                    const highPts = run
                      .map((e) => `${xToPx(e.idx).toFixed(1)},${yToPx(e.highPct).toFixed(1)}`)
                      .join(' ');
                    return (
                      <g key={`run_${rIdx}`}>
                        <polyline
                          fill="none"
                          stroke="#059669"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={lowPts}
                        />
                        <polyline
                          fill="none"
                          stroke="#e11d48"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={highPts}
                        />
                      </g>
                    );
                  })}

                  {/* 측정 있는 주만 점 표시 · 모든 주 X축 라벨 표시 */}
                  {weekEntries.map((entry) => {
                    const cx = xToPx(entry.idx);
                    const showLabel =
                      entry.idx === 0 ||
                      entry.idx === weekEntries.length - 1 ||
                      entry.idx % xLabelStep === 0;
                    const isHov = hoveredPolarizedIdx === entry.idx;

                    return (
                      <g
                        key={entry.week.weekKey}
                        className={entry.hasData ? 'cursor-pointer' : undefined}
                        onMouseEnter={() => {
                          if (entry.hasData) setHoveredPolarizedIdx(entry.idx);
                        }}
                        onMouseLeave={() => setHoveredPolarizedIdx(null)}
                      >
                        {entry.hasData && (
                          <>
                            <circle
                              cx={cx}
                              cy={yToPx(entry.lowPct)}
                              r={isHov ? 5.5 : 4}
                              fill="#059669"
                              stroke="#ffffff"
                              strokeWidth={1.8}
                            >
                              <title>
                                {`${entry.week.weekLabel} · 저강도(Z1+Z2) ${entry.lowPct}%`}
                              </title>
                            </circle>
                            <circle
                              cx={cx}
                              cy={yToPx(entry.highPct)}
                              r={isHov ? 5.5 : 4}
                              fill="#e11d48"
                              stroke="#ffffff"
                              strokeWidth={1.8}
                            >
                              <title>
                                {`${entry.week.weekLabel} · 중·고강도(Z3~Z5) ${entry.highPct}%`}
                              </title>
                            </circle>
                          </>
                        )}
                        {showLabel && (
                          <text
                            x={cx}
                            y={H - 8}
                            textAnchor="middle"
                            fontSize="10"
                            className="fill-stone-500 dark:fill-stone-400 font-mono"
                          >
                            {entry.week.shortLabel}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          );
        })()}

        {/* Right / Bottom Chart: Training Intensity Distribution (기존 거리 기준 강도 카드 유지) */}
        <div
          className={`${
            weeklyHrZoneAnalytics ? 'lg:col-span-12' : 'lg:col-span-5'
          } bg-white dark:bg-stone-850 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-2xs flex flex-col justify-between`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                <span>심박존 훈련강도 분포</span>
              </h4>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 font-semibold">
              폴라라이즈드
            </span>
          </div>

          <div className="text-[11px] text-stone-600 dark:text-stone-400 mb-2 flex items-center justify-between pb-1 border-b border-stone-200 dark:border-stone-800">
            <span>
              {timeRange === '4w'
                ? '최근 4주간'
                : timeRange === '8w'
                ? '최근 8주간'
                : timeRange === '12w'
                ? '최근 12주간'
                : '전체 기간'}{' '}
              누적 훈련 거리: <strong className="text-emerald-800 dark:text-emerald-300 font-bold">{totalIntensityDist} km</strong>
            </span>
          </div>

          {/* D3 Donut Chart & Legend */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center my-auto">
            {/* Donut SVG (5 cols) */}
            <div className="sm:col-span-6 flex items-center justify-center relative min-h-[190px]">
              <svg ref={intensityChartRef} className="w-[190px] h-[190px] overflow-visible" />
            </div>

            {/* Intensity Zones Breakdown Legend (7 cols) */}
            <div className="sm:col-span-6 space-y-1.5 text-xs">
              {intensityData.map((z) => (
                <div
                  key={z.zone}
                  onMouseEnter={() => setHoveredZone(z)}
                  onMouseLeave={() => setHoveredZone(null)}
                  className={`p-1.5 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                    hoveredZone?.zone === z.zone
                      ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500 scale-[1.02] shadow-2xs'
                      : 'bg-stone-50 dark:bg-stone-900 border-stone-200 dark:border-stone-800 hover:border-emerald-300 dark:hover:border-emerald-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: z.color }}
                    />
                    <div className="leading-tight">
                      <div className="font-bold text-stone-900 dark:text-white text-[11px]">
                        Z{z.zone} {z.nameKo.split(' ')[0]}
                      </div>
                      <div className="text-[9px] text-stone-500 dark:text-stone-400">{z.name}</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-extrabold text-stone-900 dark:text-white font-athletic text-xs">
                      {z.percentage}%
                    </span>
                    <div className="text-[9px] text-stone-500 dark:text-stone-400 font-mono">{z.distanceKm}km</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Polarized Coaching Feedback Footer */}
          <div className="mt-3 p-2.5 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs flex items-start gap-2 shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <span className="font-bold text-stone-900 dark:text-white">코칭 평가: </span>
              <span className="text-stone-700 dark:text-stone-300">{polarizedRatio.feedback}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
