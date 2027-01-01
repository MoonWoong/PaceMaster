import { getLocalItem, setLocalItem } from './firebase';

/**
 * 대회 출발 준비물 체크리스트 (D-3 ~ 출발)
 * - 새 Firestore 컬렉션을 만들지 않고 localStorage에 대회별로 안전 저장한다.
 *   (기존 firestore.rules와 무관하게 동작 — 규칙을 깨뜨리지 않음)
 */

export interface RaceChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  isCustom?: boolean;
}

type ChecklistStore = Record<string, RaceChecklistItem[]>;

// getLocalItem/setLocalItem 이 내부에서 `pace_master_${key}` 접두사를 붙인다.
const CHECKLIST_STORE_KEY = 'race_checklists';

export const RACE_CHECKLIST_TEMPLATE: { id: string; label: string }[] = [
  { id: 'tpl_bib', label: '배번 (가슴 번호표)' },
  { id: 'tpl_pins', label: '안전핀 (4개)' },
  { id: 'tpl_gel', label: '에너지젤 (4~5개)' },
  { id: 'tpl_vaseline', label: '바세린 (사타구니·유두)' },
  { id: 'tpl_socks', label: '러닝 양말' },
  { id: 'tpl_watch', label: '워치 충전 (전날 100%)' },
  { id: 'tpl_transport', label: '이동 교통편·집결 시각 확인' },
];

function isChecklistItem(v: unknown): v is RaceChecklistItem {
  if (!v || typeof v !== 'object') return false;
  const it = v as Partial<RaceChecklistItem>;
  return typeof it.id === 'string' && typeof it.label === 'string' && typeof it.checked === 'boolean';
}

function normalizeItems(raw: unknown): RaceChecklistItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items = raw.filter(isChecklistItem).map((it) => ({
    id: it.id,
    label: it.label,
    checked: !!it.checked,
    isCustom: !!it.isCustom,
  }));
  return items;
}

function readStore(): ChecklistStore {
  try {
    const raw = getLocalItem<unknown>(CHECKLIST_STORE_KEY, {});
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as ChecklistStore;
  } catch {
    return {};
  }
}

function writeStore(store: ChecklistStore): void {
  try {
    setLocalItem(CHECKLIST_STORE_KEY, store);
  } catch {
    // 저장 실패(사파리 프라이빗 모드·용량 초과 등)해도 화면은 계속 동작하도록 조용히 무시
  }
}

/** 대회별 기본 템플릿 생성 (배번호가 등록돼 있으면 라벨에 함께 표시) */
export function createTemplateChecklist(bibNumber?: string): RaceChecklistItem[] {
  const bib = (bibNumber || '').trim();
  return RACE_CHECKLIST_TEMPLATE.map((t) => ({
    id: t.id,
    label:
      t.id === 'tpl_bib' && bib
        ? `배번 (가슴 번호표 · ${bib})`
        : t.label,
    checked: false,
    isCustom: false,
  }));
}

/** 저장된 대회 체크리스트 불러오기 (없으면 템플릿) */
export function loadRaceChecklist(raceId: string, bibNumber?: string): RaceChecklistItem[] {
  const store = readStore();
  const saved = normalizeItems(store[raceId]);
  if (saved) return saved;
  return createTemplateChecklist(bibNumber);
}

export function saveRaceChecklist(raceId: string, items: RaceChecklistItem[]): void {
  const store = readStore();
  store[raceId] = items;
  writeStore(store);
}

/** 대회 체크리스트를 기본 템플릿으로 되돌린다 */
export function resetRaceChecklist(raceId: string, bibNumber?: string): RaceChecklistItem[] {
  const store = readStore();
  delete store[raceId];
  writeStore(store);
  return createTemplateChecklist(bibNumber);
}

export function makeChecklistItemId(): string {
  return `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
