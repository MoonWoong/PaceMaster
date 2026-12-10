import React, { useState, useEffect, useMemo } from 'react';
import { Pencil, Zap, Check, X, Save } from 'lucide-react';
import { RunningRecords } from '../types';
import { estimateBestVDOT, getRunnerTier } from '../lib/vdot';
import { verifyRunnerSecurityKey } from '../lib/security';

interface RunnerProfileCardProps {
  records: RunningRecords;
  onSaveRecords: (records: RunningRecords) => Promise<void>;
}

function formatPbDisplay(timeStr?: string): string {
  const clean = (timeStr || '').trim();
  if (!clean) return '--:--';
  if (clean.startsWith('00:')) return clean.slice(3);
  return clean;
}

export const RunnerProfileCard: React.FC<RunnerProfileCardProps> = ({
  records,
  onSaveRecords,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [pb5k, setPb5k] = useState(records?.pb5k ?? '');
  const [pb10k, setPb10k] = useState(records?.pb10k ?? '');
  const [pbHalf, setPbHalf] = useState(records?.pbHalf ?? '');
  const [pbFull, setPbFull] = useState(records?.pbFull ?? '');
  const [thresholdHr, setThresholdHr] = useState(
    records?.thresholdHr ? String(records.thresholdHr) : ''
  );
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Sync draft inputs from props.records only when not actively editing
  useEffect(() => {
    if (isEditing || !records) return;
    setPb5k(records.pb5k ?? '');
    setPb10k(records.pb10k ?? '');
    setPbHalf(records.pbHalf ?? '');
    setPbFull(records.pbFull ?? '');
    setThresholdHr(records.thresholdHr ? String(records.thresholdHr) : '');
  }, [records, isEditing]);

  const resetFormFromProps = () => {
    setPb5k(records?.pb5k ?? '');
    setPb10k(records?.pb10k ?? '');
    setPbHalf(records?.pbHalf ?? '');
    setPbFull(records?.pbFull ?? '');
    setThresholdHr(records?.thresholdHr ? String(records.thresholdHr) : '');
    setValidationError(null);
  };

  const handleToggleEdit = () => {
    if (isEditing) {
      resetFormFromProps();
      setIsEditing(false);
    } else {
      resetFormFromProps();
      setIsEditing(true);
    }
  };

  const handleCancel = () => {
    resetFormFromProps();
    setIsEditing(false);
  };

  const parsedThresholdHr = parseInt(thresholdHr.trim(), 10);
  const hasAnyPb = Boolean(
    pb5k.trim() || pb10k.trim() || pbHalf.trim() || pbFull.trim()
  );
  const isFormValid =
    hasAnyPb &&
    thresholdHr.trim() !== '' &&
    !isNaN(parsedThresholdHr) &&
    parsedThresholdHr > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) {
      setValidationError('최소 1개 이상의 PB 기록과 역치 심박수(LTHR)를 입력해 주세요.');
      return;
    }

    setValidationError(null);
    const ok = await verifyRunnerSecurityKey('러너 프로필(PB/심박수) 저장');
    if (!ok) return;

    setIsSaving(true);
    try {
      await onSaveRecords({
        pb5k: pb5k.trim(),
        pb10k: pb10k.trim(),
        pbHalf: pbHalf.trim(),
        pbFull: pbFull.trim(),
        thresholdHr: parsedThresholdHr,
        maxHr: records.maxHr ?? 190,
      });
      setIsEditing(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setIsSaving(false);
    }
  };

  const bestVdot = useMemo(() => estimateBestVDOT(records || {}), [records]);
  const vdot = bestVdot.vdot;
  const runnerTier = useMemo(() => getRunnerTier(vdot), [vdot]);

  const pbItems = [
    { key: '5K', label: '5K', value: formatPbDisplay(records?.pb5k) },
    { key: '10K', label: '10K', value: formatPbDisplay(records?.pb10k) },
    { key: '하프', label: '하프', value: formatPbDisplay(records?.pbHalf) },
    { key: '풀코스', label: '풀코스', value: formatPbDisplay(records?.pbFull) },
  ];

  return (
    <section
      aria-label="러너 프로필"
      className="relative overflow-hidden rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-sm transition-colors"
    >
      {/* Top Emerald/Rose Accent Line */}
      <div className="h-1 w-full bg-gradient-to-r from-emerald-600 via-emerald-500 to-rose-700" />

      <div className="p-4 sm:p-5">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-200/80 dark:border-stone-800">
          <div className="min-w-0">
            <div className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-400 leading-none">
              RUNNER PROFILE
            </div>
            <div className="mt-1 text-xs font-semibold text-stone-500 dark:text-stone-400">
              러너 경력
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                <Check className="w-3 h-3" />
                저장됨
              </span>
            )}
            <button
              type="button"
              onClick={handleToggleEdit}
              aria-label="러너 프로필 수정"
              title={isEditing ? '편집 닫기' : '러너 프로필 수정'}
              className={`h-7 w-7 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                isEditing
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-300'
                  : 'bg-stone-50 border-stone-200 text-stone-500 hover:text-emerald-700 hover:border-emerald-400 dark:bg-stone-800 dark:border-stone-700 dark:text-stone-400 dark:hover:text-emerald-300 dark:hover:border-emerald-500/70'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {!isEditing ? (
          /* ================= READ MODE (DEFAULT) ================= */
          <div className="mt-4 space-y-3.5">
            {/* VDOT Hero */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                  VDOT
                </span>
                <span className="text-3xl sm:text-4xl font-black font-athletic tabular-nums leading-none text-stone-900 dark:text-white">
                  {vdot > 0 ? vdot.toFixed(1) : '--'}
                </span>
              </div>

              <div className="flex flex-col items-end min-w-0">
                <span className="inline-block max-w-full truncate px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70">
                  {runnerTier.label}
                </span>
                <span className="mt-1 text-[11px] font-medium text-stone-500 dark:text-stone-400 whitespace-nowrap">
                  {bestVdot.bestDistance} 기준
                </span>
              </div>
            </div>

            {/* PB 4칸 (5K · 10K · 하프 · 풀코스) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {pbItems.map((item) => {
                const isBest = bestVdot.bestDistance === item.key && vdot > 0;
                return (
                  <div
                    key={item.key}
                    className={`rounded-xl px-2 py-2 border text-center min-w-0 ${
                      isBest
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300/80 dark:border-emerald-700/70'
                        : 'bg-stone-50/90 dark:bg-stone-800/60 border-stone-200/80 dark:border-stone-800'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-bold tracking-tight ${
                        isBest
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-stone-500 dark:text-stone-400'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-[11px] xl:text-xs font-mono font-bold tabular-nums text-stone-900 dark:text-white whitespace-nowrap">
                      {item.value}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 역치 심박수 (LTHR) 한 줄 카드 */}
            <div className="rounded-xl px-3.5 py-2.5 bg-stone-50/90 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 shrink-0 text-xs font-semibold text-stone-600 dark:text-stone-300">
                <Zap className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                <span className="whitespace-nowrap">역치 심박수 (LTHR)</span>
              </div>
              <span className="font-athletic tabular-nums text-base font-extrabold text-stone-900 dark:text-white whitespace-nowrap shrink-0">
                {records?.thresholdHr || '--'}
                <span className="ml-1 text-[11px] font-sans font-medium text-stone-500 dark:text-stone-400">
                  bpm
                </span>
              </span>
            </div>
          </div>
        ) : (
          /* ================= EDIT MODE (ON PENCIL CLICK) ================= */
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1">
                  5K PB (hh:mm:ss)
                </label>
                <input
                  type="text"
                  value={pb5k}
                  onChange={(e) => setPb5k(e.target.value)}
                  placeholder="00:21:35"
                  className="h-9 w-full px-2.5 glass-input rounded-lg text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1">
                  10K PB (hh:mm:ss)
                </label>
                <input
                  type="text"
                  value={pb10k}
                  onChange={(e) => setPb10k(e.target.value)}
                  placeholder="00:45:09"
                  className="h-9 w-full px-2.5 glass-input rounded-lg text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1">
                  하프 PB (hh:mm:ss)
                </label>
                <input
                  type="text"
                  value={pbHalf}
                  onChange={(e) => setPbHalf(e.target.value)}
                  placeholder="01:39:35"
                  className="h-9 w-full px-2.5 glass-input rounded-lg text-xs font-mono font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1">
                  풀코스 PB (hh:mm:ss)
                </label>
                <input
                  type="text"
                  value={pbFull}
                  onChange={(e) => setPbFull(e.target.value)}
                  placeholder="03:25:00"
                  className="h-9 w-full px-2.5 glass-input rounded-lg text-xs font-mono font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300 mb-1">
                <Zap className="w-3 h-3 text-amber-500 dark:text-amber-400 shrink-0" />
                <span className="whitespace-nowrap">역치 심박수 (LTHR bpm)</span>
              </label>
              <input
                type="number"
                min={80}
                max={220}
                value={thresholdHr}
                onChange={(e) => setThresholdHr(e.target.value)}
                placeholder="182"
                className="h-9 w-full px-2.5 glass-input rounded-lg text-xs font-mono font-semibold"
              />
            </div>

            {validationError && (
              <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                {validationError}
              </p>
            )}

            <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancel}
                disabled={isSaving}
                className="h-9 px-3 rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                <span>취소</span>
              </button>
              <button
                type="submit"
                disabled={isSaving || !isFormValid}
                className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? '저장 중...' : '저장'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
};
