import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Plus, X, RotateCcw, Check } from 'lucide-react';
import { RegisteredRace } from '../types';
import {
  RaceChecklistItem,
  loadRaceChecklist,
  saveRaceChecklist,
  resetRaceChecklist,
  makeChecklistItemId,
} from '../lib/raceChecklist';

interface RaceChecklistCardProps {
  race: RegisteredRace;
  daysLeft?: number;
}

/**
 * 대회 출발 준비물 체크리스트 (D-3 ~ 출발)
 * - 기본 템플릿: 배번 · 안전핀 · 에너지젤(4~5개) · 바세린 · 양말 · 워치 충전 · 이동 교통편
 * - 대회별 체크 상태 저장/추가/삭제 — localStorage에 안전 저장 (새 Firestore 컬렉션 없음)
 */
export const RaceChecklistCard: React.FC<RaceChecklistCardProps> = ({ race, daysLeft }) => {
  const [items, setItems] = useState<RaceChecklistItem[]>(() =>
    loadRaceChecklist(race.id, race.bibNumber)
  );
  const [newLabel, setNewLabel] = useState('');

  // 다른 대회로 바뀌면 해당 대회의 저장 상태를 다시 불러온다
  useEffect(() => {
    setItems(loadRaceChecklist(race.id, race.bibNumber));
    setNewLabel('');
  }, [race.id, race.bibNumber]);

  const checkedCount = useMemo(() => items.filter((it) => it.checked).length, [items]);
  const totalCount = items.length;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  const persist = (next: RaceChecklistItem[]) => {
    setItems(next);
    saveRaceChecklist(race.id, next);
  };

  const handleToggle = (id: string) => {
    persist(items.map((it) => (it.id === id ? { ...it, checked: !it.checked } : it)));
  };

  const handleDelete = (id: string) => {
    persist(items.filter((it) => it.id !== id));
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    persist([...items, { id: makeChecklistItemId(), label, checked: false, isCustom: true }]);
    setNewLabel('');
  };

  const handleReset = () => {
    const fresh = resetRaceChecklist(race.id, race.bibNumber);
    setItems(fresh);
  };

  const dDayBadge =
    typeof daysLeft === 'number'
      ? daysLeft <= 0
        ? 'D-Day'
        : `D-${daysLeft}`
      : null;

  return (
    <section
      aria-label={`${race.name} 출발 준비물 체크리스트`}
      className="glass-panel rounded-2xl p-4 sm:p-5 border border-rose-300/80 dark:border-rose-800/80 bg-white/95 dark:bg-stone-900/95 shadow-md text-stone-800 dark:text-stone-100"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-gradient-to-br from-rose-800 to-rose-950 text-white border border-rose-700/40 shrink-0">
            <ClipboardList className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm sm:text-base font-black text-stone-900 dark:text-white tracking-tight">
                출발 준비물 체크리스트
              </h3>
              {dDayBadge && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-black font-athletic">
                  {dDayBadge}
                </span>
              )}
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 font-semibold whitespace-nowrap">
                {checkedCount}/{totalCount} 완료
              </span>
            </div>
            <p className="text-[11px] text-stone-600 dark:text-stone-400 mt-0.5 truncate">
              {race.name} · {race.date}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 self-start sm:self-auto shrink-0 text-[11px] font-semibold text-stone-600 dark:text-stone-300 hover:text-rose-800 dark:hover:text-rose-300 px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-rose-300 dark:hover:border-rose-800 cursor-pointer"
          title="기본 템플릿으로 되돌리기"
        >
          <RotateCcw className="w-3 h-3" />
          <span>템플릿 초기화</span>
        </button>
      </div>

      {/* Progress */}
      <div className="mt-3 w-full h-1.5 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-rose-700 to-emerald-500 transition-all duration-500"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Items */}
      <ul className="mt-3 space-y-1.5">
        {items.length === 0 && (
          <li className="text-xs text-stone-500 dark:text-stone-400 py-3 text-center rounded-xl bg-stone-50 dark:bg-stone-850 border border-dashed border-stone-300 dark:border-stone-700">
            체크리스트가 비어 있습니다. 아래에서 준비물을 추가해 보세요.
          </li>
        )}
        {items.map((item) => (
          <li
            key={item.id}
            className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors ${
              item.checked
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                : 'bg-stone-50/80 dark:bg-stone-850 border-stone-200 dark:border-stone-750'
            }`}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={item.checked}
              aria-label={`${item.label} ${item.checked ? '체크 해제' : '체크'}`}
              onClick={() => handleToggle(item.id)}
              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                item.checked
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-600 hover:border-emerald-500'
              }`}
            >
              {item.checked && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => handleToggle(item.id)}
              className={`flex-1 min-w-0 text-left text-xs sm:text-[13px] font-medium cursor-pointer truncate ${
                item.checked
                  ? 'line-through text-stone-400 dark:text-stone-500'
                  : 'text-stone-800 dark:text-stone-100'
              }`}
            >
              {item.label}
            </button>

            <button
              type="button"
              onClick={() => handleDelete(item.id)}
              aria-label={`${item.label} 삭제`}
              title="삭제"
              className="p-1 rounded-md text-stone-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>

      {/* Add item */}
      <form onSubmit={handleAdd} className="mt-3 flex items-center gap-1.5">
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          maxLength={60}
          placeholder="준비물 추가 (예: 보급용 물, 예비 양말)"
          aria-label="준비물 추가"
          className="glass-input flex-1 min-w-0 h-9 px-3 rounded-xl text-xs font-medium"
        />
        <button
          type="submit"
          disabled={!newLabel.trim()}
          className="h-9 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>추가</span>
        </button>
      </form>

      <p className="mt-2 text-[10px] text-stone-500 dark:text-stone-400">
        체크 상태는 이 기기(localStorage)에 대회별로 저장됩니다 · D-3부터 출발까지 자동 표시
      </p>
    </section>
  );
};
