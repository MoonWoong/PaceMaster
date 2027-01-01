import React, { useMemo } from 'react';
import { Footprints, ChevronRight } from 'lucide-react';
import { RunningShoe } from '../types';
import { getShoeLifecycleAlerts } from '../lib/shoeLifecycle';
import { ShoeLifecycleBadge } from './ShoeLifecycleBadge';

interface ShoeLifecycleAlertStripProps {
  shoes: RunningShoe[];
  onNavigateToShoes?: () => void;
}

/**
 * 대시보드 상단 러닝화 수명 알림 스트립
 * - 마일리지 80%(교체 준비) · 100%(은퇴 권장) 도달 시에만 표시된다.
 */
export const ShoeLifecycleAlertStrip: React.FC<ShoeLifecycleAlertStripProps> = ({
  shoes,
  onNavigateToShoes,
}) => {
  const alerts = useMemo(() => getShoeLifecycleAlerts(shoes || []), [shoes]);

  if (alerts.totalAlerts === 0) return null;

  const hasRetire = alerts.retireRecommended.length > 0;

  return (
    <div
      role="status"
      aria-label="러닝화 수명 알림"
      className={`w-full mb-2 sm:mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl border px-3 py-2 shadow-xs ${
        hasRetire
          ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/95 dark:bg-rose-950/40'
          : 'border-orange-300 dark:border-orange-800/80 bg-orange-50/95 dark:bg-orange-950/40'
      }`}
    >
      <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-extrabold text-stone-800 dark:text-stone-100 whitespace-nowrap shrink-0">
        <Footprints
          className={`w-3.5 h-3.5 ${hasRetire ? 'text-rose-700 dark:text-rose-400' : 'text-orange-700 dark:text-orange-400'}`}
          aria-hidden="true"
        />
        <span>러닝화 수명 알림</span>
      </span>

      <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
        {alerts.retireRecommended.map((info) => (
          <span
            key={`retire_${info.shoeId}`}
            className="inline-flex items-center gap-1.5 max-w-full rounded-lg border border-rose-300 dark:border-rose-800 bg-white/85 dark:bg-stone-900/70 pl-1.5 pr-2 py-0.5 text-[11px] text-stone-800 dark:text-stone-100"
          >
            <ShoeLifecycleBadge stage="retire_recommended" wearPct={info.wearPct} size="xs" />
            <span className="font-semibold truncate max-w-[150px] sm:max-w-[220px]">{info.shoeName}</span>
            <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400 whitespace-nowrap">
              {info.mileageKm.toFixed(0)}/{info.maxMileageKm}km
            </span>
          </span>
        ))}

        {alerts.replaceSoon.map((info) => (
          <span
            key={`soon_${info.shoeId}`}
            className="inline-flex items-center gap-1.5 max-w-full rounded-lg border border-orange-300 dark:border-orange-800 bg-white/85 dark:bg-stone-900/70 pl-1.5 pr-2 py-0.5 text-[11px] text-stone-800 dark:text-stone-100"
          >
            <ShoeLifecycleBadge stage="replace_soon" wearPct={info.wearPct} size="xs" />
            <span className="font-semibold truncate max-w-[150px] sm:max-w-[220px]">{info.shoeName}</span>
            <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400 whitespace-nowrap">
              {info.mileageKm.toFixed(0)}/{info.maxMileageKm}km
            </span>
          </span>
        ))}
      </div>

      {onNavigateToShoes && (
        <button
          type="button"
          onClick={onNavigateToShoes}
          className="inline-flex items-center gap-0.5 shrink-0 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:underline cursor-pointer"
        >
          <span>러닝화 관리</span>
          <ChevronRight className="w-3 h-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
