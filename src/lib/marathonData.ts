import { MarathonEvent } from '../types';
import SCRAPED_RACES_DATA from '../data/scrapedMarathons.json';
import RACES_META from '../data/racesMeta.json';
import provisionedConfig from '../../firebase-applet-config.json';

/**
 * Curated major premier marathon races
 */
const PREMIER_MARATHON_RACES: MarathonEvent[] = [
  {
    id: 'race-gyeongju-cherry-2027',
    title: '2027 제34회 경주 벚꽃 마라톤대회 (Gyeongju Cherry Blossom Marathon)',
    date: '2027-04-10',
    dayOfWeek: '토요일',
    region: '경상/대구/부산',
    courses: ['풀', '하프', '10K', '5K'],
    location: '경북 경주시 보문관광단지 헬기장 ~ 첨성대 벚꽃 코스',
    websiteUrl: 'https://cherrymarathon.com',
    status: '접수예정',
  },
  {
    id: 'race-gyeongju-intl-2027',
    title: '2027 동아일보 경주국제마라톤대회 (Gyeongju International Marathon)',
    date: '2027-10-17',
    dayOfWeek: '일요일',
    region: '경상/대구/부산',
    courses: ['풀', '하프', '10K', '5K'],
    location: '경북 경주시 시민운동장 및 시내 일원',
    websiteUrl: 'https://gyeongju-marathon.com',
    status: '접수예정',
  },
  {
    id: 'race-jtbc-2026',
    title: '2026 JTBC 서울 마라톤 (JTBC Seoul Marathon)',
    date: '2026-11-01',
    dayOfWeek: '일요일',
    region: '서울',
    courses: ['풀', '10K'],
    location: '서울 상암월드컵경기장 ~ 잠실종합운동장',
    websiteUrl: 'https://marathon.jtbc.com',
    status: '접수마감',
  },
  {
    id: 'race-chuncheon-2026',
    title: '2026 조선일보 춘천마라톤 (조마)',
    date: '2026-10-25',
    dayOfWeek: '일요일',
    region: '강원',
    courses: ['풀', '10K'],
    location: '강원 춘천시 공지천교 의암호 순환코스',
    websiteUrl: 'https://marathon.chosun.com',
    status: '마감임박',
  },
  {
    id: 'race-songdo-2026',
    title: '제15회 인천 송도국제마라톤대회',
    date: '2026-10-11',
    dayOfWeek: '일요일',
    region: '경기/인천',
    courses: ['하프', '10K', '5K'],
    location: '인천 연수구 송도 센트럴파크 일원',
    websiteUrl: 'http://www.songdorun.com',
    status: '접수중',
  },
  {
    id: 'race-gyeonggi-peace-2026',
    title: '2026 DMZ 평화통일 마라톤 대회',
    date: '2026-10-18',
    dayOfWeek: '일요일',
    region: '경기/인천',
    courses: ['풀', '하프', '10K', '5K'],
    location: '경기 파주시 임진각 평화누리 광장',
    websiteUrl: 'http://www.dmzpeace.co.kr',
    status: '접수중',
  },
  {
    id: 'race-daegu-2027',
    title: '2027 대구국제마라톤대회 (World Athletics Gold Label)',
    date: '2027-04-04',
    dayOfWeek: '일요일',
    region: '경상/대구/부산',
    courses: ['풀', '하프', '10K'],
    location: '대구 스타디움 및 시내 일원',
    websiteUrl: 'https://www.daegurace.com',
    status: '접수예정',
  },
  {
    id: 'race-seoul-donga-2027',
    title: '2027 동아일보 서울마라톤 (Seoul Marathon Platinum Label)',
    date: '2027-03-21',
    dayOfWeek: '일요일',
    region: '서울',
    courses: ['풀', '10K'],
    location: '서울 광화문 광장 ~ 잠실종합운동장',
    websiteUrl: 'https://seoul-marathon.com',
    status: '접수예정',
  },
  {
    id: 'race-daejeon-2026',
    title: '제23회 대전 3대하천 마라톤대회',
    date: '2026-10-31',
    dayOfWeek: '토요일',
    region: '충청/대전',
    courses: ['하프', '10K', '5K'],
    location: '대전 엑스포 시민광장 갑천변',
    websiteUrl: 'http://www.djmarathon.co.kr',
    status: '접수중',
  },
  {
    id: 'race-jeju-2026',
    title: '제21회 제주 감귤 국제마라톤대회',
    date: '2026-11-22',
    dayOfWeek: '일요일',
    region: '제주',
    courses: ['풀', '하프', '10K', '5K'],
    location: '제주 종합경기장 주경기장',
    websiteUrl: 'http://marathon.hallailbo.co.kr',
    status: '접수중',
  },
  {
    id: 'race-gwangju-2026',
    title: '2026 빛고을 광주 평화마라톤',
    date: '2026-11-14',
    dayOfWeek: '토요일',
    region: '전라/광주',
    courses: ['하프', '10K', '5K'],
    location: '광주 광산구 영산강변 자전거도로 일원',
    websiteUrl: 'http://www.gjmarathon.or.kr',
    status: '접수중',
  },
  {
    id: 'race-busan-beach-2026',
    title: '2026 부산 바다 하프마라톤 (광안대교 러닝)',
    date: '2026-10-24',
    dayOfWeek: '토요일',
    region: '경상/대구/부산',
    courses: ['하프', '10K', '5K'],
    location: '부산 벡스코 및 광안대교 상층부',
    websiteUrl: 'http://marathon.busan.com',
    status: '마감임박',
  },
];

/**
 * Clean & normalize title for deduplication comparison
 */
function normalizeTitle(title: string): string {
  return title
    .replace(/제\s*\d+\s*회/g, '')
    .replace(/202[5-7]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * Get today's local date string formatted as YYYY-MM-DD
 */
export function getTodayDateStr(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Combined and deduplicated list of upcoming marathon races strictly from live scraped MarathonGo data
 * Filtered to strictly exclude all past events (date >= today)
 */
function buildCombinedRaces(): MarathonEvent[] {
  const todayStr = getTodayDateStr();
  const seenTitles = new Set<string>();
  const combined: MarathonEvent[] = [];

  // Add scraped live races from MarathonGo (strictly today and future only)
  const typedScraped = (SCRAPED_RACES_DATA as MarathonEvent[]) || [];
  for (const r of typedScraped) {
    if (r.date >= todayStr) {
      const key = `${normalizeTitle(r.title)}_${r.date}`;
      if (!seenTitles.has(key)) {
        seenTitles.add(key);
        combined.push(r);
      }
    }
  }

  // Sort by date ascending (closest upcoming first)
  return combined.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

export const MOCK_MARATHON_RACES: MarathonEvent[] = buildCombinedRaces();

/** 대회 일정 데이터 묶음 (목록 + 최근 갱신일) */
export interface MarathonRaceDataset {
  races: MarathonEvent[];
  updatedAt: string | null;
}

// 1순위: Firestore 문서 marathon_catalog/latest (매일 자동 갱신분이 저장되는 곳)
// 2순위: GitHub 저장소의 마지막 커밋 스냅샷 (예전 자동 커밋 시절의 fallback)
// 3순위: 앱 빌드에 포함된 JSON (getBundledRaceDataset)
const RACES_REMOTE_BASE =
  'https://raw.githubusercontent.com/MoonWoong/PaceMaster/main/src/data';
const RACES_FIRESTORE_COLLECTION = 'marathon_catalog';
const RACES_FIRESTORE_DOC_ID = 'latest';
const RACES_FIRESTORE_PROJECT_ID = provisionedConfig.projectId || '';
const RACES_FIRESTORE_DATABASE_ID = provisionedConfig.firestoreDatabaseId || '(default)';
const RACES_FIRESTORE_API_KEY = provisionedConfig.apiKey || '';
const RACES_CACHE_KEY = 'pacemaster.racesDataset.v1';
const RACES_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6시간

/** 앱 빌드 시 포함된 대회 일정 (자동 갱신 실패 시 그대로 사용) */
export function getBundledRaceDataset(): MarathonRaceDataset {
  return {
    races: MOCK_MARATHON_RACES,
    updatedAt: typeof RACES_META?.updatedAt === 'string' ? RACES_META.updatedAt : null,
  };
}

function isValidRace(value: unknown): value is MarathonEvent {
  if (!value || typeof value !== 'object') return false;
  const race = value as Partial<MarathonEvent>;
  return (
    typeof race.id === 'string' &&
    typeof race.title === 'string' &&
    typeof race.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(race.date) &&
    Array.isArray(race.courses)
  );
}

function dedupeUpcoming(races: MarathonEvent[]): MarathonEvent[] {
  const todayStr = getTodayDateStr();
  const seen = new Set<string>();
  const result: MarathonEvent[] = [];
  for (const race of races) {
    if (!race || race.date < todayStr) continue;
    const key = `${normalizeTitle(race.title)}_${race.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(race);
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

function readCachedDataset(): MarathonRaceDataset | null {
  try {
    const raw = localStorage.getItem(RACES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; races?: unknown; updatedAt?: unknown };
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > RACES_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.races)) return null;
    return {
      races: dedupeUpcoming(parsed.races.filter(isValidRace)),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}

function writeCachedDataset(dataset: MarathonRaceDataset): void {
  try {
    localStorage.setItem(
      RACES_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), updatedAt: dataset.updatedAt, races: dataset.races })
    );
  } catch {
    // 저장 공간이 없으면 캐시를 건너뛴다.
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Firestore REST 응답 문서(fields.racesJson)를 대회 일정 묶음으로 바꾼다.
 * 형식이 맞지 않으면 null을 돌려준다.
 */
export function parseFirestoreRaceDataset(raw: unknown): MarathonRaceDataset | null {
  if (!raw || typeof raw !== 'object') return null;
  const fields = (raw as { fields?: Record<string, { stringValue?: unknown }> }).fields;
  if (!fields || typeof fields !== 'object') return null;
  const racesJsonField = fields.racesJson;
  if (!racesJsonField || typeof racesJsonField.stringValue !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(racesJsonField.stringValue);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const races = dedupeUpcoming(parsed.filter(isValidRace));
  if (races.length < 10) return null;
  const updatedAtField = fields.updatedAt;
  const updatedAt =
    updatedAtField && typeof updatedAtField.stringValue === 'string' ? updatedAtField.stringValue : null;
  return { races, updatedAt };
}

async function fetchFirestoreRaceDataset(): Promise<MarathonRaceDataset | null> {
  if (!RACES_FIRESTORE_PROJECT_ID || !RACES_FIRESTORE_API_KEY) return null;
  const url =
    `https://firestore.googleapis.com/v1/projects/${RACES_FIRESTORE_PROJECT_ID}` +
    `/databases/${RACES_FIRESTORE_DATABASE_ID}/documents/` +
    `${RACES_FIRESTORE_COLLECTION}/${RACES_FIRESTORE_DOC_ID}?key=${RACES_FIRESTORE_API_KEY}`;
  try {
    const raw = await fetchJson(url);
    return parseFirestoreRaceDataset(raw);
  } catch {
    return null;
  }
}

async function fetchGithubRaceDataset(): Promise<MarathonRaceDataset | null> {
  const cacheKey = `?d=${getTodayDateStr()}`;
  try {
    const [racesRaw, metaRaw] = await Promise.all([
      fetchJson(`${RACES_REMOTE_BASE}/scrapedMarathons.json${cacheKey}`),
      fetchJson(`${RACES_REMOTE_BASE}/racesMeta.json${cacheKey}`),
    ]);
    if (!Array.isArray(racesRaw)) return null;
    const races = dedupeUpcoming(racesRaw.filter(isValidRace));
    if (races.length < 10) return null;
    const meta = metaRaw as { updatedAt?: unknown } | null;
    return {
      races,
      updatedAt: meta && typeof meta.updatedAt === 'string' ? meta.updatedAt : null,
    };
  } catch {
    return null;
  }
}

/**
 * 매일 자동 갱신되는 최신 대회 일정을 가져온다.
 * Firestore marathon_catalog/latest 를 먼저 읽고, 실패하면 GitHub 스냅샷 → 앱 내장 데이터 순으로 떨어지며,
 * 모두 실패하면 null을 돌려준다(호출부가 앱 내장 일정을 그대로 유지).
 */
export async function fetchLatestRaceDataset(): Promise<MarathonRaceDataset | null> {
  const cached = readCachedDataset();
  if (cached) return cached;

  const dataset =
    (await fetchFirestoreRaceDataset()) || (await fetchGithubRaceDataset());
  if (!dataset) return null;
  writeCachedDataset(dataset);
  return dataset;
}

export interface MarathonFilterOptions {
  selectedRegions: string[];
  selectedCourses: string[];
  selectedDays: string[];
  searchQuery: string;
  scopeFilter?: '전체' | '국내' | '해외';
  statusFilter?: '전체' | '접수중' | '접수예정';
}

/**
 * Filter marathon races strictly excluding past dates (< today) and applying criteria
 */
export function getFilteredMarathons(
  races: MarathonEvent[],
  filters: MarathonFilterOptions,
  referenceDateStr?: string
): MarathonEvent[] {
  const todayDefault = getTodayDateStr();
  const refClean = (referenceDateStr || todayDefault).split('T')[0];
  const [ry, rm, rd] = refClean.split('-').map(Number);
  const refDate = new Date(ry, (rm || 1) - 1, rd || 1, 0, 0, 0, 0);

  const hasSearch = Boolean(filters.searchQuery && filters.searchQuery.trim().length > 0);
  const scope = filters.scopeFilter || '국내'; // Default to domestic like MarathonGo domestic schedule
  const status = filters.statusFilter || '전체';

  return races.filter((race) => {
    // 1. Strictly exclude past dates (< today)
    const raceClean = race.date.split('T')[0];
    const [ry2, rm2, rd2] = raceClean.split('-').map(Number);
    const raceDate = new Date(ry2, (rm2 || 1) - 1, rd2 || 1, 0, 0, 0, 0);
    if (raceDate < refDate) {
      return false;
    }

    // 2. Scope filter (국내 vs 해외)
    if (scope === '국내') {
      if (race.isOverseas || race.region === '해외') return false;
    } else if (scope === '해외') {
      if (!race.isOverseas && race.region !== '해외') return false;
    }

    // 3. Status filter
    if (status !== '전체') {
      if (status === '접수중' && race.status !== '접수중') return false;
      if (status === '접수예정' && race.status !== '접수예정') return false;
    }

    // 4. Region filter
    if (
      filters.selectedRegions.length > 0 &&
      !filters.selectedRegions.includes(race.region)
    ) {
      return false;
    }

    // 5. Course filter
    if (filters.selectedCourses.length > 0) {
      const hasCourse = race.courses.some((c) =>
        filters.selectedCourses.includes(c)
      );
      if (!hasCourse) return false;
    }

    // 6. Day of week filter
    if (
      filters.selectedDays.length > 0 &&
      !filters.selectedDays.includes(race.dayOfWeek)
    ) {
      return false;
    }

    // 7. Search query (matches title, location, host, day of week)
    if (hasSearch) {
      const query = filters.searchQuery.toLowerCase().trim();
      const matchTitle = race.title.toLowerCase().includes(query);
      const matchLoc = race.location.toLowerCase().includes(query);
      const matchHost = (race.host || '').toLowerCase().includes(query);
      const matchDay =
        race.dayOfWeek.toLowerCase().includes(query) ||
        (query.length === 1 && race.dayOfWeek.startsWith(query)) ||
        (query.endsWith('요') && race.dayOfWeek.startsWith(query.slice(0, 1)));
      if (!matchTitle && !matchLoc && !matchHost && !matchDay) return false;
    }

    return true;
  });
}

/**
 * Calculate D-day string and numeric value based dynamically on today's local date
 */
export function calculateDDay(
  targetDateStr: string,
  currentDateStr?: string
): { text: string; daysDiff: number; isPassed: boolean; isToday: boolean } {
  if (!targetDateStr) {
    return { text: '-', daysDiff: 0, isPassed: false, isToday: false };
  }

  // Parse target date YYYY-MM-DD
  const targetClean = targetDateStr.split('T')[0];
  const [tYear, tMonth, tDay] = targetClean.split('-').map(Number);
  const target = new Date(tYear, (tMonth || 1) - 1, tDay || 1, 0, 0, 0, 0);

  // Current date (today by default in local time)
  let current: Date;
  if (currentDateStr) {
    const currentClean = currentDateStr.split('T')[0];
    const [cYear, cMonth, cDay] = currentClean.split('-').map(Number);
    current = new Date(cYear, (cMonth || 1) - 1, cDay || 1, 0, 0, 0, 0);
  } else {
    const now = new Date();
    current = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }

  const diffMs = target.getTime() - current.getTime();
  const daysDiff = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (daysDiff === 0) {
    return { text: 'D-Day', daysDiff: 0, isPassed: false, isToday: true };
  } else if (daysDiff > 0) {
    return { text: `D-${daysDiff}`, daysDiff, isPassed: false, isToday: false };
  } else {
    return { text: `D+${Math.abs(daysDiff)}`, daysDiff, isPassed: true, isToday: false };
  }
}
