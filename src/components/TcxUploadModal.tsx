import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Upload,
  CheckCircle2,
  AlertCircle,
  Save,
  MapPin,
} from 'lucide-react';
import { RunningShoe, TrainingSession, HrZoneSeconds } from '../types';
import { parseTcx, ParsedTcx } from '../lib/tcx';
import { calculateHeartRateZones } from '../lib/vdot';
import { verifyRunnerSecurityKey } from '../lib/security';

export interface TcxUploadModalProps {
  isOpen: boolean;
  initialFile?: File | null;
  shoes: RunningShoe[];
  existingSessions: TrainingSession[];
  maxHr?: number;
  thresholdHr?: number;
  onOverwrite: (sessionId: string, updates: Partial<TrainingSession>) => Promise<void>;
  onAddNew: (sessionData: Omit<TrainingSession, 'id' | 'createdAt'>) => Promise<void>;
  onClose: () => void;
}

const ZONE_KEYS: (keyof HrZoneSeconds)[] = ['z1', 'z2', 'z3', 'z4', 'z5'];
const ZONE_SHORT_NAMES = ['회복', '유산소', '템포', '역치', '무산소'];

function formatDurationCompact(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s === 0) return '0초';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return rem > 0 ? `${m}분 ${rem}초` : `${m}분`;
  return `${rem}초`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) cleaned[k] = v;
  }
  return cleaned as Partial<T>;
}

/** 평면 좌표 [lat, lng, ...] → 종횡비 보정된 미니 SVG 경로 */
const RouteMiniSvg: React.FC<{ route: number[] }> = ({ route }) => {
  const pathData = useMemo(() => {
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < route.length; i += 2) {
      pts.push([route[i], route[i + 1]]);
    }
    if (pts.length < 2) return null;

    const avgLat = pts.reduce((acc, p) => acc + p[0], 0) / pts.length;
    const lonScale = Math.cos((avgLat * Math.PI) / 180) || 1;

    const xs = pts.map((p) => p[1] * lonScale);
    const ys = pts.map((p) => p[0]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const W = 280;
    const H = 148;
    const PAD = 16;
    const spanX = Math.max(maxX - minX, 1e-6);
    const spanY = Math.max(maxY - minY, 1e-6);
    const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY);
    const offsetX = (W - spanX * scale) / 2;
    const offsetY = (H - spanY * scale) / 2;

    const mapped = pts.map((_, idx) => {
      const x = offsetX + (xs[idx] - minX) * scale;
      const y = H - offsetY - (ys[idx] - minY) * scale;
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as const;
    });

    const d = mapped
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p[0]},${p[1]}`)
      .join(' ');

    return {
      d,
      start: mapped[0],
      end: mapped[mapped.length - 1],
      width: W,
      height: H,
    };
  }, [route]);

  if (!pathData) return null;

  return (
    <svg
      viewBox={`0 0 ${pathData.width} ${pathData.height}`}
      className="w-full h-36 bg-stone-50 dark:bg-stone-950 rounded-xl border border-stone-200 dark:border-stone-800"
      role="img"
      aria-label="TCX GPS 코스 미리보기"
    >
      <path
        d={pathData.d}
        fill="none"
        stroke="#059669"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={pathData.start[0]}
        cy={pathData.start[1]}
        r="4"
        fill="#10b981"
        stroke="#ffffff"
        strokeWidth="1.5"
      />
      <circle
        cx={pathData.end[0]}
        cy={pathData.end[1]}
        r="4"
        fill="#e11d48"
        stroke="#ffffff"
        strokeWidth="1.5"
      />
    </svg>
  );
};

export const TcxUploadModal: React.FC<TcxUploadModalProps> = ({
  isOpen,
  initialFile,
  shoes,
  existingSessions,
  maxHr,
  thresholdHr,
  onOverwrite,
  onAddNew,
  onClose,
}) => {
  const [fileName, setFileName] = useState<string>('');
  const [parsed, setParsed] = useState<ParsedTcx | null>(null);
  const [parseError, setParseError] = useState<string>('');
  const [isReading, setIsReading] = useState(false);

  const [saveMode, setSaveMode] = useState<'overwrite' | 'add'>('add');
  const [targetSessionId, setTargetSessionId] = useState<string>('');
  const [titleInput, setTitleInput] = useState<string>('');
  const [selectedShoeId, setSelectedShoeId] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>('');
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string>('');

  const effectiveMaxHr = maxHr && maxHr > 0 ? maxHr : 190;
  const effectiveThresholdHr = thresholdHr && thresholdHr > 0 ? thresholdHr : undefined;

  const zoneDefs = useMemo(
    () => calculateHeartRateZones(effectiveMaxHr, effectiveThresholdHr),
    [effectiveMaxHr, effectiveThresholdHr]
  );

  // 같은 날짜 기존 세션 목록
  const sameDateSessions = useMemo(() => {
    if (!parsed) return [];
    return existingSessions.filter((s) => s.date === parsed.date);
  }, [existingSessions, parsed]);

  const selectedExistingSession = useMemo(() => {
    if (!sameDateSessions.length) return undefined;
    return (
      sameDateSessions.find((s) => s.id === targetSessionId) || sameDateSessions[0]
    );
  }, [sameDateSessions, targetSessionId]);

  // 파일 파싱 공통 함수
  const handleSelectFile = async (file: File) => {
    setFileName(file.name);
    setParseError('');
    setSaveError('');
    setSaveSuccessMessage('');
    setIsReading(true);

    try {
      const xml = await file.text();
      const result = parseTcx(xml, {
        maxHr: effectiveMaxHr,
        thresholdHr: effectiveThresholdHr,
      });
      setParsed(result);

      const matches = existingSessions.filter((s) => s.date === result.date);
      if (matches.length > 0) {
        // 거리가 가장 가까운 기존 세션을 우선 대상 선택
        const bestMatch = [...matches].sort(
          (a, b) =>
            Math.abs((a.totalDistanceKm || 0) - result.totalDistanceKm) -
            Math.abs((b.totalDistanceKm || 0) - result.totalDistanceKm)
        )[0];
        setSaveMode('overwrite');
        setTargetSessionId(bestMatch.id);
        setTitleInput(result.title || bestMatch.title || `${result.date} 러닝`);
        setSelectedShoeId(bestMatch.shoeId || '');
      } else {
        setSaveMode('add');
        setTargetSessionId('');
        setTitleInput(result.title || `${result.date} 러닝`);
        setSelectedShoeId('');
      }
    } catch (err) {
      setParsed(null);
      setParseError(
        err instanceof Error ? err.message : 'TCX 파일을 파싱하는 중 오류가 발생했습니다.'
      );
    } finally {
      setIsReading(false);
    }
  };

  // initialFile prop 전달 시 자동 파싱
  useEffect(() => {
    if (!isOpen) return;
    if (initialFile) {
      handleSelectFile(initialFile);
    } else {
      setFileName('');
      setParsed(null);
      setParseError('');
      setSaveError('');
      setSaveSuccessMessage('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialFile]);

  // 모드 전환 / 덮어쓰기 대상 변경 시 제목·러닝화 기본값 동기화
  const handleModeChange = (nextMode: 'overwrite' | 'add') => {
    setSaveMode(nextMode);
    if (!parsed) return;
    if (nextMode === 'overwrite' && selectedExistingSession) {
      setTitleInput(parsed.title || selectedExistingSession.title);
      setSelectedShoeId(selectedExistingSession.shoeId || '');
    } else if (nextMode === 'add') {
      setTitleInput(parsed.title || `${parsed.date} 러닝`);
      setSelectedShoeId('');
    }
  };

  const handleTargetSessionChange = (nextId: string) => {
    setTargetSessionId(nextId);
    const matched = sameDateSessions.find((s) => s.id === nextId);
    if (parsed && matched && saveMode === 'overwrite') {
      setTitleInput(parsed.title || matched.title);
      setSelectedShoeId(matched.shoeId || '');
    }
  };

  // 심박존 합계 및 비율 계산
  const hrZoneSummary = useMemo(() => {
    if (!parsed) return { totalSec: 0, percents: [0, 0, 0, 0, 0] };
    const secs = ZONE_KEYS.map((k) => Math.max(0, parsed.hrZoneSeconds[k] || 0));
    const totalSec = secs.reduce((a, b) => a + b, 0);
    if (totalSec <= 0) return { totalSec: 0, percents: [0, 0, 0, 0, 0] };

    const raw = secs.map((s, idx) => {
      const exact = (s / totalSec) * 100;
      const base = Math.floor(exact);
      return { idx, s, base, frac: exact - base };
    });
    let rem = 100 - raw.reduce((a, b) => a + b.base, 0);
    [...raw]
      .sort((a, b) => b.frac - a.frac || b.s - a.s)
      .forEach((item) => {
        if (rem > 0) {
          raw[item.idx].base += 1;
          rem -= 1;
        }
      });

    return { totalSec, percents: raw.map((r) => r.base) };
  }, [parsed]);

  const handleSave = async () => {
    if (!parsed) return;
    setSaveError('');

    const isOverwrite = saveMode === 'overwrite' && Boolean(selectedExistingSession);
    const actionLabel = isOverwrite
      ? `Garmin TCX 데이터로 기존 세션(${selectedExistingSession!.date}) 덮어쓰기`
      : `Garmin TCX 새 훈련 세션(${parsed.date}) 추가`;

    const ok = await verifyRunnerSecurityKey(actionLabel);
    if (!ok) return;

    const chosenShoe = shoes.find((s) => s.id === selectedShoeId);
    const resolvedTitle =
      titleInput.trim() ||
      (isOverwrite
        ? parsed.title || selectedExistingSession!.title
        : parsed.title || `${parsed.date} 러닝`);

    const basePayload = {
      date: parsed.date,
      title: resolvedTitle,
      totalDistanceKm: parsed.totalDistanceKm,
      totalTime: parsed.totalTime,
      avgPace: parsed.avgPace,
      avgHr: parsed.avgHr,
      maxHr: parsed.maxHr,
      laps: parsed.laps,
      route: parsed.route,
      routeElevation: parsed.routeElevation,
      routeMeta: parsed.routeMeta,
      startTime: parsed.startTime,
      hrZoneSeconds: parsed.hrZoneSeconds,
      // 가민 <Notes> 메모는 제목이 아니라 세션 메모(notes)로 보관한다.
      notes: parsed.notes,
    };

    try {
      setIsSaving(true);
      if (isOverwrite && selectedExistingSession) {
        const overwriteUpdates: Partial<TrainingSession> = {
          ...stripUndefined(basePayload),
        };
        if (chosenShoe) {
          overwriteUpdates.shoeId = chosenShoe.id;
          overwriteUpdates.shoeName = chosenShoe.name;
        } else if (
          selectedShoeId === '' &&
          !selectedExistingSession.shoeId &&
          selectedExistingSession.shoeName
        ) {
          // 기존 세션에 shoeName만 텍스트로 저장되어 있던 경우 유지
          overwriteUpdates.shoeName = selectedExistingSession.shoeName;
        }

        await onOverwrite(selectedExistingSession.id, overwriteUpdates);
        setSaveSuccessMessage('기존 세션 대체 완료 · 마일리지 변동 없음');
      } else {
        const newSessionData: Omit<TrainingSession, 'id' | 'createdAt'> = {
          ...(stripUndefined(basePayload) as Omit<TrainingSession, 'id' | 'createdAt'>),
          ...(chosenShoe ? { shoeId: chosenShoe.id, shoeName: chosenShoe.name } : {}),
        };
        await onAddNew(newSessionData);
        setSaveSuccessMessage(
          chosenShoe
            ? `새 세션 추가 완료 · ${chosenShoe.name} +${parsed.totalDistanceKm.toFixed(1)}km 반영`
            : '새 세션 추가 완료'
        );
      }

      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      console.error('TCX Save Error:', err);
      setSaveError(
        err instanceof Error ? err.message : 'TCX 세션 저장 중 오류가 발생했습니다.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-stone-950/75 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-stone-900 dark:text-stone-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-4 bg-stone-50 dark:bg-stone-950/50 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-white tracking-tight">
              Garmin TCX 업로드
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
              {fileName
                ? `${fileName} · 랩·코스·심박존 체류 시간 분석`
                : 'Garmin Connect에서 내보낸 .tcx 파일을 선택해 미리보기 후 반영합니다.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="h-9 px-3 text-xs font-semibold text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-750 border border-stone-300 dark:border-stone-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors">
              <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>{parsed ? '다른 .tcx 선택' : '.tcx 파일 선택'}</span>
              <input
                type="file"
                accept=".tcx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleSelectFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="p-2 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Loading */}
          {isReading && (
            <div className="py-12 text-center space-y-2">
              <div className="inline-block animate-spin rounded-full h-7 w-7 border-2 border-emerald-600 border-t-transparent" />
              <p className="text-xs text-stone-500 dark:text-stone-400">
                TCX XML 데이터를 분석하고 있습니다...
              </p>
            </div>
          )}

          {/* Parse Error */}
          {!isReading && parseError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">TCX 파일을 읽을 수 없습니다</p>
                <p className="mt-0.5 text-rose-700 dark:text-rose-300">{parseError}</p>
              </div>
            </div>
          )}

          {/* Empty state (no file chosen yet) */}
          {!isReading && !parsed && !parseError && (
            <div className="py-14 px-6 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 text-center space-y-3">
              <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
                Garmin Connect TCX 파일을 선택해 주세요
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                활동 상세 페이지 우측 상단 톱니바퀴 → &ldquo;TCX로 내보내기&rdquo;로 받은 `.tcx` 파일에서 랩 스플릿, GPS 경로, 심박존 체류 시간을 자동으로 추출합니다.
              </p>
              <label className="inline-flex items-center gap-2 h-10 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-600 rounded-lg cursor-pointer transition-colors">
                <Upload className="w-4 h-4" />
                <span>.tcx 파일 불러오기</span>
                <input
                  type="file"
                  accept=".tcx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSelectFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}

          {/* Parsed Preview */}
          {!isReading && parsed && (
            <>
              {/* 1. 메타 정보 (날짜 · 시작시각 · 제목 편집) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {parsed.date}
                  </span>
                  {parsed.startTime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>시작 {parsed.startTime} (KST)</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{parsed.laps.length}개 랩</span>
                  <span aria-hidden="true">·</span>
                  <span>GPS {parsed.routeMeta.points}점</span>
                </div>

                <div>
                  <label
                    htmlFor="tcx-title-input"
                    className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1"
                  >
                    훈련 제목
                  </label>
                  <input
                    id="tcx-title-input"
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder="훈련 제목 입력"
                    className="w-full h-10 px-3 rounded-lg bg-white dark:bg-stone-950 border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-900 dark:text-white focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* 2. 요약 메트릭 4열 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-stone-200 dark:border-stone-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-stone-800 bg-stone-50/60 dark:bg-stone-950/40">
                <div className="p-3.5">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">총 거리</div>
                  <div className="text-lg font-bold text-stone-900 dark:text-white font-mono tabular-nums mt-0.5">
                    {parsed.totalDistanceKm.toFixed(2)}
                    <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ml-1">
                      km
                    </span>
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">총 시간</div>
                  <div className="text-lg font-bold text-stone-900 dark:text-white font-mono tabular-nums mt-0.5">
                    {parsed.totalTime}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">평균 페이스</div>
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                    {parsed.avgPace}
                    <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ml-0.5">
                      /km
                    </span>
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    평균 / 최대 심박
                  </div>
                  <div className="text-lg font-bold text-rose-800 dark:text-rose-300 font-mono tabular-nums mt-0.5">
                    {parsed.avgHr > 0 ? `${parsed.avgHr} / ${parsed.maxHr}` : '--'}
                    {parsed.avgHr > 0 && (
                      <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ml-1">
                        bpm
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. 심박존 Z1~Z5 가로 스택 바 + 코스 미니 SVG (2열 배치) */}
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
                {/* 심박존 분포 */}
                <div className="lg:col-span-3 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                      심박존 체류 시간 (Z1~Z5)
                    </h3>
                    <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                      {effectiveThresholdHr
                        ? `LTHR ${effectiveThresholdHr} bpm 기준`
                        : `MaxHR ${effectiveMaxHr} bpm 기준`}
                      {hrZoneSummary.totalSec > 0
                        ? ` · 총 ${formatDurationCompact(hrZoneSummary.totalSec)}`
                        : ''}
                    </span>
                  </div>

                  {hrZoneSummary.totalSec > 0 ? (
                    <>
                      <div className="w-full h-4 rounded-lg overflow-hidden flex bg-stone-200 dark:bg-stone-800">
                        {ZONE_KEYS.map((key, idx) => {
                          const sec = parsed.hrZoneSeconds[key];
                          const pct = (sec / hrZoneSummary.totalSec) * 100;
                          if (pct <= 0) return null;
                          return (
                            <div
                              key={key}
                              style={{
                                width: `${pct}%`,
                                backgroundColor: zoneDefs[idx]?.color,
                              }}
                              title={`Z${idx + 1} ${ZONE_SHORT_NAMES[idx]}: ${sec}초 (${hrZoneSummary.percents[idx]}%)`}
                              className="h-full transition-opacity"
                            />
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-5 gap-2 pt-0.5">
                        {ZONE_KEYS.map((key, idx) => {
                          const sec = parsed.hrZoneSeconds[key];
                          const pct = hrZoneSummary.percents[idx];
                          return (
                            <div
                              key={key}
                              className="space-y-0.5 text-left border-t border-stone-200 dark:border-stone-800 pt-2"
                            >
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-800 dark:text-stone-200">
                                <span
                                  className="w-2 h-2 rounded-xs shrink-0"
                                  style={{ backgroundColor: zoneDefs[idx]?.color }}
                                />
                                <span>Z{idx + 1}</span>
                              </div>
                              <div className="text-xs font-bold text-stone-900 dark:text-white font-mono tabular-nums">
                                {pct}%
                              </div>
                              <div className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                                {sec.toLocaleString()}초
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-stone-500 dark:text-stone-400 py-4 border border-stone-200 dark:border-stone-800 rounded-xl text-center">
                      이 TCX 파일에는 트랙포인트 심박 데이터가 없습니다.
                    </p>
                  )}
                </div>

                {/* 코스 미니 SVG */}
                <div className="lg:col-span-2 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-bold text-stone-900 dark:text-white flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>GPS 코스</span>
                    </h3>
                    <span className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                      상승 +{parsed.routeMeta.elevationGainM}m · {parsed.routeMeta.minElevM}~
                      {parsed.routeMeta.maxElevM}m
                    </span>
                  </div>
                  <RouteMiniSvg route={parsed.route} />
                </div>
              </div>

              {/* 4. 저장 방식(같은 날짜 덮어쓰기 vs 새 세션 추가) & 러닝화 선택 */}
              <div className="pt-4 border-t border-stone-200 dark:border-stone-800 space-y-4">
                {sameDateSessions.length > 0 ? (
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                      저장 대상 선택 ({parsed.date} 기존 기록 {sameDateSessions.length}건 발견)
                    </h3>

                    <div className="space-y-2">
                      <label
                        className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                          saveMode === 'overwrite'
                            ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                            : 'border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="tcx-save-mode"
                          value="overwrite"
                          checked={saveMode === 'overwrite'}
                          onChange={() => handleModeChange('overwrite')}
                          className="mt-0.5 accent-emerald-700"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="text-xs font-semibold text-stone-900 dark:text-white">
                            기존 세션에 덮어쓰기 (권장) · 러닝화 마일리지 변동 없음
                          </div>
                          {sameDateSessions.length === 1 && selectedExistingSession ? (
                            <div className="text-[11px] text-stone-600 dark:text-stone-400 font-mono tabular-nums truncate">
                              대상: {selectedExistingSession.title} ·{' '}
                              {selectedExistingSession.totalDistanceKm}km ·{' '}
                              {selectedExistingSession.totalTime}
                              {selectedExistingSession.shoeName
                                ? ` · ${selectedExistingSession.shoeName}`
                                : ''}
                            </div>
                          ) : (
                            <select
                              value={selectedExistingSession?.id || ''}
                              onChange={(e) => handleTargetSessionChange(e.target.value)}
                              disabled={saveMode !== 'overwrite'}
                              className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-stone-950 border border-stone-300 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-emerald-600 disabled:opacity-50"
                            >
                              {sameDateSessions.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.title} · {s.totalDistanceKm}km · {s.totalTime}
                                  {s.shoeName ? ` (${s.shoeName})` : ''}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </label>

                      <label
                        className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                          saveMode === 'add'
                            ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30'
                            : 'border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="tcx-save-mode"
                          value="add"
                          checked={saveMode === 'add'}
                          onChange={() => handleModeChange('add')}
                          className="mt-0.5 accent-emerald-700"
                        />
                        <div className="text-xs font-semibold text-stone-900 dark:text-white">
                          새 세션으로 추가 · 마일리지 +{parsed.totalDistanceKm.toFixed(1)}km
                        </div>
                      </label>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-stone-600 dark:text-stone-400">
                    {parsed.date}에 등록된 기존 세션이 없어 새 훈련 세션으로 추가됩니다.
                  </p>
                )}

                {/* 러닝화 선택 */}
                {shoes.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label
                        htmlFor="tcx-shoe-select"
                        className="text-xs font-semibold text-stone-800 dark:text-stone-200"
                      >
                        착용 러닝화
                      </label>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {saveMode === 'overwrite' && selectedExistingSession
                          ? '덮어쓰기 시 기존 세션 러닝화가 기본 선택되며 마일리지는 변경되지 않습니다.'
                          : '미선택 시 마일리지가 추가되지 않으며, 선택 시 새 세션 거리가 누적됩니다.'}
                      </p>
                    </div>
                    <select
                      id="tcx-shoe-select"
                      value={selectedShoeId}
                      onChange={(e) => setSelectedShoeId(e.target.value)}
                      className="h-10 px-3 rounded-lg bg-white dark:bg-stone-950 border border-stone-300 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-emerald-600 sm:min-w-[220px]"
                    >
                      <option value="">러닝화 미선택</option>
                      {shoes.map((shoe) => (
                        <option key={shoe.id} value={shoe.id}>
                          [{shoe.brand}] {shoe.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* 5. 랩 스플릿 표 */}
              {parsed.laps.length > 0 && (
                <div className="pt-4 border-t border-stone-200 dark:border-stone-800 space-y-2">
                  <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                    랩 스플릿 ({parsed.laps.length}개)
                  </h3>
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-800">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="sticky top-0 bg-stone-50 dark:bg-stone-950 text-[11px] text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800">
                        <tr>
                          <th className="py-2 px-3 font-semibold">랩</th>
                          <th className="py-2 px-3 font-semibold text-right">시간</th>
                          <th className="py-2 px-3 font-semibold text-right">누적</th>
                          <th className="py-2 px-3 font-semibold text-right">거리</th>
                          <th className="py-2 px-3 font-semibold text-right">페이스</th>
                          <th className="py-2 px-3 font-semibold text-right">평균/최대 심박</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-stone-800 font-mono tabular-nums">
                        {parsed.laps.map((lap) => (
                          <tr
                            key={String(lap.lap)}
                            className="hover:bg-stone-50 dark:hover:bg-stone-850/60"
                          >
                            <td className="py-2 px-3 font-semibold text-stone-800 dark:text-stone-200">
                              {lap.lap}
                            </td>
                            <td className="py-2 px-3 text-right text-stone-700 dark:text-stone-300">
                              {lap.time}
                            </td>
                            <td className="py-2 px-3 text-right text-stone-500 dark:text-stone-400">
                              {lap.cumulativeTime}
                            </td>
                            <td className="py-2 px-3 text-right text-stone-800 dark:text-stone-200">
                              {lap.distanceKm.toFixed(2)}km
                            </td>
                            <td className="py-2 px-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                              {lap.avgPace}
                            </td>
                            <td className="py-2 px-3 text-right text-rose-800 dark:text-rose-300">
                              {lap.avgHr > 0 ? `${lap.avgHr} / ${lap.maxHr}` : '--'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Save Error / Success feedback */}
              {saveError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}
              {saveSuccessMessage && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{saveSuccessMessage}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            {saveSuccessMessage ? (
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                {saveSuccessMessage}
              </span>
            ) : parsed ? (
              saveMode === 'overwrite' && selectedExistingSession ? (
                <span>기존 세션 데이터를 TCX 기준으로 대체합니다 (마일리지 미변경).</span>
              ) : (
                <span>새 훈련 세션으로 기록에 추가합니다.</span>
              )
            ) : (
              <span>.tcx 파일을 선택하면 미리보기가 표시됩니다.</span>
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 text-xs font-semibold text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-750 border border-stone-300 dark:border-stone-700 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              닫기
            </button>
            <button
              type="button"
              disabled={!parsed || isSaving || Boolean(saveSuccessMessage)}
              onClick={handleSave}
              className="h-10 px-5 text-xs sm:text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 rounded-xl transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {saveSuccessMessage ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>저장 완료</span>
                </>
              ) : isSaving ? (
                <>
                  <div className="inline-block animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                  <span>저장 중...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>
                    {saveMode === 'overwrite' && selectedExistingSession
                      ? '기존 세션에 덮어쓰기'
                      : '새 세션으로 저장'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
