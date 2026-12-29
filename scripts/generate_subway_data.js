const fs = require('fs');
const path = require('path');

// 1계층(원본 마스터 + 자동 수집) / 2계층(최소 수동 오버라이드) / 3계층(통합 산출물)
const stationsPath = path.join(__dirname, '../json/stations.json');
const aliasesPath = path.join(__dirname, '../json/stations_nm_alias.json');
const measuredEdgesPath = path.join(__dirname, '../json/measured_edges.json');
const edgeOverridesPath = path.join(__dirname, '../json/edge_overrides.json');
const outputPath = path.join(__dirname, '../json/subway_data.json');

const stationsData = JSON.parse(fs.readFileSync(stationsPath, 'utf8')).DATA;
const aliasesData = fs.existsSync(aliasesPath)
  ? JSON.parse(fs.readFileSync(aliasesPath, 'utf8'))
  : [];
const measuredData = fs.existsSync(measuredEdgesPath)
  ? JSON.parse(fs.readFileSync(measuredEdgesPath, 'utf8'))
  : { express_stops: {}, edges: {} };
const overrideData = fs.existsSync(edgeOverridesPath)
  ? JSON.parse(fs.readFileSync(edgeOverridesPath, 'utf8'))
  : { express_stops_add: {}, express_stops_remove: {}, edges: {} };
const prevSubwayData = fs.existsSync(outputPath)
  ? JSON.parse(fs.readFileSync(outputPath, 'utf8'))
  : null;

function secondsToHm(seconds) {
  if (isNaN(seconds) || seconds <= 0) return '0:00';
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return `${m}:${rs.toString().padStart(2, '0')}`;
}

function compareFrCode(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function edgeKey(line, fromName, toName) {
  return `${line}|${fromName}->${toName}`;
}

// 별칭(서울시 실시간 도착 API 공식 괄호 부역명 참조 데이터) 매핑
const aliasMap = {};
stationsData.forEach((st) => {
  const nm = st.station_nm;
  if (!aliasMap[nm]) aliasMap[nm] = new Set();
});

aliasesData.forEach((item) => {
  const statnNm = item.STATN_NM;
  const statnAlias = item.STATN_ALIAS;

  Object.keys(aliasMap).forEach((nm) => {
    if (statnNm === nm || statnAlias === nm || statnNm.startsWith(nm + '(')) {
      if (statnNm !== nm) aliasMap[nm].add(statnNm);
      if (statnAlias !== nm) aliasMap[nm].add(statnAlias);
    }
  });
});

// 노선별 역 그룹핑
const lines = {};
stationsData.forEach((station) => {
  const line = station.line_num;
  if (!lines[line]) lines[line] = [];
  lines[line].push(station);
});

/**
 * 노선별 분기·순환·특수 코드 정렬을 반영하여 세그먼트(연속된 fr_code 배열) 목록을 반환합니다.
 */
function buildLineSegments(line, lineStations) {
  const codeSet = new Set(lineStations.map((s) => s.fr_code));
  const has = (c) => codeSet.has(c);

  if (line === '01호선') {
    const gyeongwonNorth = ['100-3', '100-2', '100-1'].filter(has);
    const mainGyeongin = [...codeSet]
      .filter((c) => /^\d+$/.test(c))
      .sort(compareFrCode);
    const seg1 = [...gyeongwonNorth, ...mainGyeongin];

    const gyeongbuMain = [...codeSet]
      .filter((c) => /^P\d+$/.test(c))
      .sort(compareFrCode);
    const seg2 = ['141', ...gyeongbuMain].filter(has);

    const seg3 = ['P144', 'P144-1'].filter(has);
    const seg4 = ['P157', 'P157-1'].filter(has);

    return [{ codes: seg1 }, { codes: seg2 }, { codes: seg3 }, { codes: seg4 }];
  }

  if (line === '02호선') {
    const mainLoop = [...codeSet]
      .filter((c) => /^\d+$/.test(c))
      .sort(compareFrCode);
    const segMain = [...mainLoop, mainLoop[0]];
    const seongsu = ['211', ...[...codeSet].filter((c) => c.startsWith('211-')).sort(compareFrCode)];
    const sinjeong = ['234', ...[...codeSet].filter((c) => c.startsWith('234-')).sort(compareFrCode)];
    return [{ codes: segMain }, { codes: seongsu }, { codes: sinjeong }];
  }

  if (line === '05호선') {
    const mainHanam = [...codeSet]
      .filter((c) => /^\d+$/.test(c))
      .sort(compareFrCode);
    const macheon = ['548', ...[...codeSet].filter((c) => c.startsWith('P5')).sort(compareFrCode)];
    return [{ codes: mainHanam }, { codes: macheon }];
  }

  if (line === '06호선') {
    const eungamLoop = ['610', '611', '612', '613', '614', '615', '610'].filter(has);
    const mainLine = ['610', ...[...codeSet].filter((c) => parseInt(c, 10) >= 616).sort(compareFrCode)].filter(has);
    return [{ codes: eungamLoop, oneWay: true }, { codes: mainLine }];
  }

  if (line === '경의선') {
    const gyeonguiWest = [...codeSet]
      .filter((c) => /^K3\d+$/.test(c))
      .sort(compareFrCode)
      .reverse();
    const jungangEast = [...codeSet]
      .filter((c) => /^K1\d+$/.test(c))
      .sort(compareFrCode);
    const mainSeg = [...gyeonguiWest, ...(has('K826') ? ['K826'] : []), ...jungangEast];
    const seoulBranch = ['K315', 'P312', 'P313'].filter(has);
    return [{ codes: mainSeg }, { codes: seoulBranch }];
  }

  if (line === '경춘선') {
    const mainSeg = [...codeSet]
      .filter((c) => c !== 'P116')
      .sort(compareFrCode);
    const gwangundaeBranch = ['P116', 'P120'].filter(has);
    return [{ codes: mainSeg }, { codes: gwangundaeBranch }];
  }

  if (line === '공항철도') {
    const ordered = [
      'A01', 'A02', 'A03', 'A04', 'A042', 'A05',
      'A06', 'A07', 'A071', 'A072', 'A08', 'A09', 'A10', 'A11'
    ].filter(has);
    return [{ codes: ordered }];
  }

  const sorted = [...codeSet].sort(compareFrCode);
  return [{ codes: sorted }];
}

// 검증 게이트 2 준비: 노선별 실존 역명 집합
const lineStationNames = new Map();
for (const [line, list] of Object.entries(lines)) {
  lineStationNames.set(line, new Set(list.map((s) => s.station_nm)));
}

const validationErrors = [];

function checkStationExists(sourceLabel, line, name) {
  const nameSet = lineStationNames.get(line);
  if (!nameSet) {
    validationErrors.push(`[미매칭 노선] ${sourceLabel}: 알 수 없는 노선 "${line}"`);
    return false;
  }
  if (!nameSet.has(name)) {
    validationErrors.push(`[미매칭 역명] ${sourceLabel}: "${line}"에 "${name}" 역이 없습니다.`);
    return false;
  }
  return true;
}

// measured_edges.json 및 edge_overrides.json 내 역명 검증
const measuredExpressStops = measuredData.express_stops || {};
const overrideExpressAdd = overrideData.express_stops_add || {};
const overrideExpressRemove = overrideData.express_stops_remove || {};
const measuredEdgesMap = measuredData.edges || {};
const overrideEdgesMap = overrideData.edges || {};

for (const [line, names] of Object.entries(measuredExpressStops)) {
  if (!Array.isArray(names)) continue;
  for (const name of names) {
    checkStationExists('measured_edges.express_stops', line, name);
  }
}
for (const [line, names] of Object.entries(overrideExpressAdd)) {
  if (!Array.isArray(names)) continue;
  for (const name of names) {
    checkStationExists('edge_overrides.express_stops_add', line, name);
  }
}
for (const [line, names] of Object.entries(overrideExpressRemove)) {
  if (!Array.isArray(names)) continue;
  for (const name of names) {
    checkStationExists('edge_overrides.express_stops_remove', line, name);
  }
}
for (const key of Object.keys(overrideEdgesMap)) {
  const [line, pair] = key.split('|');
  const [fromName, toName] = (pair || '').split('->');
  if (!line || !fromName || !toName) {
    validationErrors.push(`[잘못된 키 형식] edge_overrides.edges: "${key}" (기대: "노선|출발역->도착역")`);
    continue;
  }
  checkStationExists('edge_overrides.edges', line, fromName);
  checkStationExists('edge_overrides.edges', line, toName);
}

// 노선별 급행 정차역 집합 해석 (1계층 + 2계층 add/remove)
function buildExpressStopSet(line) {
  const baseList = measuredExpressStops[line];
  if (!Array.isArray(baseList)) {
    // 급행 미운행 노선은 전역 정차로 간주
    return null;
  }
  const stopSet = new Set(baseList);
  for (const addName of overrideExpressAdd[line] || []) {
    stopSet.add(addName);
  }
  for (const removeName of overrideExpressRemove[line] || []) {
    stopSet.delete(removeName);
  }
  return stopSet;
}

const sourceCounts = {
  override: 0,
  realtime_observed: 0,
  timetable_mean: 0,
  legacy_calibrated: 0,
  default_fallback: 0,
};

function resolveEdgeDuration(line, fromName, toName, isTargetExpressStop) {
  const key = edgeKey(line, fromName, toName);

  // 2계층 우선: 수동 오버라이드
  const ov = overrideEdgesMap[key];
  if (ov && typeof ov.normal_sec === 'number' && ov.normal_sec > 0) {
    const sec = Math.round(ov.normal_sec);
    const expressSec =
      typeof ov.express_sec === 'number' && ov.express_sec > 0
        ? Math.round(ov.express_sec)
        : isTargetExpressStop
          ? Math.max(60, sec - 15)
          : Math.max(45, sec - 30);
    sourceCounts.override++;
    return { sec, express_sec: Math.min(sec, expressSec), source: 'override' };
  }

  // 1계층: 자동 수집/추출 데이터
  const m = measuredEdgesMap[key];
  if (m && typeof m.normal_sec === 'number' && m.normal_sec > 0) {
    const sec = Math.round(m.normal_sec);
    const expressSec =
      typeof m.express_sec === 'number' && m.express_sec > 0
        ? Math.round(m.express_sec)
        : isTargetExpressStop
          ? Math.max(60, sec - 15)
          : Math.max(45, sec - 30);
    const src = m.source || 'legacy_calibrated';
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    return { sec, express_sec: Math.min(sec, expressSec), source: src };
  }

  // 최하위 Fallback: 미측정 구간 기본값 (120초)
  sourceCounts.default_fallback++;
  return {
    sec: 120,
    express_sec: isTargetExpressStop ? 105 : 90,
    source: 'default_fallback',
  };
}

const unifiedData = [];
let totalEdgeCount = 0;

for (const line in lines) {
  const rawStations = lines[line];
  const expressSet = buildExpressStopSet(line);

  const segments = buildLineSegments(line, rawStations);
  const orderedCodes = [];
  const seenCodes = new Set();
  segments.forEach((seg) => {
    seg.codes.forEach((c) => {
      if (!seenCodes.has(c)) {
        seenCodes.add(c);
        orderedCodes.push(c);
      }
    });
  });
  rawStations.forEach((s) => {
    if (!seenCodes.has(s.fr_code)) {
      seenCodes.add(s.fr_code);
      orderedCodes.push(s.fr_code);
    }
  });

  const rawByCode = {};
  rawStations.forEach((s) => {
    rawByCode[s.fr_code] = s;
  });

  const stationMap = {};
  const adjMap = new Map();

  orderedCodes.forEach((code) => {
    const st = rawByCode[code];
    if (!st) return;
    const aliases = aliasMap[st.station_nm] || new Set();
    const aliasesWithYeok = aliasMap[st.station_nm + '역'] || new Set();
    const allAliases = [...new Set([...aliases, ...aliasesWithYeok])];

    stationMap[code] = {
      line_num: st.line_num,
      station_name: st.station_nm,
      station_alias: allAliases,
      station_cd: st.station_cd,
      fr_code: st.fr_code,
      is_express: expressSet === null ? true : expressSet.has(st.station_nm),
      hm: '0:00',
      hm2: '0:00',
      adj_hm: '0:00',
      adj_hm2: '0:00',
      edges: [],
    };
    adjMap.set(code, []);
  });

  const addDirectedEdge = (fromCode, toCode) => {
    const fromSt = stationMap[fromCode];
    const toSt = stationMap[toCode];
    if (!fromSt || !toSt) return;
    const list = adjMap.get(fromCode);
    if (list.some((e) => e.to === toCode)) return;

    const resolved = resolveEdgeDuration(line, fromSt.station_name, toSt.station_name, toSt.is_express);

    // 검증 게이트 1: 시간 범위 검증 (45 <= sec <= 600, 30 <= express_sec <= sec)
    if (resolved.sec < 45 || resolved.sec > 600) {
      validationErrors.push(
        `[시간 범위 오류] ${line} ${fromSt.station_name}->${toSt.station_name}: sec=${resolved.sec} (허용 45~600, source=${resolved.source})`
      );
    }
    if (resolved.express_sec < 30 || resolved.express_sec > resolved.sec) {
      validationErrors.push(
        `[급행 시간 범위 오류] ${line} ${fromSt.station_name}->${toSt.station_name}: express_sec=${resolved.express_sec}, sec=${resolved.sec} (source=${resolved.source})`
      );
    }

    list.push({
      to: toCode,
      sec: resolved.sec,
      express_sec: resolved.express_sec,
    });
    totalEdgeCount++;
  };

  segments.forEach((seg) => {
    const { codes, oneWay } = seg;
    for (let i = 0; i < codes.length - 1; i++) {
      const u = codes[i];
      const v = codes[i + 1];
      addDirectedEdge(u, v);
      if (!oneWay) {
        addDirectedEdge(v, u);
      }
    }
  });

  // 검증 게이트 3: 그래프 연결성 검증 (무방향 BFS로 고립 노드 탐지)
  const undirected = new Map();
  for (const code of orderedCodes) {
    undirected.set(code, new Set());
  }
  for (const [u, edgeList] of adjMap.entries()) {
    for (const e of edgeList) {
      undirected.get(u)?.add(e.to);
      undirected.get(e.to)?.add(u);
    }
  }
  if (orderedCodes.length > 0) {
    const visited = new Set([orderedCodes[0]]);
    const queue = [orderedCodes[0]];
    while (queue.length > 0) {
      const curr = queue.shift();
      for (const next of undirected.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    if (visited.size !== orderedCodes.length) {
      const unreachable = orderedCodes
        .filter((c) => !visited.has(c))
        .map((c) => `${stationMap[c]?.station_name}(${c})`);
      validationErrors.push(
        `[그래프 단절] ${line}: 고립/도달 불가 역 ${unreachable.length}개 -> ${unreachable.join(', ')}`
      );
    }
  }

  // 최종 edges 배열 직렬화
  for (const [code, edgeList] of adjMap.entries()) {
    const stObj = stationMap[code];
    stObj.edges = edgeList.map((e) => ({
      to: e.to,
      sec: e.sec,
      express_sec: e.express_sec,
    }));
  }

  // 하위 호환성을 위해 orderedCodes 기준 인접 역의 hm / hm2 / adj_hm / adj_hm2 채우기
  for (let i = 0; i < orderedCodes.length; i++) {
    const currCode = orderedCodes[i];
    const stObj = stationMap[currCode];
    const edgeList = adjMap.get(currCode) || [];

    if (i < orderedCodes.length - 1) {
      const nextCode = orderedCodes[i + 1];
      const nextEdge = edgeList.find((e) => e.to === nextCode) || edgeList[0];
      if (nextEdge) {
        stObj.hm = secondsToHm(Math.max(30, nextEdge.sec - 30));
        stObj.adj_hm = secondsToHm(nextEdge.sec);
      }
    }

    if (i > 0) {
      const prevCode = orderedCodes[i - 1];
      const prevEdges = adjMap.get(prevCode) || [];
      const fromPrevEdge = prevEdges.find((e) => e.to === currCode) || edgeList[0];
      if (fromPrevEdge) {
        stObj.hm2 = secondsToHm(Math.max(30, fromPrevEdge.sec - 30));
        stObj.adj_hm2 = secondsToHm(fromPrevEdge.sec);
      }
    }

    unifiedData.push(stObj);
  }
}

// 검증 게이트 실패 시 빌드 중단
if (validationErrors.length > 0) {
  console.error(`\n[VALIDATION FAILED] ${validationErrors.length} error(s) detected:`);
  validationErrors.forEach((err) => console.error(`  - ${err}`));
  process.exit(1);
}

// 검증 게이트 4: 출처 통계 및 이전 산출물 대비 Diff 요약 리포트
console.log('=== [1/2] Edge Source Statistics ===');
console.log(`Total stations: ${unifiedData.length}, Total directed edges: ${totalEdgeCount}`);
for (const [src, cnt] of Object.entries(sourceCounts)) {
  if (cnt > 0 || ['override', 'realtime_observed', 'timetable_mean', 'legacy_calibrated', 'default_fallback'].includes(src)) {
    const pct = totalEdgeCount > 0 ? ((cnt / totalEdgeCount) * 100).toFixed(1) : '0.0';
    console.log(`  - ${src}: ${cnt} (${pct}%)`);
  }
}

if (Array.isArray(prevSubwayData)) {
  const prevByKey = new Map();
  const prevNameByLineCode = new Map();
  for (const s of prevSubwayData) {
    prevByKey.set(`${s.line_num}|${s.fr_code}`, s);
    prevNameByLineCode.set(`${s.line_num}|${s.fr_code}`, s.station_name);
  }
  const currByKey = new Map();
  const currNameByLineCode = new Map();
  for (const s of unifiedData) {
    currByKey.set(`${s.line_num}|${s.fr_code}`, s);
    currNameByLineCode.set(`${s.line_num}|${s.fr_code}`, s.station_name);
  }

  const addedStations = [...currByKey.keys()].filter((k) => !prevByKey.has(k));
  const removedStations = [...prevByKey.keys()].filter((k) => !currByKey.has(k));
  const expressChanges = [];
  const bigEdgeChanges = [];

  for (const [k, currSt] of currByKey.entries()) {
    const prevSt = prevByKey.get(k);
    if (!prevSt) continue;
    if (Boolean(prevSt.is_express) !== Boolean(currSt.is_express)) {
      expressChanges.push(`${currSt.line_num} ${currSt.station_name}: ${prevSt.is_express} -> ${currSt.is_express}`);
    }
    const prevEdges = new Map((prevSt.edges || []).map((e) => [e.to, e]));
    for (const e of currSt.edges || []) {
      const pe = prevEdges.get(e.to);
      if (!pe) continue;
      const diff = e.sec - pe.sec;
      if (Math.abs(diff) >= 30) {
        const toName = currNameByLineCode.get(`${currSt.line_num}|${e.to}`) || e.to;
        bigEdgeChanges.push({
          label: `${currSt.line_num} ${currSt.station_name}->${toName}`,
          diff,
          prev: pe.sec,
          curr: e.sec,
        });
      }
    }
  }

  bigEdgeChanges.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  console.log('\n=== [2/2] Diff Summary vs Previous subway_data.json ===');
  console.log(`Stations added: ${addedStations.length}, removed: ${removedStations.length}`);
  console.log(`Express flag changes: ${expressChanges.length}`);
  if (expressChanges.length > 0) {
    expressChanges.slice(0, 10).forEach((c) => console.log(`  * ${c}`));
  }
  console.log(`Edges changed by >= 30s: ${bigEdgeChanges.length}`);
  bigEdgeChanges.slice(0, 10).forEach((c) => {
    const sign = c.diff > 0 ? '+' : '';
    console.log(`  * ${c.label}: ${c.prev}s -> ${c.curr}s (${sign}${c.diff}s)`);
  });
}

fs.writeFileSync(outputPath, JSON.stringify(unifiedData, null, 2));
console.log(`\nSuccessfully generated 3-layer subway_data.json (${unifiedData.length} stations, validation gates passed).`);
