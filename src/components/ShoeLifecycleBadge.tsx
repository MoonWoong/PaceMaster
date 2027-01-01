import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { ShoeLifecycleStage } from '../lib/shoeLifecycle';

interface ShoeLifecycleBadgeProps {
  stage?: ShoeLifecycleStage;
  wearPct?: number;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * 러닝화 수명 단계 배지
 * - 교체 준비 (80% 이상): 주황
 * - 은퇴 권장 (100% 이상·은퇴 표시): 로즈/버건디
 */
export const ShoeLifecycleBadge: React.FC<ShoeLifecycleBadgeProps> = ({
  stage,
  wearPct,
  size = 'xs',
  className = '',
}) => {
  if (!stage || stage === 'ok') return null;

  const isRetire = stage === 'retire_recommended';
  const label = isRetire ? '은퇴 권장' : '교체 준비';
  const pctLabel = typeof wearPct === 'number' ? ` ${wearPct}%` : '';

  const sizeCls =
    size === 'sm'
      ? 'text-[11px] px-2 py-0.5 rounded-md gap-1'
      : 'text-[10px] px-1.5 py-0.2 rounded gap-0.5';

  const colorCls = isRetire
    ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-bold'
    : 'bg-orange-100 dark:bg-orange-950/70 text-orange-900 dark:text-orange-300 border border-orange-300 dark:border-orange-800 font-bold';

  return (
    <span
      title={
        isRetire
          ? `러닝화 수명 100% 도달 — 은퇴(교체) 권장${pctLabel}`
          : `러닝화 수명 80% 도달 — 교체 준비${pctLabel}`
      }
      className={`inline-flex items-center whitespace-nowrap leading-tight ${sizeCls} ${colorCls} ${className}`}
    >
      {isRetire ? (
        <ShieldAlert className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
      ) : (
        <AlertTriangle className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
      )}
      <span>
        {label}
        {pctLabel}
      </span>
    </span>
  );
};
