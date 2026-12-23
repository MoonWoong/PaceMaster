import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import {
  TrendingUp,
  Activity,
  Zap,
  ShieldCheck,
  Award,
  BarChart3,
  Heart,
} from 'lucide-react';
import { HrZoneSeconds, TrainingSession } from '../types';
import { calculateHeartRateZones, HeartRateZone } from '../lib/vdot';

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

interface MonthlyDataPoint {
  monthKey: string;
  monthLabel: string;
  shortLabel: string;
  totalDistance: number;
  sessionCount: number;
  avgPaceFormatted: string;
  momGrowthPct: number | null;
}

type MileageChartView = '4w' | '12w' | 'monthly';

export const TrainingAnalyticsDashboard: React.FC<TrainingAnalyticsDashboardProps> = ({
  sessions,
  maxHr = 190,
  thresholdHr = 172,
  isNested = false,
}) => {
  const [timeRange, setTimeRange] = useState<'4w' | '8w' | '12w' | 'all'>('4w');
  const [mileageView, setMileageView] = useState<MileageChartView>('4w');
  const [hoveredWeek, setHoveredWeek] = useState<WeeklyDataPoint | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<MonthlyDataPoint | null>(null);
  const [hoveredPolarizedIdx, setHoveredPolarizedIdx] = useState<number | null>(null);

  // SVG Ref
  const mileageChartRef = useRef<SVGSVGElement | null>(null);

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

  // Filter weekly data based on timeRange (KPI cards & 80/20 chart)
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

  // Independent data for the Mileage Trend card (follows card-internal 4w / 12w / monthly toggle)
  const mileageWeeklyData = useMemo(() => {
    if (allWeeklyData.length === 0) return [];
    if (mileageView === '12w') {
      return allWeeklyData.slice(-12);
    }
    return allWeeklyData.slice(-4);
  }, [allWeeklyData, mileageView]);

  const mileageMonthlyData = useMemo<MonthlyDataPoint[]>(() => {
    if (!sessions || sessions.length === 0) return [];

    const now = new Date();
    let maxYm = now.getFullYear() * 12 + now.getMonth();
    const monthSessionsMap: Record<string, TrainingSession[]> = {};

    sessions.forEach((s) => {
      if (!s.date) return;
      const m = s.date.trim().match(/^(\d{4})-(\d{2})/);
      if (!m) return;
      const y = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10) - 1;
      const ym = y * 12 + mo;
      if (ym > maxYm) maxYm = ym;
      const key = `${m[1]}-${m[2]}`;
      if (!monthSessionsMap[key]) monthSessionsMap[key] = [];
      monthSessionsMap[key].push(s);
    });

    // Build 7 months so the 6 displayed months each know their previous-month MoM delta
    const rawMonths: {
      year: number;
      month: number; // 1-12
      monthKey: string;
      totalDistance: number;
      sessionCount: number;
      avgPaceFormatted: string;
    }[] = [];

    for (let offset = 6; offset >= 0; offset--) {
      const ym = maxYm - offset;
      const year = Math.floor(ym / 12);
      const month = (ym % 12) + 1;
      const monthKey = `${year}-${String(month).padStart(2, '0')}`;
      const list = monthSessionsMap[monthKey] || [];

      const totalDistance =
        Math.round(list.reduce((acc, s) => acc + (s.totalDistanceKm || 0), 0) * 10) / 10;

      let totalPaceSec = 0;
      let paceDist = 0;
      list.forEach((s) => {
        if (s.avgPace && s.totalDistanceKm > 0) {
          const parts = s.avgPace.split("'");
          const min = parseInt(parts[0], 10);
          const sec = parseInt(parts[1]?.replace('"', '') || '0', 10);
          if (!isNaN(min) && !isNaN(sec)) {
            totalPaceSec += (min * 60 + sec) * s.totalDistanceKm;
            paceDist += s.totalDistanceKm;
          }
        }
      });

      let avgPaceFormatted = "-'--\"";
      if (paceDist > 0) {
        const avgSec = Math.round(totalPaceSec / paceDist);
        avgPaceFormatted = `${Math.floor(avgSec / 60)}'${String(avgSec % 60).padStart(2, '0')}"`;
      }

      rawMonths.push({
        year,
        month,
        monthKey,
        totalDistance,
        sessionCount: list.length,
        avgPaceFormatted,
      });
    }

    const sixMonths = rawMonths.slice(1);
    const spansYears = sixMonths.length > 1 && sixMonths[0].year !== sixMonths[sixMonths.length - 1].year;

    return sixMonths.map((item, idx) => {
      const prev = rawMonths[idx];
      let momGrowthPct: number | null = null;
      if (prev && prev.totalDistance > 0) {
        momGrowthPct = Math.round(((item.totalDistance - prev.totalDistance) / prev.totalDistance) * 100);
      }
      const shortLabel =
        spansYears && (idx === 0 || item.month === 1)
          ? `${String(item.year).slice(2)}.${item.month}월`
          : `${item.month}월`;

      return {
        monthKey: item.monthKey,
        monthLabel: `${item.year}년 ${item.month}월`,
        shortLabel,
        totalDistance: item.totalDistance,
        sessionCount: item.sessionCount,
        avgPaceFormatted: item.avgPaceFormatted,
        momGrowthPct,
      };
    });
  }, [sessions]);

  // 주차별 80/20 비율 추이 데이터 (timeRange 연동)
  const weeklyHrZoneAnalytics = useMemo(() => {
    const measuredWeeks = displayedWeeklyData.filter((w) => w.zoneTotalSeconds > 0);
    if (measuredWeeks.length === 0) return null;

    const measuredSessionsCount = measuredWeeks.reduce(
      (sum, w) => sum + w.zoneSessionCount,
      0
    );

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
      measuredWeeksCount: measuredWeeks.length,
      measuredSessionsCount,
    };
  }, [displayedWeeklyData]);

  // 2. Polarized 80:20 KPI metric (Zone 1 + Zone 2 = Low, Zone 3 = Medium, Zone 4 + 5 = High)
  const polarizedRatio = useMemo(() => {
    const hrZones: HeartRateZone[] = calculateHeartRateZones(maxHr, thresholdHr);
    const zoneDistMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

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

    const matchZone = (hr: number): number => {
      let matchedZone = 2;
      for (const z of hrZones) {
        if (hr >= z.minHr && hr <= z.maxHr) {
          matchedZone = z.zone;
          break;
        }
      }
      if (hr > hrZones[4]?.maxHr) matchedZone = 5;
      if (hr < hrZones[0]?.minHr) matchedZone = 1;
      return matchedZone;
    };

    activeSessions.forEach((s) => {
      if (s.laps && s.laps.length > 0) {
        s.laps.forEach((lap) => {
          const hr = lap.avgHr || s.avgHr;
          const lapDist = lap.distanceKm || s.totalDistanceKm / s.laps!.length;
          zoneDistMap[matchZone(hr)] += lapDist;
        });
      } else {
        zoneDistMap[matchZone(s.avgHr)] += s.totalDistanceKm;
      }
    });

    const round1 = (val: number) => Math.round(val * 10) / 10;
    const lowDist = round1(zoneDistMap[1]) + round1(zoneDistMap[2]);
    const medDist = round1(zoneDistMap[3]);
    const highDist = round1(zoneDistMap[4]) + round1(zoneDistMap[5]);
    const total = lowDist + medDist + highDist;

    if (total === 0) return { lowPct: 80, score: '양호' };

    const lowPct = Math.round((lowDist / total) * 100);
    const medPct = Math.round((medDist / total) * 100);

    let score = '이상적 (80:20)';
    if (lowPct < 65) {
      score = '고강도 과다 (부상 위험)';
    } else if (medPct > 25) {
      score = 'Zone 3(블랙홀) 주의';
    }

    return { lowPct, score };
  }, [sessions, maxHr, thresholdHr, displayedWeeklyData]);

  // Overall KPI metrics
  const currentWeekDistance = displayedWeeklyData[displayedWeeklyData.length - 1]?.totalDistance || 0;
  const rollingAvgDistance = displayedWeeklyData[displayedWeeklyData.length - 1]?.movingAverage || 0;
  const peakWeeklyDistance = Math.max(0, ...displayedWeeklyData.map((d) => d.totalDistance));

  // --------------------------------------------------------------------------
  // D3 Chart 1: Mileage Trend Bar & Moving Average Chart (independent 4w / 12w / monthly)
  // --------------------------------------------------------------------------
  useEffect(() => {
    const svgEl = mileageChartRef.current;
    if (!svgEl) return;

    const isMonthly = mileageView === 'monthly';
    const hasData = isMonthly ? mileageMonthlyData.length > 0 : mileageWeeklyData.length > 0;
    d3.select(svgEl).selectAll('*').remove();
    if (!hasData) return;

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

    if (isMonthly) {
      const xScale = d3
        .scaleBand()
        .domain(mileageMonthlyData.map((d) => d.monthKey))
        .range([0, innerWidth])
        .padding(0.35);

      const peakMonthly = Math.max(0, ...mileageMonthlyData.map((d) => d.totalDistance));
      const maxDist = Math.max(peakMonthly * 1.2, 60);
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

      // Monthly Bars (no 4-week moving average line in monthly view)
      g.selectAll('.bar')
        .data(mileageMonthlyData)
        .enter()
        .append('rect')
        .attr('class', 'bar')
        .attr('x', (d) => xScale(d.monthKey) || 0)
        .attr('y', (d) => yScale(d.totalDistance))
        .attr('width', xScale.bandwidth())
        .attr('height', (d) => innerHeight - yScale(d.totalDistance))
        .attr('fill', 'url(#mileageBarGradient)')
        .attr('rx', 5)
        .attr('ry', 5)
        .attr('stroke', 'rgba(22, 163, 74, 0.5)')
        .attr('stroke-width', 1)
        .style('cursor', 'pointer')
        .on('mouseenter', (event, d) => {
          setHoveredMonth(d);
          d3.select(event.currentTarget as any).attr('fill', '#22c55e').attr('stroke', '#16a34a');
        })
        .on('mouseleave', (event) => {
          setHoveredMonth(null);
          d3.select(event.currentTarget as any).attr('fill', 'url(#mileageBarGradient)').attr('stroke', 'rgba(22, 163, 74, 0.5)');
        });

      // Value labels above bars
      g.selectAll('.month-val')
        .data(mileageMonthlyData)
        .enter()
        .append('text')
        .attr('x', (d) => (xScale(d.monthKey) || 0) + xScale.bandwidth() / 2)
        .attr('y', (d) => yScale(d.totalDistance) - 6)
        .attr('text-anchor', 'middle')
        .attr('fill', '#57534e')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .text((d) => (d.totalDistance > 0 ? `${d.totalDistance}` : ''));

      // X-Axis (Months)
      const xAxis = d3
        .axisBottom(xScale)
        .tickFormat((d) => {
          const item = mileageMonthlyData.find((m) => m.monthKey === d);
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

      // Y-Axis
      const yAxis = d3.axisLeft(yScale).ticks(5).tickFormat((d) => `${d}k`);
      const yAxisG = g.append('g').call(yAxis);
      yAxisG.select('.domain').remove();
      yAxisG.selectAll('.tick line').remove();
      yAxisG.selectAll('.tick text').attr('fill', '#78716c').attr('font-size', '11px');
      return;
    }

    // Weekly View ('4w' or '12w')
    const xScale = d3
      .scaleBand()
      .domain(mileageWeeklyData.map((d) => d.weekKey))
      .range([0, innerWidth])
      .padding(mileageView === '12w' ? 0.28 : 0.35);

    const chartPeak = Math.max(
      0,
      ...mileageWeeklyData.map((d) => Math.max(d.totalDistance, d.movingAverage))
    );
    const maxDist = Math.max(chartPeak * 1.2, 40);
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
      .data(mileageWeeklyData)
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
      .datum(mileageWeeklyData)
      .attr('fill', 'url(#mileageAreaGradient)')
      .attr('d', areaGen);

    // Line: 4-week Moving Average Trend Line
    const lineGen = d3
      .line<WeeklyDataPoint>()
      .x((d) => (xScale(d.weekKey) || 0) + xScale.bandwidth() / 2)
      .y((d) => yScale(d.movingAverage))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(mileageWeeklyData)
      .attr('fill', 'none')
      .attr('stroke', '#881337')
      .attr('stroke-width', 2.5)
      .attr('d', lineGen);

    // Dots on trend line
    g.selectAll('.dot')
      .data(mileageWeeklyData)
      .enter()
      .append('circle')
      .attr('class', 'dot')
      .attr('cx', (d) => (xScale(d.weekKey) || 0) + xScale.bandwidth() / 2)
      .attr('cy', (d) => yScale(d.movingAverage))
      .attr('r', mileageView === '12w' ? 3 : 3.5)
      .attr('fill', '#881337')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2);

    // X-Axis (Dates — compress labels on 12-week view to prevent overlap)
    const compressLabels = mileageWeeklyData.length > 8;
    const xAxis = d3
      .axisBottom(xScale)
      .tickFormat((d, idx) => {
        if (compressLabels && idx !== 0 && idx !== mileageWeeklyData.length - 1 && idx % 2 !== 0) {
          return '';
        }
        const item = mileageWeeklyData.find((w) => w.weekKey === d);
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
      .attr('font-size', compressLabels ? '10px' : '11px')
      .attr('dy', '1em');

    // Y-Axis (Distance km)
    const yAxis = d3.axisLeft(yScale).ticks(5).tickFormat((d) => `${d}k`);
    const yAxisG = g.append('g').call(yAxis);
    yAxisG.select('.domain').remove();
    yAxisG.selectAll('.tick line').remove();
    yAxisG.selectAll('.tick text').attr('fill', '#78716c').attr('font-size', '11px');

  }, [mileageView, mileageWeeklyData, mileageMonthlyData]);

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
              <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span>주간 마일리지 추세 & 훈련 강도 분석</span>
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400">
                훈련 부하 추세(10% 증량 룰)와 80:20 심박존 양극화 훈련 분포를 체계적으로 분석합니다.
              </p>
            </div>
          </div>
        </div>

        {/* Time range filter buttons (syncs chart view automatically) */}
        <div className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-800 p-1 rounded-xl border border-stone-200 dark:border-stone-700 self-start sm:self-auto shadow-2xs">
          <button
            type="button"
            onClick={() => {
              setTimeRange('4w');
              setMileageView('4w');
              setHoveredWeek(null);
              setHoveredMonth(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '4w'
                ? 'bg-emerald-700 text-white font-bold shadow-xs'
                : 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 4주
          </button>
          <button
            type="button"
            onClick={() => {
              setTimeRange('8w');
              setMileageView('12w');
              setHoveredWeek(null);
              setHoveredMonth(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '8w'
                ? 'bg-emerald-700 text-white font-bold shadow-xs'
                : 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 8주
          </button>
          <button
            type="button"
            onClick={() => {
              setTimeRange('12w');
              setMileageView('12w');
              setHoveredWeek(null);
              setHoveredMonth(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === '12w'
                ? 'bg-emerald-700 text-white font-bold shadow-xs'
                : 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            최근 12주
          </button>
          <button
            type="button"
            onClick={() => {
              setTimeRange('all');
              setMileageView('monthly');
              setHoveredWeek(null);
              setHoveredMonth(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              timeRange === 'all'
                ? 'bg-emerald-700 text-white font-bold shadow-xs'
                : 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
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

      {/* Main Charts Stack: Mileage Trend → Weekly 80/20 Polarized Trend */}
      <div className="space-y-5">
        {/* Weekly Mileage Trend */}
        <div className="bg-white dark:bg-stone-850 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-2xs flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                주간 마일리지 추세 (Weekly Mileage Trend)
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {/* Card-local 4주 / 12주 / 월간 toggle (independent of outer timeRange) */}
              <div className="inline-flex items-center gap-0.5 bg-stone-100 dark:bg-stone-800 p-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
                {(
                  [
                    { id: '4w', label: '4주' },
                    { id: '12w', label: '12주' },
                    { id: 'monthly', label: '월간' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setMileageView(opt.id);
                      setHoveredWeek(null);
                      setHoveredMonth(null);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                      mileageView === opt.id
                        ? 'bg-emerald-700 text-white font-bold shadow-2xs'
                        : 'text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                  <span className="text-stone-600 dark:text-stone-400 font-medium">
                    {mileageView === 'monthly' ? '월간 거리(km)' : '주간 거리(km)'}
                  </span>
                </div>
                {mileageView !== 'monthly' && (
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-rose-900 dark:bg-rose-400" />
                    <span className="text-stone-600 dark:text-stone-400 font-medium">4주 이동평균</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* D3 Render Area */}
          <div className="relative w-full aspect-[16/8] min-h-[220px]">
            {(mileageView === 'monthly' ? mileageMonthlyData.length === 0 : mileageWeeklyData.length === 0) ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4">
                <p className="text-xs text-stone-500 dark:text-stone-400">등록된 훈련 세션 데이터가 없습니다.</p>
                <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-1">
                  TCX 파일을 업로드하면 마일리지 추세가 자동으로 분석 및 시각화됩니다.
                </p>
              </div>
            ) : (
              <svg ref={mileageChartRef} className="w-full h-full overflow-visible" />
            )}

            {/* Hover Tooltip Overlay (Weekly) */}
            {mileageView !== 'monthly' && hoveredWeek && (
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

            {/* Hover Tooltip Overlay (Monthly) */}
            {mileageView === 'monthly' && hoveredMonth && (
              <div className="absolute top-2 right-2 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md p-2.5 rounded-xl border border-emerald-400 dark:border-emerald-600 shadow-xl text-xs space-y-1 pointer-events-none animate-fadeIn z-10 min-w-[170px] text-stone-800 dark:text-stone-100">
                <div className="font-bold text-emerald-900 dark:text-emerald-300 border-b border-stone-200 dark:border-stone-800 pb-1 flex justify-between">
                  <span>{hoveredMonth.monthLabel}</span>
                  <span>{hoveredMonth.sessionCount}회</span>
                </div>
                <div className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span>월간 총 주행거리:</span>
                  <strong className="text-stone-900 dark:text-white font-athletic">{hoveredMonth.totalDistance} km</strong>
                </div>
                <div className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span>평균 페이스:</span>
                  <strong className="text-emerald-800 dark:text-emerald-300">{hoveredMonth.avgPaceFormatted}/km</strong>
                </div>
                {hoveredMonth.momGrowthPct !== null && (
                  <div className="flex justify-between pt-0.5 border-t border-stone-200 dark:border-stone-800 text-[11px]">
                    <span className="text-stone-500 dark:text-stone-400">전월 대비 증감:</span>
                    <strong
                      className={
                        hoveredMonth.momGrowthPct >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-stone-600 dark:text-stone-400'
                      }
                    >
                      {hoveredMonth.momGrowthPct > 0 ? `+${hoveredMonth.momGrowthPct}%` : `${hoveredMonth.momGrowthPct}%`}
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

        {/* 주차별 80/20 비율 추이 (존 데이터 있는 주가 1주 이상일 때만 표시) */}
        {weeklyHrZoneAnalytics && (() => {
          const {
            weekEntries,
            lineRuns,
            measuredWeeksCount,
            measuredSessionsCount,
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
            <div className="bg-white dark:bg-stone-850 rounded-xl p-4 border border-stone-200 dark:border-stone-800 shadow-2xs space-y-3">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-stone-200 dark:border-stone-800">
                <div className="flex items-center gap-2">
                  <Heart className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
                  <h4 className="text-xs sm:text-sm font-bold text-stone-900 dark:text-white">
                    주차별 80/20 비율 추이
                  </h4>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  TCX로 측정된 {measuredWeeksCount}주 · {measuredSessionsCount}세션 기준
                </span>
              </div>

              {/* 80/20 폴라라이즈드 꺾은선 트렌드 */}
              <div className="rounded-lg bg-stone-50/70 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] min-h-[18px]">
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
      </div>
    </section>
  );
};
