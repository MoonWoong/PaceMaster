import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Calculator,
  Timer,
  Gauge,
  Flame,
  Zap,
  Award,
  ChevronRight,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Compass,
  TrendingUp,
} from 'lucide-react';
import { calculateVDOT, formatPace, formatSecondsToTime, parseTimeToSeconds } from '../lib/vdot';
import { BuildupPaceCalculatorSection } from './BuildupPaceCalculatorSection';

interface PaceCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentVDOT?: number;
}

interface DistancePreset {
  label: string;
  nameKo: string;
  km: number;
}

const DISTANCE_PRESETS: DistancePreset[] = [
  { label: '5K', nameKo: '5km 단거리', km: 5.0 },
  { label: '10K', nameKo: '10km 로드 레이스', km: 10.0 },
  { label: '하프', nameKo: '하프 마라톤 (21.0975km)', km: 21.0975 },
  { label: '풀코스', nameKo: '풀 마라톤 (42.195km)', km: 42.195 },
  { label: '3K', nameKo: '3km 스피드 측정', km: 3.0 },
  { label: '1K', nameKo: '1km 타임트라이얼', km: 1.0 },
  { label: '15K', nameKo: '15km 중장거리', km: 15.0 },
  { label: '30K', nameKo: '30km LSD 훈련', km: 30.0 },
];

// Target time presets for common distances
const TIME_PRESETS_MAP: Record<string, { label: string; h: number; m: number; s: number }[]> = {
  '5K': [
    { label: 'Sub-20', h: 0, m: 19, s: 59 },
    { label: 'Sub-22', h: 0, m: 21, s: 59 },
    { label: 'Sub-25', h: 0, m: 24, s: 59 },
    { label: 'Sub-30', h: 0, m: 29, s: 59 },
  ],
  '10K': [
    { label: 'Sub-40', h: 0, m: 39, s: 59 },
    { label: 'Sub-45', h: 0, m: 44, s: 59 },
    { label: 'Sub-50', h: 0, m: 49, s: 59 },
    { label: 'Sub-55', h: 0, m: 54, s: 59 },
    { label: 'Sub-60', h: 0, m: 59, s: 59 },
  ],
  '하프': [
    { label: 'Sub-1:30', h: 1, m: 29, s: 59 },
    { label: 'Sub-1:40', h: 1, m: 39, s: 59 },
    { label: 'Sub-1:45', h: 1, m: 44, s: 59 },
    { label: 'Sub-1:50', h: 1, m: 49, s: 59 },
    { label: 'Sub-2:00', h: 1, m: 59, s: 59 },
  ],
  '풀코스': [
    { label: 'Sub-3 (서브3)', h: 2, m: 59, s: 59 },
    { label: 'Sub-3:15', h: 3, m: 14, s: 59 },
    { label: 'Sub-3:30 (서브330)', h: 3, m: 29, s: 59 },
    { label: 'Sub-3:45', h: 3, m: 44, s: 59 },
    { label: 'Sub-4 (서브4)', h: 3, m: 59, s: 59 },
    { label: 'Sub-4:30', h: 4, m: 29, s: 59 },
  ],
};

export const PaceCalculatorModal: React.FC<PaceCalculatorModalProps> = ({
  isOpen,
  onClose,
  currentVDOT,
}) => {
  // Mode Tab: 'race' (대회 목표 페이스) vs 'buildup' (포인트 빌드업주)
  const [calcTab, setCalcTab] = useState<'race' | 'buildup'>('race');

  // Distance State
  const [selectedPreset, setSelectedPreset] = useState<string>('10K');
  const [distanceKm, setDistanceKm] = useState<number>(10.0);
  const [isCustomDistance, setIsCustomDistance] = useState<boolean>(false);
  const [customDistanceInput, setCustomDistanceInput] = useState<string>('10');

  // Target Time State
  const [hours, setHours] = useState<number>(0);
  const [minutes, setMinutes] = useState<number>(45);
  const [seconds, setSeconds] = useState<number>(0);

  // Copy status
  const [copied, setCopied] = useState<boolean>(false);

  // Strategy Mode: 'even' | 'negative'
  const [strategyMode, setStrategyMode] = useState<'even' | 'negative'>('even');

  const dialogRef = useRef<HTMLDivElement>(null);

  // Escape key close + focus management (move focus into dialog & restore on close)
  useEffect(() => {
    if (!isOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevFocused?.focus?.();
    };
  }, [isOpen, onClose]);

  // Handle Preset distance click
  const handleSelectPreset = (preset: DistancePreset) => {
    setSelectedPreset(preset.label);
    setIsCustomDistance(false);
    setDistanceKm(preset.km);
    setCustomDistanceInput(preset.km.toString());

    // Provide sensible default time if current time is empty or out of range
    if (preset.label === '5K' && (hours > 0 || minutes > 40)) {
      setHours(0);
      setMinutes(24);
      setSeconds(59);
    } else if (preset.label === '10K' && (hours > 1 || minutes < 25)) {
      setHours(0);
      setMinutes(44);
      setSeconds(59);
    } else if (preset.label === '하프' && hours === 0 && minutes < 60) {
      setHours(1);
      setMinutes(39);
      setSeconds(59);
    } else if (preset.label === '풀코스' && hours < 2) {
      setHours(3);
      setMinutes(29);
      setSeconds(59);
    }
  };

  // Handle Custom distance change
  const handleCustomDistanceChange = (valStr: string) => {
    setCustomDistanceInput(valStr);
    const parsed = parseFloat(valStr);
    if (!isNaN(parsed) && parsed > 0) {
      setDistanceKm(parsed);
      setIsCustomDistance(true);
      setSelectedPreset('custom');
    }
  };

  // Adjust time helper
  const adjustMinutes = (delta: number) => {
    const totalSec = Math.max(0, hours * 3600 + minutes * 60 + seconds + delta * 60);
    setHours(Math.floor(totalSec / 3600));
    setMinutes(Math.floor((totalSec % 3600) / 60));
    setSeconds(totalSec % 60);
  };

  const adjustSeconds = (delta: number) => {
    const totalSec = Math.max(0, hours * 3600 + minutes * 60 + seconds + delta);
    setHours(Math.floor(totalSec / 3600));
    setMinutes(Math.floor((totalSec % 3600) / 60));
    setSeconds(totalSec % 60);
  };

  // Calculations
  const totalSeconds = hours * 3600 + minutes * 60 + seconds;
  const effectiveDistanceKm = distanceKm > 0 ? distanceKm : 1;

  // Pace in seconds per km
  const paceSecondsPerKm = totalSeconds > 0 ? totalSeconds / effectiveDistanceKm : 0;
  const paceFormatted = totalSeconds > 0 ? formatPace(paceSecondsPerKm) : "-'--\"";
  const flooredPaceTotalSec = Math.floor(paceSecondsPerKm);
  const paceMinutes = Math.floor(flooredPaceTotalSec / 60);
  const paceSecondsRemainder = Math.min(59, flooredPaceTotalSec % 60);

  // Speed in km/h
  const speedKmh = totalSeconds > 0 ? (effectiveDistanceKm / (totalSeconds / 3600)).toFixed(2) : '0.00';

  // Mile pace
  const paceSecondsPerMile = paceSecondsPerKm * 1.609344;
  const paceMileFormatted = totalSeconds > 0 ? formatPace(paceSecondsPerMile) : "-'--\"";

  // 400m Track Lap time
  const lap400mSeconds = paceSecondsPerKm * 0.4;
  const lap400mFormatted =
    totalSeconds > 0
      ? `${Math.floor(lap400mSeconds / 60)}분 ${(lap400mSeconds % 60).toFixed(1)}초`
      : '--';

  // 100m sprint segment
  const seg100mSeconds = (paceSecondsPerKm * 0.1).toFixed(1);

  // Jack Daniels VDOT estimation
  const targetVDOT =
    totalSeconds > 0 && effectiveDistanceKm > 0
      ? calculateVDOT(effectiveDistanceKm * 1000, totalSeconds)
      : 0;

  // Checkpoints Splits Table
  const checkpoints = useMemo(() => {
    if (totalSeconds <= 0 || effectiveDistanceKm <= 0) return [];

    let splits: number[] = [];

    if (effectiveDistanceKm <= 5.5) {
      splits = [1, 2, 3, 4, effectiveDistanceKm];
    } else if (effectiveDistanceKm <= 11) {
      splits = [1, 3, 5, 7, 8, effectiveDistanceKm];
    } else if (effectiveDistanceKm <= 22) {
      splits = [5, 10, 15, 20, effectiveDistanceKm];
    } else if (effectiveDistanceKm <= 43) {
      splits = [5, 10, 15, 20, 21.0975, 25, 30, 35, 40, effectiveDistanceKm];
    } else {
      const step = Math.max(1, Math.round(effectiveDistanceKm / 6));
      for (let d = step; d < effectiveDistanceKm; d += step) {
        splits.push(d);
      }
      splits.push(effectiveDistanceKm);
    }

    // Deduplicate and sort
    splits = Array.from(new Set(splits.map((s) => Math.round(s * 1000) / 1000))).sort((a, b) => a - b);

    return splits.map((km) => {
      let splitTimeSec = 0;

      if (strategyMode === 'negative') {
        // First half slightly slower (+3s/km), second half slightly faster (-3s/km)
        const halfDist = effectiveDistanceKm / 2;
        if (km <= halfDist) {
          splitTimeSec = km * (paceSecondsPerKm + 3);
        } else {
          splitTimeSec =
            halfDist * (paceSecondsPerKm + 3) + (km - halfDist) * (paceSecondsPerKm - 3);
        }
      } else {
        // Even pace
        splitTimeSec = km * paceSecondsPerKm;
      }

      const isFinish = Math.abs(km - effectiveDistanceKm) < 0.01;
      const label = isFinish
        ? `🏁 완주 (${km.toFixed(km % 1 === 0 ? 0 : 2)}km)`
        : `${km.toFixed(km % 1 === 0 ? 0 : 1)}km`;

      return {
        km,
        label,
        elapsed: formatSecondsToTime(splitTimeSec, true),
        isFinish,
      };
    });
  }, [totalSeconds, effectiveDistanceKm, paceSecondsPerKm, strategyMode]);

  // Copy summary to clipboard
  const handleCopy = () => {
    const text = `[PaceMaster 목표 페이스 계산기]
🎯 목표 거리: ${effectiveDistanceKm}km
⏱️ 목표 시간: ${formatSecondsToTime(totalSeconds, true)}
⚡ 필요한 평균 페이스: ${paceFormatted}/km (${speedKmh} km/h)
🏃 마일 페이스: ${paceMileFormatted}/mi
🏟️ 400m 트랙 1랩: ${lap400mFormatted}
🔥 요구 VDOT: ${targetVDOT > 0 ? targetVDOT.toFixed(1) : '-'}`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pace-calc-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/80 backdrop-blur-sm animate-fadeIn overflow-y-auto"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl max-h-[90dvh] flex flex-col bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-750 shadow-2xl my-auto overflow-hidden text-stone-800 dark:text-stone-100 outline-none"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between p-4 sm:p-5 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-rose-800 to-rose-950 text-white font-bold shadow-xs">
              <Calculator className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="pace-calc-modal-title"
                  className="text-lg sm:text-xl font-bold text-stone-900 dark:text-white font-athletic"
                >
                  목표 페이스 계산기
                </h2>
                <span className="text-[10px] px-2.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-semibold font-athletic">
                  TARGET PACE
                </span>
              </div>
              <p className="text-xs text-stone-600 dark:text-stone-400">
                목표 거리와 완주 예상 시간을 입력하면 필요한 평균 페이스와 랩 타임을 계산합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="목표 페이스 계산기 닫기"
            className="p-2 rounded-xl text-stone-500 hover:text-stone-700 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            title="닫기 (ESC)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Switcher: 레이스 목표 페이스 vs 포인트 빌드업주 */}
        <div className="shrink-0 flex items-center border-b border-stone-200 dark:border-stone-800 bg-stone-100/70 dark:bg-stone-850/70 px-4 pt-2 gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setCalcTab('race')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              calcTab === 'race'
                ? 'border-rose-700 text-rose-900 dark:text-rose-300 font-extrabold bg-white dark:bg-stone-900 rounded-t-xl shadow-2xs'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-rose-700 dark:text-rose-400" />
            <span>대회 / 목표 페이스 계산기</span>
          </button>
          <button
            type="button"
            onClick={() => setCalcTab('buildup')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              calcTab === 'buildup'
                ? 'border-amber-600 text-amber-900 dark:text-amber-300 font-extrabold bg-white dark:bg-stone-900 rounded-t-xl shadow-2xs'
                : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
            <span>📈 포인트 빌드업주 계산기 (3~4k / 1k 단위)</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-6 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
          {calcTab === 'buildup' ? (
            <BuildupPaceCalculatorSection currentVDOT={currentVDOT} />
          ) : (
            <>
              {/* Section 1: Target Distance Selection */}
              <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>1. 목표 거리 선택</span>
              </label>
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-400 font-athletic">
                현재 거리: <span className="font-mono text-sm">{effectiveDistanceKm} km</span>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
              {DISTANCE_PRESETS.map((p) => {
                const isSelected = !isCustomDistance && selectedPreset === p.label;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => handleSelectPreset(p)}
                    className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm font-extrabold'
                        : 'bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-700 hover:border-emerald-300 dark:hover:border-emerald-500 hover:text-stone-900 dark:hover:text-white shadow-2xs'
                    }`}
                  >
                    <span>{p.label}</span>
                    <span className="text-[10px] font-normal opacity-80">{p.km}km</span>
                  </button>
                );
              })}
            </div>

            {/* Direct Distance Input */}
            <div className="pt-2 border-t border-stone-200 dark:border-stone-750 flex items-center gap-3">
              <label
                htmlFor="pace-calc-custom-distance"
                className="text-xs text-stone-600 dark:text-stone-300 whitespace-nowrap"
              >
                또는 직접 입력:
              </label>
              <div className="relative flex-1">
                <input
                  id="pace-calc-custom-distance"
                  name="customDistanceKm"
                  type="number"
                  step="0.01"
                  min="0.1"
                  max="200"
                  value={customDistanceInput}
                  onChange={(e) => handleCustomDistanceChange(e.target.value)}
                  placeholder="예: 7.5 또는 42.195"
                  className="w-full pl-3 pr-10 py-1.5 bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-xs font-mono font-semibold text-stone-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-500 dark:text-stone-400">
                  km
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: Target Finish Time */}
          <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-850 border border-stone-200 dark:border-stone-750 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
                <Timer className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>2. 예상 완주 시간 설정 (hh : mm : ss)</span>
              </span>
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-400 font-mono">
                총 {totalSeconds > 0 ? formatSecondsToTime(totalSeconds, true) : '00:00:00'} (
                {totalSeconds.toLocaleString()}초)
              </div>
            </div>

            {/* Time Number Inputs */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
              {/* Hours */}
              <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                <label
                  htmlFor="pace-calc-hours"
                  className="block text-[11px] text-stone-600 dark:text-stone-300 font-medium mb-1"
                >
                  시간 (Hours)
                </label>
                <div className="flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    aria-label="시간 1 감소"
                    onClick={() => setHours((prev) => Math.max(0, prev - 1))}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    id="pace-calc-hours"
                    name="targetHours"
                    type="number"
                    min="0"
                    max="23"
                    value={hours}
                    onChange={(e) => setHours(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-14 text-center py-1 bg-stone-50 dark:bg-stone-900 border border-stone-300 dark:border-stone-600 rounded-lg text-lg font-bold font-mono text-stone-900 dark:text-white"
                  />
                  <button
                    type="button"
                    aria-label="시간 1 증가"
                    onClick={() => setHours((prev) => prev + 1)}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Minutes */}
              <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                <label
                  htmlFor="pace-calc-minutes"
                  className="block text-[11px] text-stone-600 dark:text-stone-300 font-medium mb-1"
                >
                  분 (Minutes)
                </label>
                <div className="flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    aria-label="분 1 감소"
                    onClick={() => adjustMinutes(-1)}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    id="pace-calc-minutes"
                    name="targetMinutes"
                    type="number"
                    min="0"
                    max="59"
                    value={minutes}
                    onChange={(e) => setMinutes(Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)))}
                    className="w-14 text-center py-1 bg-stone-50 dark:bg-stone-900 border border-stone-300 dark:border-stone-600 rounded-lg text-lg font-bold font-mono text-stone-900 dark:text-white"
                  />
                  <button
                    type="button"
                    aria-label="분 1 증가"
                    onClick={() => adjustMinutes(1)}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Seconds */}
              <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                <label
                  htmlFor="pace-calc-seconds"
                  className="block text-[11px] text-stone-600 dark:text-stone-300 font-medium mb-1"
                >
                  초 (Seconds)
                </label>
                <div className="flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    aria-label="초 1 감소"
                    onClick={() => adjustSeconds(-1)}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    id="pace-calc-seconds"
                    name="targetSeconds"
                    type="number"
                    min="0"
                    max="59"
                    value={seconds}
                    onChange={(e) => setSeconds(Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)))}
                    className="w-14 text-center py-1 bg-stone-50 dark:bg-stone-900 border border-stone-300 dark:border-stone-600 rounded-lg text-lg font-bold font-mono text-stone-900 dark:text-white"
                  />
                  <button
                    type="button"
                    aria-label="초 1 증가"
                    onClick={() => adjustSeconds(1)}
                    className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-white hover:bg-stone-200 dark:hover:bg-stone-600 border border-stone-300 dark:border-stone-600 text-sm font-bold flex items-center justify-center cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Adjustment Chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-stone-500 dark:text-stone-400 mr-1 font-medium">빠른 조절:</span>
              <button
                type="button"
                onClick={() => adjustMinutes(-5)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-stone-800 text-[11px] font-mono font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 cursor-pointer shadow-2xs"
              >
                -5분
              </button>
              <button
                type="button"
                onClick={() => adjustMinutes(-1)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-stone-800 text-[11px] font-mono font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 cursor-pointer shadow-2xs"
              >
                -1분
              </button>
              <button
                type="button"
                onClick={() => adjustMinutes(1)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-stone-800 text-[11px] font-mono font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 cursor-pointer shadow-2xs"
              >
                +1분
              </button>
              <button
                type="button"
                onClick={() => adjustMinutes(5)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-stone-800 text-[11px] font-mono font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 cursor-pointer shadow-2xs"
              >
                +5분
              </button>
              <button
                type="button"
                onClick={() => adjustMinutes(10)}
                className="px-2 py-1 rounded-lg bg-white dark:bg-stone-800 text-[11px] font-mono font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 cursor-pointer shadow-2xs"
              >
                +10분
              </button>
            </div>

            {/* Popular Distance Time Presets */}
            {TIME_PRESETS_MAP[selectedPreset] && (
              <div className="pt-2 border-t border-stone-200 dark:border-stone-750 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-emerald-800 dark:text-emerald-400 font-bold mr-1">
                  {selectedPreset} 대표 목표치:
                </span>
                {TIME_PRESETS_MAP[selectedPreset].map((tp) => (
                  <button
                    key={tp.label}
                    type="button"
                    onClick={() => {
                      setHours(tp.h);
                      setMinutes(tp.m);
                      setSeconds(tp.s);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 hover:bg-emerald-200 dark:hover:bg-emerald-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-300 text-xs font-bold transition-all cursor-pointer shadow-2xs"
                  >
                    {tp.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Section 3: Primary Calculation Result (Hero Card) */}
          <div className="relative p-5 rounded-2xl bg-gradient-to-br from-emerald-50/90 via-stone-50/90 to-rose-50/90 dark:from-emerald-950/40 dark:via-stone-900/90 dark:to-rose-950/40 border-2 border-emerald-600/30 dark:border-emerald-600/40 shadow-md overflow-hidden text-stone-800 dark:text-stone-100">
            <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
              <Gauge className="w-32 h-32 text-emerald-700 dark:text-emerald-400" />
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-xs font-semibold uppercase tracking-wider mb-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  필요한 평균 페이스
                </span>
                <div className="flex items-baseline gap-2">
                  <div className="text-4xl sm:text-5xl font-black text-rose-950 dark:text-white font-athletic tracking-tight">
                    {paceFormatted}
                  </div>
                  <span className="text-base sm:text-lg font-bold text-rose-800 dark:text-rose-400">/ km</span>
                </div>
                <p className="text-xs text-stone-700 dark:text-stone-300 mt-1">
                  1km당 <span className="font-bold text-rose-900 dark:text-rose-300">{paceMinutes}분 {paceSecondsRemainder}초</span>의 속도로 달려야 합니다.
                </p>
              </div>

              {/* Quick Stat Pill Highlights */}
              <div className="grid grid-cols-2 gap-2 sm:min-w-[220px]">
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                  <span className="block text-[10px] text-stone-500 dark:text-stone-400">평균 시속</span>
                  <span className="text-base font-bold text-stone-900 dark:text-white font-athletic">
                    {speedKmh} <span className="text-xs font-normal text-stone-500 dark:text-stone-400">km/h</span>
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                  <span className="block text-[10px] text-stone-500 dark:text-stone-400">마일 페이스</span>
                  <span className="text-base font-bold text-stone-900 dark:text-white font-athletic">
                    {paceMileFormatted} <span className="text-xs font-normal text-stone-500 dark:text-stone-400">/mi</span>
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                  <span className="block text-[10px] text-stone-500 dark:text-stone-400">400m 트랙 1랩</span>
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 font-mono">
                    {lap400mFormatted}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-center shadow-2xs">
                  <span className="block text-[10px] text-stone-500 dark:text-stone-400">요구 VDOT</span>
                  <span className="text-xs font-bold text-rose-900 dark:text-rose-400 font-mono">
                    {targetVDOT > 0 ? `VDOT ${targetVDOT.toFixed(1)}` : '-'}
                  </span>
                </div>
              </div>
            </div>

            {/* VDOT Comparison Note */}
            {currentVDOT !== undefined && currentVDOT > 0 && targetVDOT > 0 && (
              <div className="mt-4 pt-3 border-t border-stone-200 dark:border-stone-750 flex items-center justify-between text-xs">
                <span className="text-stone-700 dark:text-stone-300">
                  내 현재 VDOT ({currentVDOT.toFixed(1)}) 대비:
                </span>
                <span
                  className={`font-bold px-2.5 py-0.5 rounded-md ${
                    targetVDOT <= currentVDOT
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                      : targetVDOT <= currentVDOT + 3
                      ? 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                      : 'bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-700'
                  }`}
                >
                  {targetVDOT <= currentVDOT
                    ? '🎯 충분히 달성 가능한 안정권 페이스'
                    : targetVDOT <= currentVDOT + 3
                    ? `🔥 도전적인 목표 (VDOT +${(targetVDOT - currentVDOT).toFixed(1)} 필요)`
                    : `⚠️ 고강도 목표 (충분한 주기화 훈련 필요)`}
                </span>
              </div>
            )}
          </div>

          {/* Section 4: Race Checkpoints Split Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-rose-800 dark:text-rose-400" />
                <span>3. 구간별 예상 통과 시간 (Splits)</span>
              </label>

              {/* Strategy Mode Toggle */}
              <div className="flex items-center gap-1 bg-stone-100 dark:bg-stone-800 p-1 rounded-xl border border-stone-300 dark:border-stone-700 text-xs">
                <button
                  type="button"
                  onClick={() => setStrategyMode('even')}
                  className={`px-2.5 py-0.5 rounded-lg font-medium transition-all cursor-pointer ${
                    strategyMode === 'even'
                      ? 'bg-emerald-600 text-white font-bold shadow-xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  이븐 페이스
                </button>
                <button
                  type="button"
                  onClick={() => setStrategyMode('negative')}
                  className={`px-2.5 py-0.5 rounded-lg font-medium transition-all cursor-pointer ${
                    strategyMode === 'negative'
                      ? 'bg-rose-900 text-white font-bold shadow-xs'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  네거티브 스플릿 (후반 가속)
                </button>
              </div>
            </div>

            {/* Split Table */}
            <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-750 bg-white dark:bg-stone-850 shadow-2xs">
              <div className="max-h-56 overflow-y-auto custom-scrollbar">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-stone-50 dark:bg-stone-800 sticky top-0 border-b border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300">
                    <tr>
                      <th className="py-2.5 px-3.5 font-semibold">구간 (지점)</th>
                      <th className="py-2.5 px-3.5 font-semibold">구간 페이스</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right">누적 경과 시간</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 dark:divide-stone-750">
                    {checkpoints.map((cp, idx) => (
                      <tr
                        key={idx}
                        className={`transition-colors ${
                          cp.isFinish
                            ? 'bg-rose-50/80 dark:bg-rose-950/40 font-bold text-rose-950 dark:text-rose-300'
                            : 'hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200'
                        }`}
                      >
                        <td className="py-2 px-3.5 flex items-center gap-1.5">
                          {cp.isFinish && <Award className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />}
                          <span>{cp.label}</span>
                        </td>
                        <td className="py-2 px-3.5 text-stone-600 dark:text-stone-400 font-mono">
                          {strategyMode === 'negative'
                            ? cp.km <= effectiveDistanceKm / 2
                              ? formatPace(paceSecondsPerKm + 3)
                              : formatPace(paceSecondsPerKm - 3)
                            : paceFormatted}
                          /km
                        </td>
                        <td className="py-2 px-3.5 text-right font-mono font-bold text-stone-900 dark:text-white">
                          {cp.elapsed}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              * 마라톤 대회 실전에서는 5km마다 에너지젤이나 급수대 통과 시간을 고려하여 초반 오버페이스를 방지하는 것이 완주 기록 단축의 핵심입니다.
            </p>
          </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 p-4 sm:p-5 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 flex items-center justify-between gap-3">
          {calcTab === 'race' ? (
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:text-stone-900 dark:hover:text-white border border-stone-300 dark:border-stone-700 text-xs font-semibold transition-all cursor-pointer shadow-2xs"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span className="text-emerald-800 dark:text-emerald-300 font-bold">복사 완료!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-stone-500 dark:text-stone-400" />
                  <span>계산 결과 복사</span>
                </>
              )}
            </button>
          ) : (
            <div className="text-xs text-stone-500 dark:text-stone-400 font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>포인트 빌드업주 실시간 페이스 연산 완료</span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-700 text-white text-xs font-bold shadow-xs hover:from-emerald-500 hover:to-emerald-600 transition-all cursor-pointer border border-emerald-500"
          >
            확인 및 닫기
          </button>
        </div>
      </div>
    </div>
  );
};
