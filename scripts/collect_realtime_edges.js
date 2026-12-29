#!/usr/bin/env node
/**
 * 서울시 실시간 열차 위치 API(realtimePosition) 관측 기반 역간 소요시간 자동 수집 스크립트
 *
 * 사용법:
 *   SEOUL_SUBWAY_API_KEY=... node scripts/collect_realtime_edges.js [옵션]
 *
 * 옵션:
 *   --lines=1호선,2호선,...   수집 대상 노선 (기본: 서울시 실시간 위치 지원 전 노선, GTX 제외)
 *   --duration-min=60         수집 총 시간(분) (기본: 60)
 *   --interval-sec=20         폴링 주기(초) (기본: 20)
 *   --min-samples=3           간선/급행 정차역 반영 최소 표본 수 (기본: 3)
 *   --dry-run                 measured_edges.json을 덮어쓰지 않고 결과 요약만 출력
 *   --help                    도움말 출력
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_LINES = [
  '1호선', '2호선', '3호선', '4호선', '5호선', '6호선', '7호선', '8호선', '9호선',
  '경의중앙선', '공항철도', '경춘선', '수인분당선', '신분당선', '우이신설선', '서해선',
];

const LINE_TO_DATA_NAME = {
  '1호선': '01호선',
  '2호선': '02호선',
  '3호선': '03호선',
  '4호선': '04호선',
  '5호선': '05호선',
  '6호선': '06호선',
  '7호선': '07호선',
  '8호선': '08호선',
  '9호선': '09호선',
  경의중앙선: '경의선',
  우이신설선: '우이신설경전철',
};

function parseArgs(argv) {
  const opts = {
    lines: DEFAULT_LINES,
    durationMin: 60,
    intervalSec: 20,
    minSamples: 3,
    dryRun: false,
    help: false,
  };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg.startsWith('--lines=')) {
      opts.lines = arg
        .slice('--lines='.length)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !s.toUpperCase().includes('GTX'));
    } else if (arg.startsWith('--duration-min=')) {
      opts.durationMin = Math.max(1, parseInt(arg.slice('--duration-min='.length), 10) || 60);
    } else if (arg.startsWith('--interval-sec=')) {
      opts.intervalSec = Math.max(5, parseInt(arg.slice('--interval-sec='.length), 10) || 20);
    } else if (arg.startsWith('--min-samples=')) {
      opts.minSamples = Math.max(1, parseInt(arg.slice('--min-samples='.length), 10) || 3);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
Usage: SEOUL_SUBWAY_API_KEY=<key> npm run collect:edges -- [options]

Options:
  --lines=<list>         Comma-separated line names (default: all non-GTX Seoul realtime lines)
  --duration-min=<N>     Total collection duration in minutes (default: 60)
  --interval-sec=<N>     Polling interval in seconds (default: 20)
  --min-samples=<N>      Minimum transitions required to update an edge (default: 3)
  --dry-run              Print collected stats without modifying json/measured_edges.json
  --help, -h             Show this help message
`.trim());
}

function cleanStationName(name) {
  if (!name) return '';
  let s = String(name).trim().replace(/\(.*?\)/g, '').trim();
  if (s === '서울' || s === '서울역') return '서울역';
  if (s.endsWith('역')) s = s.slice(0, -1);
  return s;
}

function parseKstMs(dateStr) {
  if (!dateStr) return null;
  const match = String(dateStr).trim().match(/^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match;
  const dt = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+09:00`);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchLinePositions(apiKey, apiLineName) {
  const url = `http://swopenapi.seoul.go.kr/api/subway/${apiKey}/json/realtimePosition/0/100/${encodeURIComponent(apiLineName)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return [];
  const data = await res.json();
  if (data.errorMessage && data.errorMessage.status !== 200) return [];
  return Array.isArray(data.realtimePositionList) ? data.realtimePositionList : [];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const apiKey = process.env.SEOUL_SUBWAY_API_KEY;
  if (!apiKey) {
    console.error('Error: SEOUL_SUBWAY_API_KEY environment variable is required.');
    process.exit(1);
  }

  const measuredPath = path.join(__dirname, '../json/measured_edges.json');
  const subwayDataPath = path.join(__dirname, '../json/subway_data.json');
  const measured = fs.existsSync(measuredPath)
    ? JSON.parse(fs.readFileSync(measuredPath, 'utf8'))
    : { meta: {}, express_stops: {}, edges: {} };
  const subwayData = JSON.parse(fs.readFileSync(subwayDataPath, 'utf8'));

  // Build valid directed edge keys from current topology
  const validEdgeKeys = new Set();
  const nodeNameByLineCode = new Map();
  for (const st of subwayData) {
    nodeNameByLineCode.set(`${st.line_num}|${st.fr_code}`, st.station_name);
  }
  for (const st of subwayData) {
    for (const e of st.edges || []) {
      const toName = nodeNameByLineCode.get(`${st.line_num}|${e.to}`);
      if (toName) validEdgeKeys.add(`${st.line_num}|${st.station_name}->${toName}`);
    }
  }

  const lastSeenByTrain = new Map(); // `${dataLine}|${trainNo}` -> { stationName, recptnMs, trainSttus, isExpress }
  const normalSamples = new Map(); // edgeKey -> number[]
  const expressSamples = new Map(); // edgeKey -> number[]
  const expressStopObserved = new Map(); // `${dataLine}|${stationName}` -> count

  const endTimeMs = Date.now() + opts.durationMin * 60 * 1000;
  let round = 0;

  console.log(`Starting realtime collection for ${opts.lines.length} lines (${opts.durationMin}m, every ${opts.intervalSec}s)...`);

  while (Date.now() < endTimeMs) {
    round++;
    for (const apiLine of opts.lines) {
      const dataLine = LINE_TO_DATA_NAME[apiLine] || apiLine;
      try {
        const list = await fetchLinePositions(apiKey, apiLine);
        for (const item of list) {
          const trainNo = String(item.trainNo || '').trim();
          const stName = cleanStationName(item.statnNm);
          const recptnMs = parseKstMs(item.recptnDt);
          if (!trainNo || !stName || !recptnMs) continue;

          const isExpress = item.directAt === '1' || item.directAt === '7';
          const trainSttus = String(item.trainSttus || '');
          if (isExpress && trainSttus === '1') {
            const stopKey = `${dataLine}|${stName}`;
            expressStopObserved.set(stopKey, (expressStopObserved.get(stopKey) || 0) + 1);
          }

          const trainKey = `${dataLine}|${trainNo}`;
          const prev = lastSeenByTrain.get(trainKey);
          if (prev && prev.stationName !== stName) {
            const dtSec = Math.round((recptnMs - prev.recptnMs) / 1000);
            const eKey = `${dataLine}|${prev.stationName}->${stName}`;
            if (validEdgeKeys.has(eKey) && dtSec >= 45 && dtSec <= 600) {
              const bucket = isExpress ? expressSamples : normalSamples;
              if (!bucket.has(eKey)) bucket.set(eKey, []);
              bucket.get(eKey).push(dtSec);
            }
          }
          if (!prev || recptnMs >= prev.recptnMs) {
            lastSeenByTrain.set(trainKey, { stationName: stName, recptnMs, trainSttus, isExpress });
          }
        }
      } catch (err) {
        console.warn(`[round ${round}] Failed to fetch ${apiLine}:`, err.message);
      }
    }

    if (round % 5 === 0) {
      console.log(`[round ${round}] normal edges=${normalSamples.size}, express edges=${expressSamples.size}`);
    }
    if (Date.now() + opts.intervalSec * 1000 < endTimeMs) {
      await sleep(opts.intervalSec * 1000);
    } else {
      break;
    }
  }

  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let updatedNormal = 0;
  let updatedExpress = 0;

  measured.edges = measured.edges || {};
  for (const [eKey, samples] of normalSamples.entries()) {
    if (samples.length < opts.minSamples) continue;
    const medSec = Math.max(45, Math.min(600, Math.round(median(samples))));
    const existing = measured.edges[eKey] || {};
    measured.edges[eKey] = {
      ...existing,
      normal_sec: medSec,
      express_sec: existing.express_sec ?? medSec,
      samples: samples.length,
      source: 'realtime_observed',
      updated_at: today,
    };
    updatedNormal++;
  }

  for (const [eKey, samples] of expressSamples.entries()) {
    if (samples.length < opts.minSamples) continue;
    const medExpr = Math.max(30, Math.round(median(samples)));
    const existing = measured.edges[eKey] || {};
    const normSec = existing.normal_sec ?? medExpr;
    measured.edges[eKey] = {
      ...existing,
      normal_sec: normSec,
      express_sec: Math.min(normSec, medExpr),
      samples: existing.samples || samples.length,
      source: 'realtime_observed',
      updated_at: today,
    };
    updatedExpress++;
  }

  // Sort deterministically & refresh meta
  const sortedEntries = Object.entries(measured.edges).sort((a, b) => {
    const [la, ea] = a[0].split('|');
    const [lb, eb] = b[0].split('|');
    const lc = la.localeCompare(lb, 'ko', { numeric: true });
    return lc !== 0 ? lc : ea.localeCompare(eb, 'ko', { numeric: true });
  });
  const sortedEdges = {};
  const sourceStats = {};
  for (const [k, v] of sortedEntries) {
    sortedEdges[k] = v;
    const s = v.source || 'legacy_calibrated';
    sourceStats[s] = (sourceStats[s] || 0) + 1;
  }

  measured.edges = sortedEdges;
  measured.meta = {
    ...(measured.meta || {}),
    generated_at: today,
    total_edges: sortedEntries.length,
    sources: sourceStats,
  };

  console.log(`\nCollection complete: updatedNormal=${updatedNormal}, updatedExpress=${updatedExpress}`);
  if (opts.dryRun) {
    console.log('[dry-run] Skipped writing json/measured_edges.json');
    return;
  }

  fs.writeFileSync(measuredPath, JSON.stringify(measured, null, 2));
  console.log(`Updated ${measuredPath} (${sortedEntries.length} total edges).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
