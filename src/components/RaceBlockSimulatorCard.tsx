import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarRange,
  TrendingUp,
  Target,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Trophy,
} from 'lucide-react';
import {
  ComprehensiveTrainingPlan,
  RegisteredRace,
  RunningGoals,
  RunningRecords,
  TrainingSession,
} from '../types';
import {
  buildRaceBlockSimulation,
  formatDurationKo,
  RaceBlockSimulation,
  RaceBlockKey,
  RACE_BLOCK_META,
  RaceSimScenario,
  SimulatorBlockSummary,
} from '../lib/raceBlockSimulator';
import { calculateDDay } from '../lib/marathonData';
import { useTheme } from '../lib/themeContext';
import { formatVdot } from '../lib/vdot';

interface RaceBlockSimulatorCardProps {
  races: RegisteredRace[];
  goals: RunningGoals;
  records: RunningRecords;
  currentVdot: number;
  sessions: TrainingSession[];
  savedPlan: ComprehensiveTrainingPlan | null;
}

const BLOCK_ORDER: RaceBlockKey[] = ['base', 'build', 'peak', 'taper'];

function formatMmDd(ymd: string): string {
  if (!ymd) return '';
  const [, m, d] = ymd.split('-');
  return `${Number(m)}.${d}`;
}

function formatInteger(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}

const SERIES_COLORS: Record<
  'standard' | 'volume' | 'safe' | 'plan',
  { light: string; dark: string; label: string }
> = {
  standard: { light: '#047857', dark: '#34d399', label: '표준 · 균형' },
  volume: { light: '#be123c', dark: '#fb7185', label: '볼륨 강화' },
  safe: { light: '#0369a1', dark: '#38bdf8', label: '안전 · 회복 우선' },
  plan: { light: '#57534e', dark: '#a8a29e', label: '저장된 플랜' },
};

/** 주간 km 추이 SVG 라인 차트 (컨테이너 실제 폭에 맞춰 글자 크기 고정) */
const WeeklyBlockChart: React.FC<{ simulation: RaceBlockSimulation }> = ({ simulation }) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setWidth(Math.max(300, Math.round(w)));
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const weeks = simulation.scenarios[0]?.weeklyKm || [];
  const n = weeks.length;
  const height = width < 480 ? 230 : 270;
  const padL = 34;
  const padR = 10;
  const padT = 28;
  const padB = 26;
  const plotW = Math.max(10, width - padL - padR);
  const plotH = Math.max(10, height - padT - padB);
  const step = n > 0 ? plotW / n : plotW;

  const maxKm = useMemo(() => {
    let max = 0;
    simulation.scenarios.forEach((s) => s.weeklyKm.forEach((w) => (max = Math.max(max, w.km))));
    simulation.planReference?.weeklyKm.forEach((w) => (max = Math.max(max, w.km)));
    return max;
  }, [simulation]);

  const niceMax = Math.max(20, Math.ceil((maxKm * 1.08) / 10) * 10);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));

  const xOf = (idx: number) => padL + step * (idx + 0.5);
  const yOf = (km: number) => padT + plotH * (1 - km / niceMax);

  const gridColor = isDark ? '#3f3f46' : '#e7e5e4';
  const axisText = isDark ? '#a8a29e' : '#78716c';

  // Block bands (from standard scenario weeks; all scenarios share the same block layout)
  const bands = useMemo(() => {
    const result: { block: RaceBlockKey; startIdx: number; endIdx: number }[] = [];
    weeks.forEach((w, idx) => {
      const last = result[result.length - 1];
      if (last && last.block === w.block) last.endIdx = idx;
      else result.push({ block: w.block, startIdx: idx, endIdx: idx });
    });
    return result;
  }, [weeks]);

  const buildPoints = (list: { km: number }[]) =>
    list.map((w, idx) => `${xOf(idx).toFixed(1)},${yOf(w.km).toFixed(1)}`).join(' ');

  const xLabelIdx: number[] = n > 0 ? (width < 420 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1]) : [];

  return (
    <div ref={containerRef} className="w-full">
      <svg
        role="img"
        aria-label="베이스·빌드업·피크·테이퍼링 주간 km 추이 시나리오 비교 차트"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block w-full select-none"
      >
        {/* Block bands */}
        {bands.map((b) => {
          const meta = RACE_BLOCK_META[b.block];
          const x0 = padL + step * b.startIdx;
          const wBand = step * (b.endIdx - b.startIdx + 1);
          return (
            <g key={`band_${b.block}_${b.startIdx}`}>
              <rect
                x={x0}
                y={padT}
                width={wBand}
                height={plotH}
                fill={meta.bandColor}
              />
              {b.startIdx > 0 && (
                <line
                  x1={x0}
                  x2={x0}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={gridColor}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}
              {wBand >= 42 ? (
                <text
                  x={x0 + wBand / 2}
                  y={padT - 11}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={800}
                  fill={meta.color}
                >
                  {meta.label}
                </text>
              ) : wBand >= 20 ? (
                <text
                  x={x0 + wBand / 2}
                  y={padT - 11}
                  textAnchor="middle"
                  fontSize={8.5}
                  fontWeight={800}
                  fill={meta.color}
                >
                  {meta.shortLabel}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Y grid + labels */}
        {yTicks.map((tick) => (
          <g key={`tick_${tick}`}>
            <line
              x1={padL}
              x2={padL + plotW}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke={gridColor}
              strokeWidth={1}
            />
            <text
              x={padL - 5}
              y={yOf(tick) + 3}
              textAnchor="end"
              fontSize={9.5}
              fill={axisText}
            >
              {tick}
            </text>
          </g>
        ))}
        <text x={padL - 5} y={padT - 11} textAnchor="end" fontSize={9} fill={axisText} fontWeight={700}>
          km
        </text>

        {/* X labels */}
        {xLabelIdx.map((idx) => {
          const isLast = idx === n - 1;
          const anchor = idx === 0 ? 'start' : isLast ? 'end' : 'middle';
          const x = idx === 0 ? padL + 2 : isLast ? padL + plotW - 2 : xOf(idx);
          return (
            <text
              key={`xlab_${idx}`}
              x={x}
              y={height - 8}
              textAnchor={anchor}
              fontSize={9.5}
              fill={axisText}
            >
              {isLast ? `대회일 ${formatMmDd(simulation.raceDate)}` : formatMmDd(weeks[idx]?.startDate || '')}
            </text>
          );
        })}

        {/* Saved plan reference (dashed) */}
        {simulation.planReference && simulation.planReference.weeklyKm.length === n && (
          <polyline
            points={buildPoints(simulation.planReference.weeklyKm)}
            fill="none"
            stroke={isDark ? SERIES_COLORS.plan.dark : SERIES_COLORS.plan.light}
            strokeWidth={1.8}
            strokeDasharray="5 4"
            strokeLinejoin="round"
            strokeLinecap="round"
            opacity={0.9}
          />
        )}

        {/* Scenario lines */}
        {simulation.scenarios.map((s) => (
          <g key={`series_${s.id}`}>
            <polyline
              points={buildPoints(s.weeklyKm)}
              fill="none"
              stroke={isDark ? SERIES_COLORS[s.id].dark : SERIES_COLORS[s.id].light}
              strokeWidth={s.id === 'standard' ? 2.6 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={s.id === 'standard' ? 1 : 0.9}
            />
            {s.weeklyKm.length > 0 && (
              <circle
                cx={xOf(n - 1)}
                cy={yOf(s.weeklyKm[n - 1].km)}
                r={3}
                fill={isDark ? SERIES_COLORS[s.id].dark : SERIES_COLORS[s.id].light}
                stroke={isDark ? '#111827' : '#ffffff'}
                strokeWidth={1.2}
              />
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

/** 블록별 평균 km 칩 4개 */
const BlockChips: React.FC<{ blocks: SimulatorBlockSummary[] }> = ({ blocks }) => {
  const byBlock = new Map<RaceBlockKey, SimulatorBlockSummary>();
  blocks.forEach((b) => byBlock.set(b.block, b));
  return (
    <div className="grid grid-cols-4 gap-1">
      {BLOCK_ORDER.map((key) => {
        const meta = RACE_BLOCK_META[key];
        const b = byBlock.get(key);
        return (
          <div
            key={key}
            className="rounded-lg bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750 px-1 py-1 text-center min-w-0"
            title={b ? `${meta.label} ${b.weeks}주 · 평균 ${b.avgKm}km · 최고 ${b.peakKm}km` : meta.label}
          >
            <div className="text-[9.5px] font-extrabold leading-none truncate" style={{ color: meta.color }}>
              {meta.label}
            </div>
            <div className="text-[11px] font-black font-mono tabular-nums text-stone-800 dark:text-stone-100 leading-tight mt-0.5">
              {b ? b.avgKm.toFixed(1) : '-'}
            </div>
            <div className="text-[8.5px] text-stone-500 dark:text-stone-400 leading-none">km/주</div>
          </div>
        );
      })}
    </div>
  );
};

interface ScenarioCardProps {
  name: string;
  tagline: string;
  description?: string;
  blocks: SimulatorBlockSummary[];
  projectedVdot: number;
  projectedTime: string;
  deltaSeconds: number;
  hitTarget: boolean;
  avgWeeklyKm: number;
  peakWeeklyKm: number;
  totalKm: number;
  accent: 'standard' | 'volume' | 'safe' | 'plan';
  targetVdot: number;
}

const ScenarioCard: React.FC<ScenarioCardProps> = ({
  name,
  tagline,
  description,
  blocks,
  projectedVdot,
  projectedTime,
  deltaSeconds,
  hitTarget,
  avgWeeklyKm,
  peakWeeklyKm,
  totalKm,
  accent,
  targetVdot,
}) => {
  const borderCls =
    accent === 'standard'
      ? 'border-emerald-400/70 dark:border-emerald-600/70 bg-emerald-50/40 dark:bg-emerald-950/20'
      : accent === 'volume'
      ? 'border-rose-300/70 dark:border-rose-800/70 bg-rose-50/30 dark:bg-rose-950/20'
      : accent === 'safe'
      ? 'border-sky-300/70 dark:border-sky-800/70 bg-sky-50/30 dark:bg-sky-950/20'
      : 'border-dashed border-stone-400/70 dark:border-stone-600 bg-stone-50/60 dark:bg-stone-850/60';

  const deltaText =
    deltaSeconds <= 0
      ? `목표보다 ${formatDurationKo(deltaSeconds)} 빠름`
      : `목표보다 ${formatDurationKo(deltaSeconds)} 느림`;

  return (
    <div className={`rounded-2xl border p-3 sm:p-3.5 flex flex-col gap-2 min-w-0 ${borderCls}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs sm:text-[13px] font-black text-stone-900 dark:text-white leading-tight truncate">
            {name}
          </div>
          <div className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
            {tagline} · 평균 {avgWeeklyKm.toFixed(1)}km/주 · 피크 {peakWeeklyKm.toFixed(1)}km
          </div>
        </div>
        <span
          className={`shrink-0 inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md font-black whitespace-nowrap ${
            hitTarget
              ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
              : 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
          }`}
        >
          {hitTarget ? (
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
          )}
          <span>{hitTarget ? '목표 달성' : '목표 미달'}</span>
        </span>
      </div>

      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400">예상 VDOT</span>
        <span className="text-xl sm:text-2xl font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
          {formatVdot(projectedVdot)}
        </span>
        <span className="text-sm font-black font-mono tabular-nums text-stone-800 dark:text-stone-100">
          {projectedTime}
        </span>
      </div>

      <div
        className={`text-[11px] font-semibold ${
          hitTarget ? 'text-emerald-800 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'
        }`}
      >
        {deltaText} <span className="text-stone-500 dark:text-stone-400 font-medium">(목표 VDOT {formatVdot(targetVdot)})</span>
      </div>

      <BlockChips blocks={blocks} />

      <div className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
        총 {formatInteger(totalKm)} km · {blocks.reduce((s, b) => s + b.weeks, 0)}주
      </div>

      {description && (
        <p className="text-[10.5px] text-stone-600 dark:text-stone-400 leading-snug keep-all">{description}</p>
      )}
    </div>
  );
};

export const RaceBlockSimulatorCard: React.FC<RaceBlockSimulatorCardProps> = ({
  races,
  goals,
  records,
  currentVdot,
  sessions,
  savedPlan,
}) => {
  const simulation = useMemo(
    () =>
      buildRaceBlockSimulation({
        races,
        goals,
        records,
        currentVdot,
        sessions,
        savedPlan,
      }),
    [races, goals, records, currentVdot, sessions, savedPlan]
  );

  const dDay = calculateDDay(simulation.raceDate);
  const baseSourceLabel =
    simulation.baseSource === 'plan'
      ? '저장된 훈련 플랜 기준'
      : simulation.baseSource === 'recent'
      ? '최근 4주 주간 평균'
      : '현재 VDOT 기반 기본값';

  return (
    <section
      aria-label="경주국제마라톤 블록별 시뮬레이터"
      className="glass-panel rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-rose-500/30 dark:border-rose-800/60 bg-gradient-to-br from-rose-50/40 via-white to-emerald-50/40 dark:from-rose-950/20 dark:via-stone-900 dark:to-emerald-950/20 shadow-sm text-stone-800 dark:text-stone-100 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="p-1.5 rounded-xl bg-gradient-to-br from-rose-800 to-rose-950 text-white border border-rose-700/40 inline-flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-amber-300" aria-hidden="true" />
            </span>
            <h3 className="text-base sm:text-lg font-black text-stone-900 dark:text-white tracking-tight font-athletic">
              {simulation.race.name} 블록별 시뮬레이터
            </h3>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-black whitespace-nowrap">
              {dDay.isPassed ? dDay.text : dDay.text}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-stone-600 dark:text-stone-400 keep-all">
            베이스 → 빌드업 → 피크 → 테이퍼링 주간 km 추이와 예상 VDOT 도달 시나리오 비교 ·{' '}
            <span className="font-semibold text-stone-700 dark:text-stone-300">
              {simulation.race.date} · 목표 {simulation.targetTime} (VDOT {formatVdot(simulation.targetVdot)})
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-stone-900/80 border border-stone-200 dark:border-stone-700 font-semibold">
            <Sparkles className="w-3 h-3 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            현재 VDOT {formatVdot(simulation.currentVdot)}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-stone-900/80 border border-stone-200 dark:border-stone-700 font-semibold">
            <Target className="w-3 h-3 text-rose-700 dark:text-rose-400" aria-hidden="true" />
            기준 주간 {simulation.baseWeeklyKm.toFixed(1)}km · {baseSourceLabel}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-stone-900/80 border border-stone-200 dark:border-stone-700 font-semibold">
            <CalendarRange className="w-3 h-3 text-sky-700 dark:text-sky-400" aria-hidden="true" />
            남은 {simulation.totalWeeks}주
          </span>
          {simulation.recentWeeklyAvgKm > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 dark:bg-stone-900/80 border border-stone-200 dark:border-stone-700 font-semibold text-stone-600 dark:text-stone-300">
              최근 4주 실적 {simulation.recentWeeklyAvgKm.toFixed(1)}km/주
            </span>
          )}
        </div>
      </div>

      {simulation.isFallbackRace && (
        <div className="text-[11px] px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 keep-all">
          등록 대회에 경주국제마라톤이 없어 기본 시나리오(<strong>2027-10-16 · 3:19:59</strong>)로 계산했습니다.
        </div>
      )}

      {dDay.isPassed && (
        <div className="text-[11px] px-3 py-2 rounded-xl bg-stone-100 dark:bg-stone-850 border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300">
          대회일이 지나 지난 주간은 현재 주 기준의 최소 시나리오로 표시됩니다.
        </div>
      )}

      {/* Scenario cards */}
      <div
        className={`grid gap-2.5 sm:gap-3 ${
          simulation.planReference
            ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
            : 'grid-cols-1 md:grid-cols-3'
        }`}
      >
        {simulation.scenarios.map((s: RaceSimScenario) => (
          <ScenarioCard
            key={s.id}
            name={s.name}
            tagline={s.tagline}
            description={s.description}
            blocks={s.blocks}
            projectedVdot={s.projectedVdot}
            projectedTime={s.projectedTime}
            deltaSeconds={s.deltaSeconds}
            hitTarget={s.hitTarget}
            avgWeeklyKm={s.avgWeeklyKm}
            peakWeeklyKm={s.peakWeeklyKm}
            totalKm={s.totalKm}
            accent={s.id}
            targetVdot={simulation.targetVdot}
          />
        ))}

        {simulation.planReference && (
          <ScenarioCard
            name="현재 저장된 플랜"
            tagline="실제 플랜 그대로"
            blocks={simulation.planReference.blocks}
            projectedVdot={simulation.planReference.projectedVdot}
            projectedTime={simulation.planReference.projectedTime}
            deltaSeconds={simulation.planReference.deltaSeconds}
            hitTarget={simulation.planReference.hitTarget}
            avgWeeklyKm={simulation.planReference.avgWeeklyKm}
            peakWeeklyKm={simulation.planReference.peakWeeklyKm}
            totalKm={simulation.planReference.totalKm}
            accent="plan"
            targetVdot={simulation.targetVdot}
          />
        )}
      </div>

      {/* Chart */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-750 bg-white/90 dark:bg-stone-900/80 p-2.5 sm:p-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-1 mb-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-700 dark:text-stone-200">
            <Layers className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            주간 km 추이 비교 (주차별)
          </span>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-stone-600 dark:text-stone-300">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-0.5 rounded bg-emerald-700 dark:bg-emerald-400 inline-block" />
              표준·균형
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-0.5 rounded bg-rose-700 dark:bg-rose-400 inline-block" />
              볼륨 강화
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-0.5 rounded bg-sky-700 dark:bg-sky-400 inline-block" />
              안전·회복
            </span>
            {simulation.planReference && (
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-3 inline-block"
                  style={{ borderTop: '2px dashed #78716c' }}
                />
                저장된 플랜
              </span>
            )}
          </div>
        </div>
        <WeeklyBlockChart simulation={simulation} />
      </div>

      {/* Footnote */}
      <p className="text-[10px] text-stone-500 dark:text-stone-400 leading-relaxed keep-all flex items-start gap-1.5">
        <Trophy className="w-3 h-3 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <span>
          예상 VDOT는 현재 VDOT + (주기 계수 × 평균 주간 볼륨 배수 × 시나리오 완성도)로 추정한 참고 모델이며, 목표 기록·등록 대회·저장된
          훈련 플랜과 자동 연동됩니다. 실제 기록은 컨디션·날씨·코스에 따라 달라질 수 있습니다.
        </span>
      </p>
    </section>
  );
};
