import subwayDataJson from '../json/subway_data.json';
import {
  hmToSeconds,
  secondsToHm,
  extractCurrentStation,
  parseKSTDate,
  formatKSTTime,
  getDirectionLabel,
} from './subwayFormat';

export {
  hmToSeconds,
  secondsToHm,
  extractCurrentStation,
  parseKSTDate,
  formatKSTTime,
  getDirectionLabel,
};

export interface StationEdge {
  to: string;
  sec: number;
  express_sec?: number;
}

export interface StationInfo {
  line_num: string;
  station_name: string;
  station_nm: string; // mapped from station_name for backwards compatibility
  station_alias: string[];
  station_cd: string;
  fr_code: string;
  is_express?: boolean;
  hm: string;
  hm2: string;
  adj_hm: string;
  adj_hm2: string;
  edges?: StationEdge[];
}

let cachedStations: StationInfo[] | null = null;
let cachedByLine: Map<string, StationInfo[]> | null = null;

export function loadStationsData(): StationInfo[] {
  if (cachedStations) return cachedStations;

  cachedStations = (subwayDataJson as Array<Omit<StationInfo, 'station_nm'>>).map((d) => ({
    ...d,
    station_nm: d.station_name,
  })) as StationInfo[];

  const byLine = new Map<string, StationInfo[]>();
  for (const st of cachedStations) {
    let list = byLine.get(st.line_num);
    if (!list) {
      list = [];
      byLine.set(st.line_num, list);
    }
    list.push(st);
  }
  cachedByLine = byLine;

  return cachedStations;
}

function getStationsByLine(normalizedLine: string): StationInfo[] {
  if (!cachedByLine) {
    loadStationsData();
  }
  return cachedByLine?.get(normalizedLine) ?? [];
}

// 노선 이름 표준화 (API 호선명 -> subway_data.json 호선명)
export function normalizeLineName(lineName: string): string {
  if (!lineName) return lineName;
  const trimmed = lineName.trim();

  const aliasLineMap: Record<string, string> = {
    경의중앙선: '경의선',
    우이신설선: '우이신설경전철',
    인천1호선: '인천선',
    김포골드라인: '김포도시철도',
    용인에버라인: '용인경전철',
  };
  if (aliasLineMap[trimmed]) {
    return aliasLineMap[trimmed];
  }

  // '2호선' -> '02호선' (단, 인천2호선은 제외)
  const match = trimmed.match(/^(\d+)호선$/);
  if (match) {
    const num = parseInt(match[1], 10);
    return `${num.toString().padStart(2, '0')}호선`;
  }
  return trimmed;
}

export function normalizeRouteLine(lineName: string): string {
  const match = lineName.match(/^0?(\d+)호선$/);
  if (match) {
    return parseInt(match[1], 10).toString();
  }
  return lineName;
}

/** 2호선 경로 추적에서 제외할 지선 fr_code (용답~신설동 211-n, 신정~까치산 234-n) */
const LINE2_BRANCH_FR_CODE = /^(211|234)-\d+$/;

export function isExcludedFromLine2Route(frCode: string): boolean {
  return LINE2_BRANCH_FR_CODE.test(frCode);
}

function cleanStationQuery(name: string): string {
  if (!name) return '';
  return name
    .replace(/\(.*?\)/g, '')
    .replace(/방면.*$/, '')
    .replace(/순환.*$/, '')
    .replace(/행$/, '')
    .replace(/역$/, '')
    .trim();
}

function matchStationName(a: string, b: string): boolean {
  if (!a || !b) return false;
  const cleanA = cleanStationQuery(a);
  const cleanB = cleanStationQuery(b);
  if (!cleanA || !cleanB) return false;
  return a === b || cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA);
}

/** 2호선 지선(211-n, 234-n) 역인지 역명으로 확인 */
export function isLine2BranchStation(lineName: string, stationName: string): boolean {
  if (!stationName) return false;
  if (normalizeLineName(lineName) !== '02호선') return false;

  const station = loadStationsData().find(
    (s) => s.line_num === '02호선' && matchStationName(s.station_nm, stationName)
  );
  return station ? isExcludedFromLine2Route(station.fr_code) : false;
}

/**
 * 그래프 내에서 startCode -> endCode 까지의 최단 경로(fr_code 배열)를 BFS로 탐색합니다.
 */
function bfsShortestPath(
  byCode: Map<string, StationInfo>,
  startCode: string,
  endCode: string,
  allowedFilter?: (code: string) => boolean
): string[] | null {
  if (startCode === endCode) return [startCode];
  const queue: string[][] = [[startCode]];
  const visited = new Set<string>([startCode]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const curr = path[path.length - 1];
    const node = byCode.get(curr);
    if (!node || !node.edges) continue;

    for (const edge of node.edges) {
      if (allowedFilter && !allowedFilter(edge.to)) continue;
      if (edge.to === endCode) {
        return [...path, edge.to];
      }
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push([...path, edge.to]);
      }
    }
  }
  return null;
}

/**
 * 시작 노드 이전의 역(prevStation 표시 및 경로 맥락 유지용)을 역방향 간선으로 추적합니다.
 */
function traceBackwardPrefix(
  byCode: Map<string, StationInfo>,
  startCode: string,
  excludeCodes: Set<string>,
  maxSteps = 5
): string[] {
  const prefix: string[] = [];
  let curr = startCode;
  const seen = new Set<string>(excludeCodes);
  seen.add(curr);

  for (let step = 0; step < maxSteps; step++) {
    // curr로 들어오는 간선(u -> curr)을 가진 후보 역 탐색
    let prevCandidate: string | null = null;
    for (const [code, st] of byCode.entries()) {
      if (seen.has(code)) continue;
      if (st.edges?.some((e) => e.to === curr)) {
        prevCandidate = code;
        break;
      }
    }
    if (!prevCandidate) break;
    prefix.unshift(prevCandidate);
    seen.add(prevCandidate);
    curr = prevCandidate;
  }
  return prefix;
}

/**
 * 그래프 탐색(BFS)을 기반으로 현재 열차의 운행 경로(이전역 포함 ~ 종착역)를 반환합니다.
 */
export function getStationsForLine(
  lineName: string,
  updnLine: string,
  currentStationName?: string,
  bstatnNm?: string
): StationInfo[] {
  const normalized = normalizeLineName(lineName);
  const lineStations = getStationsByLine(normalized);
  if (lineStations.length === 0) return [];

  const byCode = new Map<string, StationInfo>();
  lineStations.forEach((s) => byCode.set(s.fr_code, s));

  const findStation = (name?: string): StationInfo | undefined => {
    if (!name) return undefined;
    const cleaned = cleanStationQuery(name);
    if (!cleaned) return undefined;
    return (
      lineStations.find((s) => cleanStationQuery(s.station_nm) === cleaned) ||
      lineStations.find((s) => matchStationName(s.station_nm, cleaned)) ||
      lineStations.find((s) => s.station_alias?.some((a) => matchStationName(a, cleaned)))
    );
  };

  const currStation = findStation(currentStationName);
  const destStation = findStation(bstatnNm);

  // 1) 2호선 처리 (본선 순환 vs 성수/신정 지선)
  if (normalized === '02호선') {
    const checkSeongsu = (st?: StationInfo) =>
      Boolean(st && (st.fr_code.startsWith('211-') || ['신설동', '용두', '신답', '용답'].includes(st.station_nm)));
    const checkSinjeong = (st?: StationInfo) =>
      Boolean(st && (st.fr_code.startsWith('234-') || ['까치산', '신정네거리', '양천구청', '도림천'].includes(st.station_nm)));

    const isSeongsu = checkSeongsu(currStation) || checkSeongsu(destStation);
    const isSinjeong = checkSinjeong(currStation) || checkSinjeong(destStation);

    if (!isSeongsu && !isSinjeong) {
      // 2호선 본선 순환: 201 ~ 243
      const mainLoop = lineStations
        .filter((s) => /^\d+$/.test(s.fr_code))
        .sort((a, b) => a.fr_code.localeCompare(b.fr_code, undefined, { numeric: true }));

      // 외선(상행, updnLine '0')은 역방향(243 -> 201), 내선(하행, updnLine '1')은 정방향(201 -> 243)
      const isOuterLoop = updnLine === '0' || updnLine.includes('상행') || updnLine.includes('외선');
      const orderedLoop = isOuterLoop ? [...mainLoop].reverse() : [...mainLoop];

      // 순환선이 끊기지 않도록 2배 확장하되 각 스텝의 간선 소요시간을 정확히 매핑
      const doubled = [...orderedLoop, ...orderedLoop];
      return populatePathEdgeTimes(doubled, byCode);
    }
  }

  // 2) 일반 및 분기 노선: 현재역과 종착역이 모두 파악되면 그래프 최단 경로(BFS) 탐색
  if (currStation && destStation && currStation.fr_code !== destStation.fr_code) {
    const forwardCodes = bfsShortestPath(byCode, currStation.fr_code, destStation.fr_code);
    if (forwardCodes && forwardCodes.length > 0) {
      const backwardPrefix = traceBackwardPrefix(
        byCode,
        currStation.fr_code,
        new Set(forwardCodes),
        3
      );
      const fullCodes = [...backwardPrefix, ...forwardCodes];
      const resultStations = fullCodes
        .map((c) => byCode.get(c))
        .filter((s): s is StationInfo => Boolean(s));
      return populatePathEdgeTimes(resultStations, byCode);
    }
  }

  // 3) 종착역만 있거나 현재역===종착역인 경우: 노선 기점부터 종착역까지의 그래프 경로 탐색
  if (destStation) {
    // 기점 후보(연결된 간선이 1개인 끝단 역들 또는 첫 역)에서 destStation으로 가장 긴/적절한 경로 탐색
    const endpoints = lineStations.filter((s) => (s.edges?.length || 0) <= 1 && s.fr_code !== destStation.fr_code);
    const startCandidate = currStation || endpoints[0] || lineStations[0];
    const pathCodes = bfsShortestPath(byCode, startCandidate.fr_code, destStation.fr_code);
    if (pathCodes && pathCodes.length > 1) {
      const prefix = traceBackwardPrefix(byCode, startCandidate.fr_code, new Set(pathCodes), 5);
      const resultStations = [...prefix, ...pathCodes]
        .map((c) => byCode.get(c))
        .filter((s): s is StationInfo => Boolean(s));
      return populatePathEdgeTimes(resultStations, byCode);
    }
  }

  // 4) 기본 폴백: 세그먼트 순서(이미 generate_subway_data.js에서 토폴로지 정렬됨) 및 상하행 방향 적용
  const fallbackList = [...lineStations];
  if (updnLine === '0' || updnLine.includes('상행') || updnLine.includes('외선')) {
    fallbackList.reverse();
  }
  return populatePathEdgeTimes(fallbackList, byCode);
}

/**
 * 경로 배열 내 연속된 역(path[i-1] -> path[i])의 그래프 간선 소요시간(sec)을
 * adj_hm 및 adj_hm2에 직접 매핑하여 RouteTrackerClient가 방향에 무관하게 정확한 시간을 쓰도록 보장합니다.
 */
function populatePathEdgeTimes(path: StationInfo[], byCode: Map<string, StationInfo>): StationInfo[] {
  return path.map((st, idx) => {
    const clone: StationInfo = { ...st };
    if (idx > 0) {
      const prev = path[idx - 1];
      const prevNode = byCode.get(prev.fr_code);
      const edge = prevNode?.edges?.find((e) => e.to === st.fr_code);
      if (edge && edge.sec > 0) {
        const hmStr = secondsToHm(edge.sec);
        clone.adj_hm = hmStr;
        clone.adj_hm2 = hmStr;
      }
    }
    return clone;
  });
}

// 순수 포맷/파싱 함수는 ./subwayFormat에서 import 후 상단에서 re-export 됨

/**
 * 역 이름의 별칭(Alias)이 있는 경우 실제 이름(NM)으로 변환합니다.
 */
export function getStationRealName(searchName: string): string {
  const trimmed = searchName?.trim();
  if (!trimmed) return searchName;

  // 서울/서울역은 일반 지하철 표준명인 '서울역'으로 통일 (GTX-A '서울' 매칭 방지)
  const canonicalInput = trimmed === '서울' ? '서울역' : trimmed;
  const cleanName = canonicalInput === '서울역' ? '서울역' : canonicalInput.replace(/역$/, '');

  const stations = loadStationsData();
  const match = stations.find(
    (s) =>
      !s.line_num.toUpperCase().includes('GTX') &&
      (s.station_nm === cleanName ||
        s.station_nm === canonicalInput ||
        (s.station_alias && s.station_alias.includes(cleanName)) ||
        (s.station_alias && s.station_alias.includes(canonicalInput)))
  );

  if (match) {
    // API에 질의하기 위한 정식 명칭은 주로 station_alias의 첫 번째 요소에 저장됨 (예: "천호(풍납토성)")
    return match.station_alias && match.station_alias.length > 0
      ? match.station_alias[0]
      : match.station_nm;
  }

  return canonicalInput;
}

// getDirectionLabel은 ./subwayFormat에서 import 후 re-export 됨

/**
 * 프로젝트 정적 노선 그래프 및 경로 탐색을 기반으로 다음 정차역명을 도출합니다.
 */
export function getNextStation(
  currentStationName: string,
  lineName: string,
  updnLine: string,
  bstatnNm?: string,
  fallbackTrainLineNm?: string
): string {
  if (!currentStationName) return '';

  const normalized = normalizeLineName(lineName);
  const lineStations = getStationsByLine(normalized);

  if (lineStations.length > 0) {
    const byCode = new Map<string, StationInfo>();
    lineStations.forEach((s) => byCode.set(s.fr_code, s));

    const findStation = (name?: string): StationInfo | undefined => {
      if (!name) return undefined;
      const cleaned = cleanStationQuery(name);
      if (!cleaned) return undefined;
      return (
        lineStations.find((s) => cleanStationQuery(s.station_name) === cleaned) ||
        lineStations.find((s) => matchStationName(s.station_name, cleaned)) ||
        lineStations.find((s) => s.station_alias?.some((a) => matchStationName(a, cleaned)))
      );
    };

    const curr = findStation(currentStationName);

    // 1) 2호선 본선 순환선 (201~243)
    if (normalized === '02호선' && curr && /^\d+$/.test(curr.fr_code)) {
      const isOuter = updnLine === '0' || updnLine.includes('상행') || updnLine.includes('외선');
      const currNum = parseInt(curr.fr_code, 10);
      if (currNum >= 201 && currNum <= 243) {
        const targetNum = isOuter
          ? (currNum === 201 ? 243 : currNum - 1)
          : (currNum === 243 ? 201 : currNum + 1);
        const target = byCode.get(String(targetNum));
        if (target) return target.station_name;
      }
    }

    // 2) 종착역(bstatnNm)이 있으면 그래프 최단 경로 탐색으로 다음역 도출
    const dest = findStation(bstatnNm);
    if (curr && dest && curr.fr_code !== dest.fr_code) {
      const path = bfsShortestPath(byCode, curr.fr_code, dest.fr_code);
      if (path && path.length > 1) {
        const nextNode = byCode.get(path[1]);
        if (nextNode) return nextNode.station_name;
      }
    }

    // 3) 종착역 BFS가 없거나 매칭되지 않은 경우, 현재역 edges 중 방향에 맞는 역 선택
    if (curr && curr.edges && curr.edges.length > 0) {
      const isUp = updnLine === '0' || updnLine.includes('상행') || updnLine.includes('외선');
      const candidateEdges = curr.edges
        .map((e) => byCode.get(e.to))
        .filter((s): s is StationInfo => Boolean(s));

      if (candidateEdges.length === 1) {
        return candidateEdges[0].station_name;
      }

      for (const cand of candidateEdges) {
        const cmp = cand.fr_code.localeCompare(curr.fr_code, undefined, { numeric: true });
        if (isUp && cmp < 0) return cand.station_name;
        if (!isUp && cmp > 0) return cand.station_name;
      }

      if (candidateEdges.length > 0) {
        return candidateEdges[0].station_name;
      }
    }
  }

  // 4) Fallback: API trainLineNm 문자열에서 파싱 (예: "청량리행 - 종각방면" -> "종각")
  if (fallbackTrainLineNm) {
    const parts = fallbackTrainLineNm.split('-');
    if (parts.length > 1) {
      return parts[1].replace(/방면/g, '').trim();
    }
  }

  return '';
}
