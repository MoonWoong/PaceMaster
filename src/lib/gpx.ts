/**
 * GPX 코스 처리 유틸리티
 *
 * · parseGpx     : Garmin 등에서 내보낸 .gpx 텍스트를 좌표 배열로 파싱
 * · resampleRoute: 지도/카드에 그리기 좋게 등간격으로 다운샘플링 (기본 160점)
 * · buildRouteMap: 실제 지도 타일(OpenStreetMap)을 받아 그레이스케일 맵 이미지를 생성
 *   (공유 카드가 9:13 세로형이라 지도도 세로로 길게, 코스는 위쪽 1/3 지점에 앉춘다)
 *
 * 지도 이미지는 data URL 로 저장되므로 공유 카드 Canvas 캡처(CORS taint) 문제가 없다.
 */

export interface ParsedGpx {
  name?: string;
  points: [number, number][]; // [lat, lng]
  elevation: number[];
  distanceKm: number;
  elevationGainM: number;
  minElevM: number;
  maxElevM: number;
  /** 훈련 시작 시각 "HH:MM" (Asia/Seoul) — GPX의 첫 <time> 또는 <metadata><time> */
  startTime?: string;
}

export interface RouteMapImage {
  dataUrl: string;
  /** 캔버스 가장자리의 위경도 : [minLat, minLon, maxLat, maxLon] */
  bbox: [number, number, number, number];
  attribution: string;
}

const EARTH_R = 6371000;

function toRad(v: number): number {
  return (v * Math.PI) / 180;
}

export function haversineM(
  a: [number, number],
  b: [number, number]
): number {
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

export function pathDistanceM(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineM(points[i - 1], points[i]);
  return total;
}

/** .gpx 텍스트 → 좌표/고도 배열 */
export function parseGpx(xml: string): ParsedGpx {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('GPX 형식을 읽을 수 없습니다.');
  }

  let nodes = Array.from(doc.getElementsByTagName('trkpt'));
  if (!nodes.length) nodes = Array.from(doc.getElementsByTagName('rtept'));

  const points: [number, number][] = [];
  const elevation: number[] = [];
  // <ele> 값이 실제로 있던 좌표인지 여부 (배열의 elevation은 호환을 위해 없으면 0을 채운다)
  const hasElevation: boolean[] = [];

  nodes.forEach((node) => {
    const lat = parseFloat(node.getAttribute('lat') || '');
    const lon = parseFloat(node.getAttribute('lon') || '');
    if (!isFinite(lat) || !isFinite(lon)) return;
    const eleNode = node.getElementsByTagName('ele')[0];
    const ele = eleNode ? parseFloat(eleNode.textContent || '') : NaN;
    points.push([lat, lon]);
    elevation.push(isFinite(ele) ? ele : 0);
    hasElevation.push(isFinite(ele));
  });

  if (points.length < 2) {
    throw new Error('GPX에 좌표가 2개 미만입니다.');
  }

  let gain = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;
  elevation.forEach((e, i) => {
    // <ele>가 없는 좌표는 고도 통계·상승 누적에서 제외한다.
    if (!hasElevation[i]) return;
    minElev = Math.min(minElev, e);
    maxElev = Math.max(maxElev, e);
    // 해발 0m 이하(해안·강변) 고도도 실제 <ele> 값이 있으면 이전 점과 비교해 상승을 누적한다.
    if (i > 0 && hasElevation[i - 1]) {
      const diff = e - elevation[i - 1];
      if (diff > 0.5) gain += diff;
    }
  });

  const nameNode = doc.getElementsByTagName('trk')[0]?.getElementsByTagName('name')[0];

  // 시작 시각: <time>이 있는 첫 트랙포인트, 없으면 <metadata><time>
  let startTime: string | undefined;
  for (const node of nodes) {
    const trkptTime = node.getElementsByTagName('time')[0]?.textContent?.trim();
    if (!trkptTime) continue;
    startTime = kstHhMm(trkptTime);
    if (startTime) break;
  }
  if (!startTime) {
    const metaTime = doc
      .getElementsByTagName('metadata')[0]
      ?.getElementsByTagName('time')[0]
      ?.textContent?.trim();
    startTime = kstHhMm(metaTime);
  }

  return {
    name: nameNode?.textContent?.trim() || undefined,
    points,
    elevation,
    distanceKm: pathDistanceM(points) / 1000,
    elevationGainM: Math.round(gain),
    minElevM: isFinite(minElev) ? Math.round(minElev) : 0,
    maxElevM: isFinite(maxElev) ? Math.round(maxElev) : 0,
    startTime,
  };
}

/** ISO 시각 → Asia/Seoul 기준 "HH:MM" (잘못된 값이면 undefined) */
export function kstHhMm(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return undefined;
  try {
    return d
      .toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Seoul',
      })
      .slice(0, 5);
  } catch {
    return undefined;
  }
}

/** 등거리 기준으로 maxPoints 개까지 줄인다 (첫·끝 점은 항상 포함) */
export function resampleRoute(
  points: [number, number][],
  elevation: number[],
  maxPoints = 160
): { points: [number, number][]; elevation: number[] } {
  if (points.length <= maxPoints) return { points, elevation };

  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + haversineM(points[i - 1], points[i]));
  }
  const total = cum[cum.length - 1];
  const outPts: [number, number][] = [];
  const outEle: number[] = [];
  const step = total / (maxPoints - 1);
  let cursor = 0;

  for (let k = 0; k < maxPoints; k++) {
    const target = Math.min(total, k * step);
    while (cursor < cum.length - 2 && cum[cursor + 1] < target) cursor++;
    outPts.push(points[cursor]);
    outEle.push(elevation[cursor] ?? 0);
  }
  outPts[outPts.length - 1] = points[points.length - 1];
  outEle[outEle.length - 1] = elevation[elevation.length - 1] ?? 0;
  return { points: outPts, elevation: outEle };
}

/* ── 지도 이미지 생성 ───────────────────────────────────────────────────── */

const MAP_IMG_W = 900;
const MAP_IMG_H = 1300;
const STORE_W = 760;
const STORE_H = Math.round((STORE_W * MAP_IMG_H) / MAP_IMG_W);
/** 코스가 이미지에서 차지하는 최대 비율 · 세로 위치 (공유 카드 9:13 비율과 맞춤) */
const ROUTE_BOX_W = 0.86;
const ROUTE_BOX_H = 0.44;
const ROUTE_ANCHOR_Y = 0.3;
const MAX_TILES = 60;
const OSM_TILE = 'https://tile.openstreetmap.org';

function mercY(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + toRad(lat) / 2));
}

function invMercY(y: number): number {
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}

function lonToWorldX(lon: number, scale: number): number {
  return ((lon + 180) / 360) * scale;
}

function latToWorldY(lat: number, scale: number): number {
  return ((1 - mercY(lat) / Math.PI) / 2) * scale;
}

function loadTile(z: number, x: number, y: number): Promise<HTMLImageElement | null> {
  return fetch(`${OSM_TILE}/${z}/${x}/${y}.png`, { mode: 'cors', cache: 'force-cache' })
    .then((r) => (r.ok ? r.blob() : null))
    .then((blob) => {
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      return new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        img.src = url;
      });
    })
    .catch(() => null);
}

/**
 * 코스 좌표를 감싸는 지도 이미지를 만든다.
 * 실패(타일 차단·오프라인 등)하면 null 을 돌려주고, 카드는 벡터 맵으로 폴백한다.
 */
export async function buildRouteMap(
  points: [number, number][]
): Promise<RouteMapImage | null> {
  if (typeof document === 'undefined' || points.length < 2) return null;

  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);

  // 코스가 카드의 정보 영역 위쪽에 놓이도록, 세로로 긴 지도에 코스를 위쪽에 배치한다
  let zoom = 0;
  let scale = 0;
  for (let z = 17; z >= 11; z--) {
    const s = 256 * Math.pow(2, z);
    const wPx = lonToWorldX(maxLon, s) - lonToWorldX(minLon, s);
    const hPx = latToWorldY(minLat, s) - latToWorldY(maxLat, s);
    if (wPx <= MAP_IMG_W * ROUTE_BOX_W && hPx <= MAP_IMG_H * ROUTE_BOX_H) {
      zoom = z;
      scale = s;
      break;
    }
  }
  if (!zoom) return null;

  const cx = (lonToWorldX(minLon, scale) + lonToWorldX(maxLon, scale)) / 2;
  const cy = (latToWorldY(maxLat, scale) + latToWorldY(minLat, scale)) / 2;
  const canvasLeft = cx - MAP_IMG_W * 0.5;
  const canvasTop = cy - MAP_IMG_H * ROUTE_ANCHOR_Y;

  const t0x = Math.floor(canvasLeft / 256);
  const t1x = Math.floor((canvasLeft + MAP_IMG_W - 1) / 256);
  const t0y = Math.floor(canvasTop / 256);
  const t1y = Math.floor((canvasTop + MAP_IMG_H - 1) / 256);
  const tileCount = (t1x - t0x + 1) * (t1y - t0y + 1);
  if (tileCount > MAX_TILES) return null;

  const jobs: Promise<void>[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = MAP_IMG_W;
  canvas.height = MAP_IMG_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#F2F1EC';
  ctx.fillRect(0, 0, MAP_IMG_W, MAP_IMG_H);

  let failed = false;
  for (let tx = t0x; tx <= t1x; tx++) {
    for (let ty = t0y; ty <= t1y; ty++) {
      jobs.push(
        loadTile(zoom, tx, ty).then((img) => {
          if (!img) {
            failed = true;
            return;
          }
          ctx.drawImage(img, tx * 256 - canvasLeft, ty * 256 - canvasTop);
        })
      );
    }
  }
  await Promise.all(jobs);
  if (failed) return null;

  // 컬러 지도 → 뉴트럴 그레이스케일 (테마별 틴트는 카드에서 입힌다)
  ctx.globalCompositeOperation = 'saturation';
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, MAP_IMG_W, MAP_IMG_H);
  ctx.globalCompositeOperation = 'source-over';

  // 저장 용량 절감을 위해 축소 후 JPEG 로 보관
  const store = document.createElement('canvas');
  store.width = STORE_W;
  store.height = STORE_H;
  const sctx = store.getContext('2d');
  if (!sctx) return null;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  // 카드 위에서도 지도가 보이도록 대비를 살짝 올려 저장
  try {
    (sctx as CanvasRenderingContext2D & { filter: string }).filter =
      'contrast(1.45) brightness(0.92)';
  } catch {
    /* filter 미지원 — 그대로 저장 */
  }
  sctx.drawImage(canvas, 0, 0, STORE_W, STORE_H);

  // worldY(월드 픽셀) → mercator y → 위도
  const mercAtWorldY = (worldY: number) => (1 - (2 * worldY) / scale) * Math.PI;

  // [minLat, minLon, maxLat, maxLon] — 캔버스 가장자리 기준
  const bbox: [number, number, number, number] = [
    invMercY(mercAtWorldY(canvasTop + MAP_IMG_H)),
    (canvasLeft / scale) * 360 - 180,
    invMercY(mercAtWorldY(canvasTop)),
    ((canvasLeft + MAP_IMG_W) / scale) * 360 - 180,
  ];

  return {
    dataUrl: store.toDataURL('image/jpeg', 0.72),
    bbox,
    attribution: '© OpenStreetMap contributors',
  };
}
