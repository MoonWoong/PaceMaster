import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { Header } from './components/Header';
import { TabsNav, TabKey } from './components/TabsNav';
import { TabMyInfo } from './components/TabMyInfo';
import { SecurityPromptModal } from './components/SecurityPromptModal';
import { DashboardAnalyticsDeck, DashboardAnalyticsTab } from './components/DashboardAnalyticsDeck';
import { DashboardKpiGrid } from './components/DashboardKpiGrid';
import { MarathonDDayHeroWidget } from './components/MarathonDDayHeroWidget';
import { RunnerProfileCard } from './components/RunnerProfileCard';
import { ThemeProvider } from './lib/themeContext';

import { TabRunningRecords } from './components/TabRunningRecords';
import { TabMarathonRaces } from './components/TabMarathonRaces';
import { TabTrainingPlan } from './components/TabTrainingPlan';
import { AnnualRunningHeatmap } from './components/AnnualRunningHeatmap';
import { DataBackupSection } from './components/DataBackupSection';
import { PaceCalculatorModal } from './components/PaceCalculatorModal';
import { FirebaseConfigModal } from './components/FirebaseConfigModal';
import { TodayWorkoutLoggerModal } from './components/TodayWorkoutLoggerModal';

import {
  PhysicalInfo,
  RunningShoe,
  RegisteredRace,
  RunningRecords,
  RunningGoals,
  TrainingSession,
  WeeklyPlanDay,
  WeeklyPlanSettings,
  ComprehensiveTrainingPlan,
} from './types';
import {
  getPhysicalInfo,
  savePhysicalInfo,
  getShoes,
  addShoe,
  updateShoe,
  deleteShoe,
  resetShoesToDefault,
  getRaces,
  addRace,
  updateRace,
  deleteRace,
  getRunningRecords,
  saveRunningRecords,
  getRunningGoals,
  saveRunningGoals,
  getTrainingSessions,
  subscribeTrainingSessions,
  deduplicateSessions,
  addTrainingSession,
  addBatchTrainingSessions,
  updateTrainingSession,
  deleteTrainingSession,
  clearAllTrainingSessions,
  getWeeklyPlan,
  saveWeeklyPlan,
  getWeeklyPlanSettings,
  saveWeeklyPlanSettings,
  getComprehensiveTrainingPlan,
  saveComprehensiveTrainingPlan,
  DEFAULT_PHYSICAL,
  DEFAULT_SHOES,
  DEFAULT_RACES,
  DEFAULT_RECORDS,
  DEFAULT_GOALS,
  DEFAULT_TRAINING_SESSIONS,
  DEFAULT_WEEKLY_PLAN_SETTINGS,
  getLocalItem,
} from './lib/firebase';
import { estimateBestVDOT } from './lib/vdot';
import {
  applyCurrentWeekTargetKm,
  buildDefaultComprehensivePlan,
} from './lib/weeklyTarget';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('my_info');
  const [dashboardTab, setDashboardTab] = useState<DashboardAnalyticsTab>('rolling7');
  const [isDbModalOpen, setIsDbModalOpen] = useState(false);
  const [isPaceCalcOpen, setIsPaceCalcOpen] = useState(false);
  const [isTodayWorkoutModalOpen, setIsTodayWorkoutModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [posterImgError, setPosterImgError] = useState(false);

  // App State: Instant Synchronous Hydration from Local Storage (0ms initial load time)
  const [physicalInfo, setPhysicalInfo] = useState<PhysicalInfo>(() =>
    getLocalItem<PhysicalInfo>('physical', DEFAULT_PHYSICAL)
  );

  const [shoes, setShoes] = useState<RunningShoe[]>(() =>
    getLocalItem<RunningShoe[]>('shoes', DEFAULT_SHOES)
  );
  const [races, setRaces] = useState<RegisteredRace[]>(() =>
    getLocalItem<RegisteredRace[]>('races', DEFAULT_RACES)
  );
  const [runningRecords, setRunningRecords] = useState<RunningRecords>(() =>
    getLocalItem<RunningRecords>('records', DEFAULT_RECORDS)
  );
  const [runningGoals, setRunningGoals] = useState<RunningGoals>(() => {
    const stored = getLocalItem<RunningGoals>('goals', DEFAULT_GOALS);
    // 하프 목표는 01:29:29 로 단일화 (예전 저장값 01:29:59 교정)
    return stored.targetHalf === '01:29:59' ? { ...stored, targetHalf: '01:29:29' } : stored;
  });
  const [trainingSessions, setTrainingSessions] = useState<TrainingSession[]>(() => {
    const raw = getLocalItem<TrainingSession[]>('training_sessions', DEFAULT_TRAINING_SESSIONS);
    return deduplicateSessions(raw);
  });
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlanDay[]>(() =>
    getLocalItem<WeeklyPlanDay[]>('weekly_plan', [])
  );
  const [weeklyPlanSettings, setWeeklyPlanSettings] = useState<WeeklyPlanSettings>(() =>
    getLocalItem<WeeklyPlanSettings>('weekly_plan_settings', DEFAULT_WEEKLY_PLAN_SETTINGS)
  );
  const [comprehensivePlan, setComprehensivePlan] = useState<ComprehensiveTrainingPlan | null>(() =>
    getLocalItem<ComprehensiveTrainingPlan | null>('training_plan', null)
  );

  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncToastMessage, setSyncToastMessage] = useState<string | null>(null);

  // Reliable cloud sync with Firestore: hydrates local storage and updates state without dropping slow responses
  const syncCloudData = useCallback(async (isManual = false) => {
    setIsSyncing(true);
    try {
      console.log('[Sync] Starting cloud Firestore synchronization...');

      const [
        physResult,
        shoesResult,
        racesResult,
        recordsResult,
        goalsResult,
        sessionsResult,
        planResult,
        planSettingsResult,
        compPlanResult,
      ] = await Promise.allSettled([
        getPhysicalInfo(),
        getShoes(),
        getRaces(),
        getRunningRecords(),
        getRunningGoals(),
        getTrainingSessions(),
        getWeeklyPlan(),
        getWeeklyPlanSettings(),
        getComprehensiveTrainingPlan(),
      ]);

      if (physResult.status === 'fulfilled' && physResult.value) {
        setPhysicalInfo(physResult.value);
      }
      if (shoesResult.status === 'fulfilled' && shoesResult.value && shoesResult.value.length > 0) {
        setShoes(shoesResult.value);
      }
      if (racesResult.status === 'fulfilled' && racesResult.value && racesResult.value.length > 0) {
        setRaces(racesResult.value);
      }
      if (recordsResult.status === 'fulfilled' && recordsResult.value) {
        setRunningRecords(recordsResult.value);
      }
      if (goalsResult.status === 'fulfilled' && goalsResult.value) {
        setRunningGoals(goalsResult.value);
      }
      if (sessionsResult.status === 'fulfilled' && sessionsResult.value) {
        setTrainingSessions(deduplicateSessions(sessionsResult.value));
      }
      if (planResult.status === 'fulfilled' && planResult.value) {
        setWeeklyPlan(planResult.value);
      }
      if (planSettingsResult.status === 'fulfilled' && planSettingsResult.value) {
        setWeeklyPlanSettings(planSettingsResult.value);
      }
      if (compPlanResult.status === 'fulfilled' && compPlanResult.value) {
        setComprehensivePlan(compPlanResult.value);
      }

      setLastSyncedAt(new Date());

      if (isManual) {
        const count =
          sessionsResult.status === 'fulfilled' && sessionsResult.value
            ? sessionsResult.value.length
            : 0;
        const latest =
          sessionsResult.status === 'fulfilled' && sessionsResult.value && sessionsResult.value[0]
            ? ` (최근: ${sessionsResult.value[0].date} ${sessionsResult.value[0].title})`
            : '';
        setSyncToastMessage(`클라우드에서 ${count}개 훈련 세션과 기록을 최신 상태로 동기화했습니다.${latest}`);
        setTimeout(() => setSyncToastMessage(null), 3500);
      }
    } catch (err) {
      console.warn('[Sync] Cloud sync notice:', err);
      if (isManual) {
        setSyncToastMessage('클라우드 동기화 중 오류가 발생했습니다. 네트워크를 확인해주세요.');
        setTimeout(() => setSyncToastMessage(null), 3000);
      }
    } finally {
      setIsSyncing(false);
    }
  }, []);

  // Initial and reactive background sync with live real-time subscription
  useEffect(() => {
    syncCloudData();

    // Live real-time listener for Firestore training_sessions (syncs instantly across tabs and URLs)
    const unsub = subscribeTrainingSessions((freshSessions) => {
      setTrainingSessions(deduplicateSessions(freshSessions));
    });

    // Re-sync whenever the user switches back to this browser tab or window
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncCloudData();
      }
    };
    const handleFocus = () => {
      syncCloudData();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    return () => {
      if (unsub) unsub();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [syncCloudData]);

  const handleSaveComprehensivePlan = async (plan: ComprehensiveTrainingPlan) => {
    await saveComprehensiveTrainingPlan(plan);
    setComprehensivePlan(plan);
  };

  // Handlers for Physical Info
  const handleSavePhysical = async (info: PhysicalInfo) => {
    await savePhysicalInfo(info);
    setPhysicalInfo(info);
  };

  // Handlers for Shoes
  const handleAddShoe = async (newShoeData: Omit<RunningShoe, 'id'>) => {
    const created = await addShoe(newShoeData);
    setShoes((prev) => [created, ...prev]);
  };

  const handleUpdateShoe = async (updatedShoe: RunningShoe) => {
    await updateShoe(updatedShoe);
    setShoes((prev) => prev.map((s) => (s.id === updatedShoe.id ? updatedShoe : s)));
  };

  const handleDeleteShoe = async (id: string) => {
    await deleteShoe(id);
    setShoes((prev) => prev.filter((s) => s.id !== id));
  };

  const handleResetShoes = async () => {
    const list = await resetShoesToDefault();
    setShoes(list);
  };

  // Handlers for Races
  const handleAddRace = async (newRaceData: Omit<RegisteredRace, 'id'>) => {
    const created = await addRace(newRaceData);
    setRaces((prev) =>
      [...prev, created].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
      )
    );
  };

  const handleDeleteRace = async (id: string) => {
    await deleteRace(id);
    setRaces((prev) => prev.filter((r) => r.id !== id));
  };

  const handleUpdateRace = async (updatedRace: RegisteredRace) => {
    await updateRace(updatedRace);
    setRaces((prev) =>
      prev.map((r) => (r.id === updatedRace.id ? updatedRace : r))
    );
  };

  // Focus Navigation Handlers
  const handleNavigateToRaces = () => {
    setActiveTab('marathon_races');
    setTimeout(() => {
      const el = document.getElementById('marathon-races-tab');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.focus();
      }
    }, 100);
  };

  const handleNavigateToGoals = () => {
    setDashboardTab('goals');
    setTimeout(() => {
      const el = document.getElementById('dashboard-analytics-deck');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 50);
  };

  const handleNavigateToPlan = () => {
    setActiveTab('training_plan');
    setTimeout(() => {
      const el = document.getElementById('training-plan-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.focus();
        el.classList.add('ring-2', 'ring-emerald-500');
        setTimeout(() => el.classList.remove('ring-2', 'ring-emerald-500'), 2500);
      }
    }, 120);
  };

  const handleNavigateToShoes = () => {
    setActiveTab('my_info');
    setTimeout(() => {
      const el = document.getElementById('shoe-closet-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.add('ring-2', 'ring-cyan-400');
        setTimeout(() => el.classList.remove('ring-2', 'ring-cyan-400'), 2500);
      }
    }, 100);
  };

  // Handlers for Running Records
  const handleSaveRecords = async (rec: RunningRecords) => {
    await saveRunningRecords(rec);
    setRunningRecords(rec);
  };

  // Handlers for Running Goals
  const handleSaveGoals = async (gls: RunningGoals) => {
    await saveRunningGoals(gls);
    setRunningGoals(gls);
  };

  // Handlers for Training Sessions (CSV & Quick Log)
  const handleAddTrainingSession = async (
    sessionData: Omit<TrainingSession, 'id' | 'createdAt'>
  ) => {
    let finalSession = { ...sessionData };
    if (finalSession.shoeId && !finalSession.shoeName) {
      const targetShoe = shoes.find((s) => s.id === finalSession.shoeId);
      if (targetShoe) {
        finalSession.shoeName = targetShoe.name;
      }
    }

    const created = await addTrainingSession(finalSession);
    setTrainingSessions((prev) => deduplicateSessions([created, ...prev]));

    // Automatically accumulate shoe mileage if shoe is linked
    if (finalSession.shoeId) {
      const targetShoe = shoes.find((s) => s.id === finalSession.shoeId);
      if (targetShoe) {
        const updatedShoe: RunningShoe = {
          ...targetShoe,
          mileage: Math.round(((targetShoe.mileage || 0) + (finalSession.totalDistanceKm || 0)) * 100) / 100,
        };
        await handleUpdateShoe(updatedShoe);
      }
    }
  };

  const handleAddBatchTrainingSessions = async (
    sessionsData: Omit<TrainingSession, 'id' | 'createdAt'>[]
  ) => {
    if (!sessionsData || sessionsData.length === 0) return;

    // Ensure all sessions with shoeId have shoeName populated
    const enrichedSessions = sessionsData.map((s) => {
      if (s.shoeId && !s.shoeName) {
        const targetShoe = shoes.find((sh) => sh.id === s.shoeId);
        if (targetShoe) {
          return { ...s, shoeName: targetShoe.name };
        }
      }
      return s;
    });

    const createdList = await addBatchTrainingSessions(enrichedSessions);
    setTrainingSessions((prev) => {
      const combined = [...createdList, ...prev];
      return deduplicateSessions(combined);
    });

    // Accumulate shoe mileage across all sessions in the batch
    const mileageMap: Record<string, number> = {};
    for (const s of enrichedSessions) {
      if (s.shoeId && s.totalDistanceKm > 0) {
        mileageMap[s.shoeId] = (mileageMap[s.shoeId] || 0) + s.totalDistanceKm;
      }
    }

    if (Object.keys(mileageMap).length > 0) {
      for (const [sId, dist] of Object.entries(mileageMap)) {
        const targetShoe = shoes.find((s) => s.id === sId);
        if (targetShoe) {
          const updatedShoe: RunningShoe = {
            ...targetShoe,
            mileage: Math.round(((targetShoe.mileage || 0) + dist) * 100) / 100,
          };
          await handleUpdateShoe(updatedShoe);
        }
      }
    }
  };

  const handleUpdateTrainingSession = async (
    sessionId: string,
    updates: Partial<TrainingSession>
  ) => {
    const updated = await updateTrainingSession(sessionId, updates);
    if (updated) {
      setTrainingSessions((prev) =>
        deduplicateSessions(prev.map((s) => (s.id === sessionId ? updated : s)))
      );
    }
  };

  const handleDeleteTrainingSession = async (id: string) => {
    await deleteTrainingSession(id);
    setTrainingSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleClearAllTrainingSessions = async () => {
    await clearAllTrainingSessions();
    setTrainingSessions([]);
  };

  // Handlers for Weekly Plan
  const handleSaveWeeklyPlan = async (
    plan: WeeklyPlanDay[],
    settings?: WeeklyPlanSettings
  ) => {
    await saveWeeklyPlan(plan, settings);
    setWeeklyPlan(plan);
    if (settings) {
      setWeeklyPlanSettings(settings);
    }
  };

  const handleRestoreSuccess = (data: {
    physicalInfo: PhysicalInfo;
    shoes: RunningShoe[];
    races: RegisteredRace[];
    runningRecords: RunningRecords;
    runningGoals: RunningGoals;
    trainingSessions: TrainingSession[];
    weeklyPlan?: WeeklyPlanDay[];
    weeklyPlanSettings?: WeeklyPlanSettings;
  }) => {
    if (data.physicalInfo) setPhysicalInfo(data.physicalInfo);
    if (data.shoes) setShoes(data.shoes);
    if (data.races) setRaces(data.races);
    if (data.runningRecords) setRunningRecords(data.runningRecords);
    if (data.runningGoals) setRunningGoals(data.runningGoals);
    if (data.trainingSessions) setTrainingSessions(deduplicateSessions(data.trainingSessions));
    if (data.weeklyPlan) setWeeklyPlan(data.weeklyPlan);
    if (data.weeklyPlanSettings) setWeeklyPlanSettings(data.weeklyPlanSettings);
  };

  const bestVdotCalc = useMemo(() => estimateBestVDOT(runningRecords), [runningRecords]);
  const currentVDOT = bestVdotCalc.vdot;

  // 플랜 탭과 상단 '주간 달성률' 카드가 단일 소스로 공유하는 유효 주간/장기 플랜
  const effectiveComprehensivePlan = useMemo(() => {
    if (comprehensivePlan && comprehensivePlan.weeks && comprehensivePlan.weeks.length > 0) {
      return comprehensivePlan;
    }
    return buildDefaultComprehensivePlan({
      vdot: currentVDOT,
      sessions: trainingSessions,
      shoes,
      races,
      goals: runningGoals,
    });
  }, [comprehensivePlan, currentVDOT, trainingSessions, shoes, races, runningGoals]);

  const handleUpdateCurrentWeekTargetKm = useCallback(
    async (newTargetKm: number) => {
      const updated = applyCurrentWeekTargetKm(effectiveComprehensivePlan, newTargetKm);
      await saveComprehensiveTrainingPlan(updated);
      setComprehensivePlan(updated);
    },
    [effectiveComprehensivePlan]
  );

  const totalDistanceKm = useMemo(
    () =>
      trainingSessions.reduce(
        (sum, s) => sum + (Number(s.totalDistanceKm) || 0),
        0
      ),
    [trainingSessions]
  );

  // Active target race name for dynamic footer copy
  const activeFooterRaceName = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const upcoming = races
      .filter((r) => r.date && r.date >= todayStr && r.status !== 'completed' && !r.actualRecord)
      .sort((a, b) => a.date.localeCompare(b.date));
    return upcoming[0]?.name || runningGoals?.targetRaceName || '목표 마라톤';
  }, [races, runningGoals]);

  return (
    <ThemeProvider>
      <div className="relative min-h-screen bg-[#F4F5F7] dark:bg-[#0F1115] text-stone-800 dark:text-stone-100 flex flex-col items-center justify-start transition-colors duration-200">
        {/* Main Widescreen Studio Container */}
        <div className="relative z-10 w-full max-w-5xl lg:max-w-[1680px] xl:max-w-[1720px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8 smooth-scroll-surface">
          {/* Top Overview Section: Desktop 2-Column Split (Left 32% Poster + Profile | Right 68% Header + D-Day + KPIs + Analytics Deck) */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:gap-7 xl:gap-8 mb-6">
            {/* Left Aside: 3:4 Joyful Run Crew Poster + Runner Profile Card (Desktop left column; Mobile placed below D-Day & KPI grid with collapsible poster) */}
            <aside className="w-full lg:w-[32%] lg:shrink-0 mb-5 lg:mb-0 space-y-3 max-lg:order-4 lg:sticky lg:top-4 lg:self-start">
              {/* Desktop Full 3:4 Poster */}
              <figure className="hidden lg:flex w-full flex-col rounded-3xl overflow-hidden border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 shadow-lg transition-colors">
                <div className="p-0">
                  <div className="relative w-full aspect-[3/4] overflow-hidden bg-stone-100 dark:bg-stone-950">
                    {!posterImgError ? (
                      <img
                        src="/joyfulrun-crew.jpg"
                        alt="JOYFUL RUN RUNNING CREW 팝아트 러너 포스터 (배번 1140–1144)"
                        referrerPolicy="no-referrer"
                        onError={() => setPosterImgError(true)}
                        className="w-full h-full object-cover object-center block"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-rose-900 via-stone-900 to-emerald-950 text-stone-100">
                        <span className="text-2xl font-black font-athletic tracking-tight">
                          JOYFUL RUN
                        </span>
                        <span className="text-xs font-mono text-stone-300 mt-1">
                          RUNNING CREW · 1140–1144
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <figcaption className="px-4 py-2.5 border-t border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-stone-600 dark:text-stone-300 shrink-0">
                  <span className="whitespace-nowrap">JOYFUL RUN CREW</span>
                  <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0">
                    23rd Hangang Marathon
                  </span>
                </figcaption>
              </figure>

              {/* Runner Official Career Profile Card (Total Distance · LTHR · PB) */}
              <RunnerProfileCard
                records={runningRecords}
                totalDistanceKm={totalDistanceKm}
                onSaveRecords={handleSaveRecords}
              />

              {/* Mobile Collapsible Crew Poster (native <details> disclosure so mobile above-the-fold focuses on running metrics) */}
              <details className="lg:hidden group rounded-2xl overflow-hidden border border-emerald-600/20 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 shadow-sm transition-colors">
                <summary className="list-none [&::-webkit-details-marker]:hidden px-3.5 py-2.5 min-h-[44px] flex items-center justify-between gap-3 cursor-pointer select-none">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {!posterImgError && (
                      <img
                        src="/joyfulrun-crew.jpg"
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        onError={() => setPosterImgError(true)}
                        className="w-8 h-10 rounded-md object-cover object-center border border-stone-200 dark:border-stone-700 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold tracking-tight text-stone-900 dark:text-stone-100 truncate">
                        JOYFUL RUN CREW
                      </div>
                      <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate">
                        23rd Hangang Marathon 포스터
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 shrink-0">
                    <span className="group-open:hidden">펼쳐보기</span>
                    <span className="hidden group-open:inline">접기</span>
                  </span>
                </summary>
                <div className="px-4 pb-4 pt-1 border-t border-stone-200/80 dark:border-stone-800">
                  <div className="relative w-full aspect-[3/4] overflow-hidden rounded-xl bg-stone-100 dark:bg-stone-950">
                    {!posterImgError ? (
                      <img
                        src="/joyfulrun-crew.jpg"
                        alt="JOYFUL RUN RUNNING CREW 팝아트 러너 포스터 (배번 1140–1144)"
                        referrerPolicy="no-referrer"
                        onError={() => setPosterImgError(true)}
                        className="w-full h-full object-cover object-center block"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-rose-900 via-stone-900 to-emerald-950 text-stone-100">
                        <span className="text-2xl font-black font-athletic tracking-tight">
                          JOYFUL RUN
                        </span>
                        <span className="text-xs font-mono text-stone-300 mt-1">
                          RUNNING CREW · 1140–1144
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </details>
            </aside>

            {/* Right Workspace (68% on lg+): Header -> D-Day -> 4-Col KPI -> Analytics Deck -> TabsNav -> Main -> Heatmap -> Backup -> Footer */}
            <div className="w-full lg:w-[68%] min-w-0 flex flex-col max-lg:contents">
              {/* Header */}
              <div className="max-lg:order-1">
                <Header
                  currentVDOT={currentVDOT}
                  races={races}
                  isSyncing={isSyncing}
                  sessionsCount={trainingSessions.length}
                  lastSyncedAt={lastSyncedAt}
                  onManualSync={() => syncCloudData(true)}
                  onOpenDbConfig={() => setIsDbModalOpen(true)}
                />
              </div>

              {/* Sync Success / Notification Toast */}
              {syncToastMessage && (
                <div className="fixed bottom-6 right-6 z-50 animate-bounce">
                  <div className="px-4 py-3 rounded-2xl bg-emerald-900/95 text-white font-bold text-xs sm:text-sm shadow-xl border border-emerald-500 flex items-center gap-2.5 backdrop-blur-md">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                    <span>{syncToastMessage}</span>
                  </div>
                </div>
              )}

              {/* Cloud Hydration Banner on Fresh Load */}
              {isSyncing && trainingSessions.length === 0 && (
                <div className="w-full mb-4 p-3 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700/80 shadow-sm flex items-center justify-between gap-3 text-xs text-emerald-950 dark:text-emerald-200 max-lg:order-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-4 h-4 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin shrink-0" />
                    <span className="font-bold">클라우드에서 러닝 기록과 훈련 데이터를 동기화하고 있습니다...</span>
                  </div>
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono">실시간 연결 중</span>
                </div>
              )}

              {/* 1. Nearest Marathon Target Race D-Day Hero Widget */}
              <div className="max-lg:order-2">
                <MarathonDDayHeroWidget
                  races={races}
                  goals={runningGoals}
                  onNavigateToRaces={handleNavigateToRaces}
                  onNavigateToGoals={handleNavigateToGoals}
                  onNavigateToPlan={handleNavigateToPlan}
                  onUpdateRace={handleUpdateRace}
                />
              </div>

              {/* 2. Responsive 2x2 (Mobile) / 4-Column (Desktop) KPI Summary Strip */}
              <div className="max-lg:order-3">
                <DashboardKpiGrid
                  sessions={trainingSessions}
                  comprehensivePlan={effectiveComprehensivePlan}
                  onUpdateCurrentWeekTargetKm={handleUpdateCurrentWeekTargetKm}
                />
              </div>

              {/* 3. Full-Width Analytics Deck */}
              <div className="w-full min-w-0 [&>section]:mb-0 max-lg:order-5">
                <DashboardAnalyticsDeck
                  sessions={trainingSessions}
                  records={runningRecords}
                  goals={runningGoals}
                  activeTab={dashboardTab}
                  onChangeTab={setDashboardTab}
                  onSaveGoals={handleSaveGoals}
                  onOpenPaceCalculator={() => setIsPaceCalcOpen(true)}
                  onNavigateToRecords={() => setActiveTab('running_records')}
                />
              </div>
            </div>
          </div>

          {/* Full-Width Lower Workspace (Eliminates left empty void below the fold on desktop) */}
          <div className="w-full min-w-0 flex flex-col">
              {/* 4. Main Tabs Nav (내 정보, 러닝기록, 훈련계획, 마라톤 대회) */}
              <div>
                <TabsNav
                  activeTab={activeTab}
                  onChangeTab={setActiveTab}
                  shoesCount={shoes.length}
                  sessionsCount={trainingSessions.length}
                  racesCount={races.length}
                />
              </div>

          {/* Connected Tab Content Deck Container - Seamlessly united with active tab */}
          <main className="w-full pb-16 pt-6 px-1 sm:px-3 lg:px-5 rounded-b-2xl sm:rounded-b-3xl bg-white/95 dark:bg-stone-900/95 border-b-2 border-x-2 border-emerald-600/30 dark:border-emerald-500/30 shadow-xl mb-8 text-stone-800 dark:text-stone-100 transition-colors">
          {activeTab === 'my_info' && (
            <TabMyInfo
              physicalInfo={physicalInfo}
              shoes={shoes}
              races={races}
              sessions={trainingSessions}
              onSavePhysical={handleSavePhysical}
              onAddShoe={handleAddShoe}
              onUpdateShoe={handleUpdateShoe}
              onDeleteShoe={handleDeleteShoe}
              onResetShoes={handleResetShoes}
              onAddRace={handleAddRace}
              onDeleteRace={handleDeleteRace}
              onUpdateRace={handleUpdateRace}
            />
          )}

          {activeTab === 'running_records' && (
            <Suspense
              fallback={
                <div className="py-20 text-center space-y-3">
                  <div className="inline-block animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mb-2" />
                  <p className="text-sm font-bold text-stone-700">훈련 기록 대시보드를 불러오는 중입니다...</p>
                  <p className="text-xs text-stone-500">러닝 세션 데이터 및 맞춤 훈련 계획을 준비합니다.</p>
                </div>
              }
            >
              <TabRunningRecords
                records={runningRecords}
                goals={runningGoals}
                trainingSessions={trainingSessions}
                weeklyPlan={weeklyPlan}
                weeklyPlanSettings={weeklyPlanSettings}
                shoes={shoes}
                races={races}
                onSaveRecords={handleSaveRecords}
                onSaveGoals={handleSaveGoals}
                onAddTrainingSession={handleAddTrainingSession}
                onAddBatchTrainingSessions={handleAddBatchTrainingSessions}
                onUpdateTrainingSession={handleUpdateTrainingSession}
                onDeleteTrainingSession={handleDeleteTrainingSession}
                onClearAllTrainingSessions={handleClearAllTrainingSessions}
                onSaveWeeklyPlan={handleSaveWeeklyPlan}
                onUpdateRace={handleUpdateRace}
                onOpenPaceCalculator={() => setIsPaceCalcOpen(true)}
                onOpenTodayWorkoutModal={() => setIsTodayWorkoutModalOpen(true)}
                onNavigateToShoes={handleNavigateToShoes}
                onNavigateToRaces={handleNavigateToRaces}
              />
            </Suspense>
          )}

          {activeTab === 'training_plan' && (
            <Suspense
              fallback={
                <div className="py-20 text-center space-y-3">
                  <div className="inline-block animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mb-2" />
                  <p className="text-sm font-bold text-stone-700">맞춤 훈련 계획표를 불러오는 중입니다...</p>
                  <p className="text-xs text-stone-500">주기화 스케줄 및 상세 훈련 목적을 준비합니다.</p>
                </div>
              }
            >
              <TabTrainingPlan
                currentVDOT={currentVDOT}
                races={races}
                goals={runningGoals}
                shoes={shoes}
                sessions={trainingSessions}
                records={runningRecords}
                savedPlan={comprehensivePlan}
                fallbackPlan={effectiveComprehensivePlan}
                onSavePlan={handleSaveComprehensivePlan}
                onUpdateCurrentWeekTargetKm={handleUpdateCurrentWeekTargetKm}
                onOpenLogWorkout={(dateStr, defaultTitle, defaultDist) => {
                  setIsTodayWorkoutModalOpen(true);
                }}
              />
            </Suspense>
          )}

          {activeTab === 'marathon_races' && (
            <Suspense
              fallback={
                <div className="py-20 text-center space-y-3">
                  <div className="inline-block animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mb-2" />
                  <p className="text-sm font-bold text-stone-700">전국 마라톤 대회 DB를 불러오는 중입니다...</p>
                  <p className="text-xs text-stone-500">최신 다가오는 대회 일정 및 코스 정보를 동기화합니다.</p>
                </div>
              }
            >
              <TabMarathonRaces
                onRegisterRaceToMyList={async (race) => {
                  await handleAddRace(race);
                }}
              />
            </Suspense>
          )}
        </main>

              {/* 4. Full-Width Annual Running Heatmap below the detail tabs */}
              <div className="w-full min-w-0 [&>section]:mb-0 mb-8">
                <Suspense fallback={null}>
                  <AnnualRunningHeatmap sessions={trainingSessions} />
                </Suspense>
              </div>

              {/* Data Loss Prevention: Local JSON Export & Import Section */}
              <div>
                <Suspense fallback={null}>
                  <DataBackupSection
                    physicalInfo={physicalInfo}
                    shoes={shoes}
                    races={races}
                    runningRecords={runningRecords}
                    runningGoals={runningGoals}
                    trainingSessions={trainingSessions}
                    weeklyPlan={weeklyPlan}
                    weeklyPlanSettings={weeklyPlanSettings}
                    onRestoreSuccess={handleRestoreSuccess}
                  />
                </Suspense>
              </div>

              {/* Footer */}
              <footer className="w-full text-center py-6 text-xs text-stone-600 dark:text-stone-400 border-t border-emerald-900/15 dark:border-stone-800">
                <p className="mb-1 font-semibold text-emerald-950 dark:text-emerald-400">
                  PaceMaster · {activeFooterRaceName} 대비 러닝 대시보드
                </p>
                <p className="text-[11px] text-stone-600 dark:text-stone-400">
                  Firebase Firestore Multi-device Cloud Sync Ready · Personal Marathon Training Hub
                </p>
              </footer>
          </div>
        </div>

      {/* Security Verification Modal */}
      <SecurityPromptModal />

      {/* Target Pace Calculator Modal */}
      {isPaceCalcOpen && (
        <Suspense fallback={null}>
          <PaceCalculatorModal
            isOpen={isPaceCalcOpen}
            onClose={() => setIsPaceCalcOpen(false)}
            currentVDOT={currentVDOT}
          />
        </Suspense>
      )}

      {/* Firebase Database Config Modal */}
      {isDbModalOpen && (
        <Suspense fallback={null}>
          <FirebaseConfigModal
            isOpen={isDbModalOpen}
            onClose={() => setIsDbModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Today's Workout Session Logger & Integrated Analytics Modal */}
      {isTodayWorkoutModalOpen && (
        <Suspense fallback={null}>
          <TodayWorkoutLoggerModal
            isOpen={isTodayWorkoutModalOpen}
            onClose={() => setIsTodayWorkoutModalOpen(false)}
            onSaveSession={handleAddTrainingSession}
            existingSessions={trainingSessions}
            records={runningRecords}
            goals={runningGoals}
            shoes={shoes}
          />
        </Suspense>
      )}
      </div>
    </ThemeProvider>
  );
}
