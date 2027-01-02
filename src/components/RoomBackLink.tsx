import React, { useMemo } from 'react';

/**
 * M's Record(넓은 방) 복귀 링크
 * - 문구: ← M's Room으로 (VocalMaster·CourseMaster·todo.html과 통일)
 * - 호스트 자동 분기: *.netlify.app → msrecord.netlify.app / 그 외(기본) → msrecord.vercel.app
 * - iframe 내부(영화관 모드)에서는 자동 숨김
 */
export function isInsideIframe(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.self !== window.top;
  } catch {
    // 크로스 오리진 부모 프레임에서 접근이 막히면 iframe 내부로 간주
    return true;
  }
}

export function getMsRoomUrl(hostname?: string): string {
  const host =
    (hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
      ? window.location.hostname
      : ''
    ).toLowerCase();
  return host === 'netlify.app' || host.endsWith('.netlify.app')
    ? 'https://msrecord.netlify.app/'
    : 'https://msrecord.vercel.app/';
}

export const RoomBackLink: React.FC = () => {
  const inFrame = useMemo(() => isInsideIframe(), []);
  if (inFrame) return null;

  return (
    <nav aria-label="M's Room 복귀 링크" className="w-full mb-2 sm:mb-3 flex items-center">
      <a
        href={getMsRoomUrl()}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-stone-300/90 dark:border-stone-700 bg-white/90 dark:bg-stone-900/90 text-xs sm:text-[13px] font-semibold text-stone-700 dark:text-stone-200 shadow-xs hover:-translate-y-px hover:border-emerald-500 dark:hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-all no-underline"
      >
        ← M's Room으로
      </a>
    </nav>
  );
};
