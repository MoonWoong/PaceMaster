/**
 * Asia/Seoul(KST, UTC+9) 기준 날짜 유틸리티
 *
 * · 대회 일정·주간 훈련 계획·백업 파일명은 모두 한국 달력 날짜(YYYY-MM-DD) 기준이다.
 * · 브라우저/서버의 시간대 설정과 무관하게 KST 달력 날짜로 계산하도록 단일화한다.
 *   (서머타임이 없는 UTC+9 고정 오프셋이라 단순 덧셈으로 변환한다.)
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface KstParts {
  year: number;
  month: number; // 1~12
  day: number; // 1~31
  hours: number; // 0~23
  minutes: number; // 0~59
  dayOfWeek: number; // 0=일요일 ~ 6=토요일
}

/** 절대 시각(Date) → KST 달력 성분 */
export function getKstParts(d: Date = new Date()): KstParts {
  const shifted = new Date(d.getTime() + KST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    dayOfWeek: shifted.getUTCDay(),
  };
}

/** KST 오늘 날짜 "YYYY-MM-DD" */
export function getKstTodayDateStr(now: Date = new Date()): string {
  const p = getKstParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** KST 현재 시각 "HH:MM" (24시간제) */
export function getKstHhMm(now: Date = new Date()): string {
  const p = getKstParts(now);
  return `${pad2(p.hours)}:${pad2(p.minutes)}`;
}

/** "YYYY-MM-DD" 가 실제 달력에 존재하는 날짜인지 */
export function isValidYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** "YYYY-MM-DD" 에 일수를 더한 달력 날짜 "YYYY-MM-DD" (시간대 영향 없음) */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + Math.trunc(days) * MS_PER_DAY);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** KST 오늘(now)이 속한 주의 월요일 "YYYY-MM-DD" (월요일 시작) */
export function getKstMondayYmd(now: Date = new Date()): string {
  const p = getKstParts(now);
  const todayYmd = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  const diff = p.dayOfWeek === 0 ? -6 : 1 - p.dayOfWeek;
  return addDaysYmd(todayYmd, diff);
}

/** "YYYY-MM-DD" KST 자정의 절대 시각(ms) */
export function ymdToKstMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - KST_OFFSET_MS;
}

/**
 * 훈련 세션 날짜 문자열(점·슬래시·뒤쪽 타임스탬프 허용)에서 "YYYY-MM-DD"만 꺼낸다.
 * 날짜로 읽을 수 없으면 null.
 */
export function normalizeYmd(raw?: string | null): string | null {
  if (!raw) return null;
  const m = String(raw)
    .trim()
    .replace(/[./]/g, '-')
    .match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const ymd = `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}`;
  return isValidYmd(ymd) ? ymd : null;
}
