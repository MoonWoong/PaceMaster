import {
  RaceStrategyTipsData,
  RaceStrategyNutritionTips,
  RaceStrategyPacingTips,
  RaceStrategyPacingPhase,
  EnergyGelScheduleItem,
} from '../types';
import { parseTimeToSeconds, formatPace } from './vdot';

export interface GenerateRaceStrategyParams {
  raceName: string;
  course: string;
  distanceKm: number;
  targetTime?: string;
  targetPace?: string;
  dDay?: number;
  runnerVdot?: number;
}

/**
 * Format seconds per km into string pace format (e.g. 290 -> "4'50\"")
 */
function secToPaceStr(sec: number): string {
  if (isNaN(sec) || sec <= 0) return "5'00\"";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}'${String(s).padStart(2, '0')}"`;
}

/**
 * Approximate time taken to reach a given km based on pace
 */
function approxTimeAtKm(km: number, paceSecPerKm: number): string {
  const totalSec = Math.round(km * paceSecPerKm);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) {
    return `${h}시간 ${m}분 경과`;
  }
  return `${m}분 경과`;
}

/**
 * Generate sports-science based nutrition and pacing strategy for any distance
 */
export function generateRaceStrategyTips(params: GenerateRaceStrategyParams): RaceStrategyTipsData {
  const {
    raceName,
    course,
    distanceKm: rawDist,
    targetTime = '',
    targetPace = '',
    dDay = 30,
  } = params;

  const distanceKm = rawDist > 0 ? rawDist : 42.195;
  const isFull = distanceKm >= 40 || course.includes('풀');
  const isHalf = !isFull && (distanceKm >= 20 || course.includes('하프'));
  const is10k = !isFull && !isHalf && (distanceKm >= 9 || course.includes('10'));
  const is5k = !isFull && !isHalf && !is10k && (distanceKm <= 6 || course.includes('5'));

  // Calculate base pace in seconds per km
  let basePaceSec = 300; // default 5'00"/km
  if (targetPace && targetPace.includes("'")) {
    const parts = targetPace.split("'");
    const pMin = parseInt(parts[0], 10) || 5;
    const pSec = parseInt(parts[1]?.replace('"', '') || '0', 10) || 0;
    basePaceSec = pMin * 60 + pSec;
  } else if (targetTime) {
    const tSec = parseTimeToSeconds(targetTime);
    if (tSec > 0 && distanceKm > 0) {
      basePaceSec = tSec / distanceKm;
    }
  }

  const formattedBasePace = targetPace || formatPace(basePaceSec);
  const formattedTargetTime = targetTime || secToPaceStr(basePaceSec * distanceKm);

  // 1. Build Pacing Phases
  let phases: RaceStrategyPacingPhase[] = [];
  let strategyType: 'Negative Split (후반 가속)' | 'Even Pacing (정속 순항)' | 'Controlled Aggressive (선두 방어)' = 'Negative Split (후반 가속)';
  let overallPhilosophy = '';
  let keyTactics: string[] = [];
  let recommendedCadence = '178 ~ 184 spm (분당 180보 유지)';

  if (isFull) {
    strategyType = 'Negative Split (후반 가속)';
    overallPhilosophy = '초반 5km 오버페이스 억제 후 30km까지 힘을 비축하고, 마의 35km 벽을 네거티브 스플릿으로 돌파하는 정석 레이스 전략';
    phases = [
      {
        phaseName: '1구간: 초반 웜업 & 흥분 가라앉히기',
        distanceRange: '0 ~ 5km',
        percentageRange: '0 ~ 12%',
        targetPace: `${secToPaceStr(basePaceSec + 6)} ~ ${secToPaceStr(basePaceSec + 10)}/km`,
        heartRateZone: 'Zone 2 ~ 3 (최대심박 68~75%)',
        tacticalTip: '출발선 총성과 주변 러너들의 흥분에 휩쓸리지 마세요. 목표 페이스보다 5~10초 느리게 출발하여 체온을 올리고 혈관을 확장시킵니다.',
        mentalCue: '이 구간에서 번 10초는 후반에 10분의 고통으로 돌아옵니다. 천천히 침착하게!',
      },
      {
        phaseName: '2구간: 순항 페이스 락온 (크루즈)',
        distanceRange: '5 ~ 25km',
        percentageRange: '12 ~ 60%',
        targetPace: `${secToPaceStr(basePaceSec - 2)} ~ ${secToPaceStr(basePaceSec + 2)}/km`,
        heartRateZone: 'Zone 3 (최대심박 75~82%)',
        tacticalTip: '목표 페이스를 일정하게 유지하며 편안하고 리드미컬한 호흡(2-2 호흡법)을 정착시킵니다. 매 급수대마다 놓치지 않고 물을 마십니다.',
        mentalCue: '마치 시계추처럼 정확한 180spm 케이던스를 유지하며 최소한의 에너지로 전진하세요.',
      },
      {
        phaseName: '3구간: 마의 30km 벽 & 승부처',
        distanceRange: '25 ~ 35km',
        percentageRange: '60 ~ 83%',
        targetPace: `${secToPaceStr(basePaceSec - 1)} ~ ${secToPaceStr(basePaceSec + 3)}/km`,
        heartRateZone: 'Zone 3 ~ 역치(T) (최대심박 82~88%)',
        tacticalTip: '글리코겐 고갈로 다리가 무거워지는 구간입니다. 시선을 15m 전방에 두고 팔치기(엘보우 드라이브)를 앞뒤로 힘차게 흔들어 보폭을 유지하세요.',
        mentalCue: '지금 추월당하는 수십 명을 지나쳐가는 내 모습을 상상하세요. 마라톤은 이제부터 시작입니다!',
      },
      {
        phaseName: '4구간: 라스트 피니시 올아웃',
        distanceRange: '35 ~ 42.195km',
        percentageRange: '83 ~ 100%',
        targetPace: `${secToPaceStr(basePaceSec - 8)} ~ ${secToPaceStr(basePaceSec - 2)}/km`,
        heartRateZone: '역치(T) ~ 무산소 (최대심박 88~95%)',
        tacticalTip: '남은 글리코겐과 심폐 파워를 모두 쏟아붓습니다. 1km 단위로 목표 러너를 지정해 추월하며 피니시 아치를 향해 가속하세요.',
        mentalCue: '그동안 흘린 수백 km의 땀방울이 지금 결승선에서 증명됩니다. 가슴을 펴고 당당하게 골인하세요!',
      },
    ];
    keyTactics = [
      '하프 반환점(21.0975km) 통과 시간은 목표 기록의 정확히 절반보다 30초~1분 늦게 통과하는 것이 완벽한 후반 질주의 비결입니다.',
      '바람이 부는 구간에서는 체형이 비슷한 페이스메이커나 앞선 러너 등 뒤에 붙어 주행 저항(드래프팅 효과 5~7%)을 줄이세요.',
      '30km 이후 쥐(경련) 조짐이 보이면 보폭을 줄이고 케이던스를 185spm 이상으로 높여 충격을 분산하세요.',
    ];
  } else if (isHalf) {
    strategyType = 'Even Pacing (정속 순항)';
    overallPhilosophy = '15km까지 목표 역치 페이스를 칼같이 유지하고, 마지막 6km 구간에서 점진적으로 빌드업하는 안정적 PB 경신 전략';
    phases = [
      {
        phaseName: '1구간: 출발 및 진입',
        distanceRange: '0 ~ 3km',
        percentageRange: '0 ~ 15%',
        targetPace: `${secToPaceStr(basePaceSec + 3)} ~ ${secToPaceStr(basePaceSec + 6)}/km`,
        heartRateZone: 'Zone 2 ~ 3 (최대심박 70~78%)',
        tacticalTip: '스타트 직후 인파 정체를 무리하게 제치지 말고 흐름에 맞춰 안전하게 호흡을 틔웁니다.',
        mentalCue: '욕심내지 말고 다리 근육에 산소를 공급하며 부드럽게 기어를 올립니다.',
      },
      {
        phaseName: '2구간: 순항 역치 템포 페이스',
        distanceRange: '3 ~ 15km',
        percentageRange: '15 ~ 70%',
        targetPace: `${secToPaceStr(basePaceSec - 1)} ~ ${secToPaceStr(basePaceSec + 1)}/km`,
        heartRateZone: 'Zone 3.5 (젖산역치 바로 아래 80~85%)',
        tacticalTip: '하프코스의 핵심 구간입니다. 킬로미터당 오차가 3초 이내가 되도록 완벽한 템포 감각으로 정속 주행합니다.',
        mentalCue: '완벽한 리듬. 호흡은 깊고 일정하게 유지하며 지면을 부드럽게 밀어냅니다.',
      },
      {
        phaseName: '3구간: 승부수 가속 & 라스트 킥',
        distanceRange: '15 ~ 21.0975km',
        percentageRange: '70 ~ 100%',
        targetPace: `${secToPaceStr(basePaceSec - 8)} ~ ${secToPaceStr(basePaceSec - 3)}/km`,
        heartRateZone: 'Zone 4 ~ 5 (젖산역치 돌파 88~95%)',
        tacticalTip: '15km 통과 후 남은 힘을 확인하고 1km마다 페이스를 2~3초씩 끌어올립니다. 마지막 1km는 최대 스퍼트!',
        mentalCue: '피니시가 눈앞입니다. 지금 쥐어짜는 1초가 평생 남을 나의 하프 PB가 됩니다!',
      },
    ];
    keyTactics = [
      '하프는 젖산역치(LT) 지속 능력이 승패를 가릅니다. 15km 이전에는 심박수가 레드존(Zone 5)에 진입하지 않도록 주의하세요.',
      '반환점을 돌고 나면 페이스메이커 풍선을 시야에 두고 일정한 간격을 좁혀나가는 체이싱 전술을 구사하세요.',
    ];
  } else if (is10k) {
    strategyType = 'Even Pacing (정속 순항)';
    overallPhilosophy = '초반 1km 워밍업 후 2~8km를 젖산역치(LT) 페이스로 밀어붙이고 마지막 2km 올아웃 질주하는 고출력 전략';
    phases = [
      {
        phaseName: '1구간: 포지셔닝 & 진입',
        distanceRange: '0 ~ 2km',
        percentageRange: '0 ~ 20%',
        targetPace: `${secToPaceStr(basePaceSec + 2)} ~ ${secToPaceStr(basePaceSec + 4)}/km`,
        heartRateZone: 'Zone 3 (최대심박 75~82%)',
        tacticalTip: '초반 1km를 목표 페이스보다 빠르게 달리는 실수를 절대 피하세요. 안정적인 라인을 잡습니다.',
        mentalCue: '첫 1km는 냉정하게, 몸의 시동을 부드럽게 겁니다.',
      },
      {
        phaseName: '2구간: 젖산역치(LT) 지속 한계 극복',
        distanceRange: '2 ~ 8km',
        percentageRange: '20 ~ 80%',
        targetPace: `${secToPaceStr(basePaceSec - 2)} ~ ${secToPaceStr(basePaceSec)}/km`,
        heartRateZone: 'Zone 4 (젖산역치 85~90%)',
        tacticalTip: '호흡이 거칠어지는 5~7km 구간에서 멘탈이 무너지지 않도록 케이던스(185+ spm)를 빠르게 회전시킵니다.',
        mentalCue: '숨이 차오르는 고통을 피하지 말고 즐기세요. 지금이 심폐가 강해지는 순간입니다.',
      },
      {
        phaseName: '3구간: 피니시 올아웃 가속',
        distanceRange: '8 ~ 10km',
        percentageRange: '80 ~ 100%',
        targetPace: `${secToPaceStr(basePaceSec - 10)} ~ ${secToPaceStr(basePaceSec - 4)}/km`,
        heartRateZone: 'Zone 5 (최대심박 92~98%)',
        tacticalTip: '마지막 2km 표지판을 보는 순간 팔치기를 격렬하게 하며 피니시 라인까지 무호흡 전력 질주합니다.',
        mentalCue: '결승선까지 단 8분! 내가 가진 모든 에너지를 트랙에 쏟아붓습니다!',
      },
    ];
    keyTactics = [
      '10km는 심박이 빠르게 상승하므로 대회 시작 40분 전 가벼운 조깅 1.5km와 질주(Stride) 3~4회로 심장 워밍업을 완료해야 합니다.',
      '5km 지점 급수대에서 물 한 모금으로 입안만 적시고 바로 삼키지 말고 뱉어 호흡 통로를 확보하세요.',
    ];
  } else {
    // 5K or shorter
    strategyType = 'Controlled Aggressive (선두 방어)';
    overallPhilosophy = '출발 직후 최대산소섭취량(VO2max) 영역으로 빠르게 진입하여 5km 내내 한계 속도를 유지하는 스피드 승부';
    phases = [
      {
        phaseName: '1구간: 빠른 스타트 & 정속 안착',
        distanceRange: '0 ~ 1km',
        percentageRange: '0 ~ 20%',
        targetPace: `${secToPaceStr(basePaceSec)} ~ ${secToPaceStr(basePaceSec + 2)}/km`,
        heartRateZone: 'Zone 3 ~ 4 (빠른 심박 램프업)',
        tacticalTip: '출발선 앞쪽에 자리 잡고 막힘없이 빠르게 순항 페이스로 안착합니다.',
        mentalCue: '군더더기 없는 완벽한 자세와 가벼운 발구름!',
      },
      {
        phaseName: '2구간: VO2max 한계 지속',
        distanceRange: '1 ~ 4km',
        percentageRange: '20 ~ 80%',
        targetPace: `${secToPaceStr(basePaceSec - 3)} ~ ${secToPaceStr(basePaceSec)}/km`,
        heartRateZone: 'Zone 4.5 ~ 5 (최대산소섭취량 영역)',
        tacticalTip: '젖산이 다리에 차오르더라도 보폭을 좁히고 케이던스를 높여 스피드를 유지합니다.',
        mentalCue: '짧은 거리인 만큼 타협하지 않고 버텨냅니다.',
      },
      {
        phaseName: '3구간: 피니시 올아웃 킥',
        distanceRange: '4 ~ 5km',
        percentageRange: '80 ~ 100%',
        targetPace: `${secToPaceStr(basePaceSec - 12)} ~ ${secToPaceStr(basePaceSec - 5)}/km`,
        heartRateZone: 'Zone 5 (최대 심박 95~100%)',
        tacticalTip: '남은 1km 표지판에서 상체를 앞으로 숙이고 팔을 채찍처럼 휘두르며 골인합니다.',
        mentalCue: '마지막 300m! 전력 질주로 최고 기록을 쟁취하세요!',
      },
    ];
    keyTactics = [
      '5K 레이스는 워밍업이 50%를 차지합니다. 대회 30분 전 10분 조깅 + 동적 스트레칭 + 100m 질주 3세트를 필수로 수행하세요.',
    ];
  }

  // 2. Build Energy Gel & Nutrition Advice
  let gelSchedule: EnergyGelScheduleItem[] = [];
  if (isFull) {
    gelSchedule = [
      {
        km: 0,
        timeApprox: '출발 15분 전',
        item: '스타트 에너지젤 1포 + 물 150ml',
        action: '글리코겐 사전 충전',
        note: '출발 대기 중 저혈당 방지 및 초반 에너지원 확보 (카페인 없는 기본형 권장)',
      },
      {
        km: 7,
        timeApprox: approxTimeAtKm(7, basePaceSec),
        item: '에너지젤 2호 + 급수대 물',
        action: '1차 보충',
        note: '배가 고프기 전 미리 섭취. 젤 섭취 직후 반드시 물 2모금으로 삼투압 조절',
      },
      {
        km: 15,
        timeApprox: approxTimeAtKm(15, basePaceSec),
        item: '에너지젤 3호 (전해질/BCAA 함유)',
        action: '근육 분해 억제',
        note: '근육 피로를 억제하는 아미노산/BCAA가 함유된 젤 추천',
      },
      {
        km: 23,
        timeApprox: approxTimeAtKm(23, basePaceSec),
        item: '에너지젤 4호',
        action: '하프 이후 글리코겐 보존',
        note: '25km 벽 진입 전 충분한 당분 공급. 이온음료 1컵 병행',
      },
      {
        km: 30,
        timeApprox: approxTimeAtKm(30, basePaceSec),
        item: '에너지젤 5호 (카페인 50~100mg 부스터)',
        action: '중추신경 각성 및 고통 경감',
        note: '★ 핵심 승부 젤! 카페인이 뇌의 피로 신호를 차단하고 지방 대사를 자극',
      },
      {
        km: 36,
        timeApprox: approxTimeAtKm(36, basePaceSec),
        item: '에너지젤 6호 (선택) or 포도당 캔디',
        action: '피니시 스퍼트 연료',
        note: '위장 상태가 괜찮다면 마지막 6km 올아웃을 위해 액상형 포도당 섭취',
      },
    ];
  } else if (isHalf) {
    gelSchedule = [
      {
        km: 0,
        timeApprox: '출발 15분 전',
        item: '스타트 에너지젤 1포 + 물 100ml',
        action: '초반 혈당 방어',
        note: '스타트 직후 급격한 혈당 저하를 막아주는 기본 젤',
      },
      {
        km: 8,
        timeApprox: approxTimeAtKm(8, basePaceSec),
        item: '에너지젤 2호 + 물 2모금',
        action: '중반 에너지 유지',
        note: '8~10km 급수대 직전 복용하여 물과 함께 흡수 촉진',
      },
      {
        km: 15,
        timeApprox: approxTimeAtKm(15, basePaceSec),
        item: '에너지젤 3호 (카페인 50mg 부스터)',
        action: '후반 6km 스퍼트 각성',
        note: '피로가 몰려오는 15km 지점에서 멘탈을 깨우고 라스트 가속 지원',
      },
    ];
  } else if (is10k) {
    gelSchedule = [
      {
        km: 0,
        timeApprox: '출발 20분 전',
        item: '에너지젤 1포 + 수분 100ml',
        action: '10K 완주 고출력 당원 충전',
        note: '10km는 경기 중 젤 섭취 시 위장 흡수 시간이 부족하므로 출발 전 섭취가 핵심',
      },
      {
        km: 5,
        timeApprox: approxTimeAtKm(5, basePaceSec),
        item: '급수대 이온음료 1모금 (선택: 파워젤 1/2포)',
        action: '구강 린스 & 전해질',
        note: '목을 적시는 정도로 가볍게 섭취',
      },
    ];
  } else {
    gelSchedule = [
      {
        km: 0,
        timeApprox: '출발 30분 전',
        item: 'BCAA 아미노산 음료 150ml',
        action: '순간 스피드 근육 보호',
        note: '위장에 부담 주지 않는 액상형 아미노산 섭취',
      },
    ];
  }

  const nutrition: RaceStrategyNutritionTips = {
    carboLoading: {
      timing: isFull ? 'D-3 ~ 대회 전날' : isHalf ? 'D-2 ~ 대회 전날' : '대회 전날 저녁',
      focus: isFull
        ? '체중 1kg당 7~9g 고탄수화물 축적 (간 & 근육 글리코겐 풀 충전)'
        : '소화 편한 탄수화물 위주 마일드 카보로딩 & 수분 전해질 균형',
      tips: isFull
        ? [
            '흰쌀밥, 찹쌀떡, 바나나, 파스타, 오트밀 등 순수 탄수화물 비중을 식단의 70% 이상으로 구성하세요.',
            '소화 장애와 가스를 유발하는 고식이섬유(채소 쌈, 잡곡밥)와 고지방 튀김류, 기름진 육류는 과감히 줄이세요.',
            '하루 2~2.5L 미온수 또는 이온음료를 소량씩 수시로 마셔 세포 내 수분을 넉넉히 축적하세요.',
            '대회 전날 저녁은 붉은 육류 대신 소화가 빠른 연어구이, 흰쌀밥, 된장국 등으로 평소보다 1시간 일찍 식사하세요.',
          ]
        : isHalf
        ? [
            '대회 2일 전부터 탄수화물 섭취 비중을 65% 정도로 늘리고 수분을 충분히 섭취하세요.',
            '전날 밤 맵거나 기름진 야식, 알코올 섭취를 엄격히 금지합니다.',
            '취침 전 전해질 음료 한 컵으로 체내 미네랄 농도를 맞춰두세요.',
          ]
        : [
            '과식하지 말고 평소 익숙한 한식(백반, 바나나, 빵 등) 위주로 편안하게 식사하세요.',
            '수분 섭취를 적절히 유지하여 갈증 없는 상태로 잠자리에 드세요.',
          ],
    },
    raceMorning: {
      timing: '대회 3~4시간 전 & 출발 1시간 전',
      focus: '위장 트러블 제로(Zero) 달성 & 출발 직전 안정적 혈당 세팅',
      tips: [
        '출발 3~3.5시간 전: 흰쌀밥 반 공기+김/된장국, 인절미/바나나 2개, 토스트+꿀 등 저섬유질 탄수화물 400~500kcal를 섭취하세요.',
        '출발 2시간 전: 식사를 완전히 마치고 이후 고형 음식 섭취를 중단하여 위를 완전히 비웁니다.',
        '출발 60분 전: 전해질 음료 200ml를 천천히 마시고 화장실을 다녀와 장을 비웁니다.',
        '출발 15~20분 전: 스타트 에너지젤 1포 + 물 100~150ml를 마시고 스트레칭을 마무리하세요.',
      ],
    },
    duringRace: {
      timing: '레이스 진행 중 (매 5km / 35~45분)',
      hydrationStrategy: isFull
        ? '갈증을 느끼면 이미 체중의 2% 탈수가 발생한 상태입니다. 5km마다 설치된 모든 급수대에서 물 100ml와 스포츠음료 100ml를 번갈아 조금씩 홀짝이며 마시세요.'
        : '매 5km 급수대에서 멈추지 말고 컵 상단을 V자로 접어 입에 흘리지 않게 2~3모금만 삼키세요.',
      energyGelSchedule: gelSchedule,
      tips: [
        '에너지젤은 반드시 급수대 100m 전에 꺼내 입에 넣고, 급수대의 생수로 입을 헹구며 삼켜야 흡수가 빠르고 위경련이 없습니다.',
        '이온음료와 에너지젤을 동시에 진하게 들이키면 삼투압으로 설사를 유발할 수 있으니 젤 섭취 시엔 맹물(생수)을 추천합니다.',
        '더운 날씨라면 젖은 스폰지로 뒷목과 손목을 닦아 체온 상승을 능동적으로 억제하세요.',
      ],
    },
  };

  const keyChecklist = [
    '배번호표(Bib) 앞면 부착 완료 (옷핀 4개 고정 or 마그네틱 홀더)',
    '기록칩 신발끈 결속 상태 확인',
    '마라톤 레이싱화 & 물집 방지 테이핑 / 발가락 양말',
    '바세린 또는 쓸림 방지 크림 (겨드랑이, 사타구니, 젖꼭지 니플패치 필수)',
    '에너지젤 챙기기 (러닝벨트 또는 싱글렛 포켓에 개봉하기 쉽게 수납)',
    '대회 당일 기온별 장갑/팔토시/선글라스/러닝캡 착용 여부 점검',
  ];

  const summary = `${raceName} (${course}, ${distanceKm}km) 대회를 위한 AI 맞춤 전략입니다. 목표 시간 ${formattedTargetTime} (목표 페이스 ${formattedBasePace}/km) 달성을 위해 철저한 ${strategyType} 전술과 체계적인 ${gelSchedule.length}단계 영양 섭취 타임라인을 준수하세요.`;

  return {
    raceName,
    course,
    distanceKm,
    targetTime: formattedTargetTime,
    targetPace: formattedBasePace,
    dDay,
    summary,
    nutrition,
    pacing: {
      overallPhilosophy,
      strategyType,
      recommendedCadence,
      phases,
      keyTactics,
    },
    keyChecklist,
    generatedAt: new Date().toISOString(),
    source: 'sports-science-engine',
  };
}
