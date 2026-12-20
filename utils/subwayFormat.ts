export const SUBWAY_LINE_ID_MAP: Record<string, string> = {
  "1001": "1호선",
  "1002": "2호선",
  "1003": "3호선",
  "1004": "4호선",
  "1005": "5호선",
  "1006": "6호선",
  "1007": "7호선",
  "1008": "8호선",
  "1009": "9호선",
  "1063": "경의중앙선",
  "1065": "공항철도",
  "1067": "경춘선",
  "1075": "수인분당선",
  "1077": "신분당선",
  "1092": "우이신설선",
  "1093": "서해선",
};

export function isUpboundDirection(updnLine?: string): boolean {
  if (!updnLine) return false;
  return updnLine === "0" || updnLine.includes("상행") || updnLine.includes("외선");
}

// 시간(M:SS)을 초 단위로 변환
export function hmToSeconds(hm: string): number {
  if (!hm || !hm.includes(":")) return 0;
  const [m, s] = hm.split(":");
  return parseInt(m, 10) * 60 + parseInt(s, 10);
}

// 초를 M:SS 형식으로 변환
export function secondsToHm(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// 열차의 현재역 추출 (arvlMsg3 등에서 괄호 제외 추출)
export function extractCurrentStation(msg: string): string {
  if (!msg) return "";
  // "성수 도착", "5분 후 (건대입구)", "[성수] 진입" 등의 패턴
  const match = msg.match(/\((.*?)\)/) || msg.match(/\[(.*?)\]/);
  if (match) return match[1].replace(/역$/, "");

  // "성수 진입", "성수 도착", "성수"
  const parts = msg.split(" ");
  return parts[0].replace(/역$/, "").replace(/\[|\]/g, "");
}

// KST 시간 문자열을 유효한 Date 객체로 변환 (파싱 실패 시 null 반환)
export function parseValidKSTDate(dateStr?: string): Date | null {
  if (!dateStr) return null;

  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // "2024-05-08 06:56:18.0" / "2024/05/08 06:56:18" -> ISO 8601 KST("2024-05-08T06:56:18+09:00")
  const match = trimmed.match(
    /^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/
  );
  let parsed: Date;
  if (match) {
    const [, year, month, day, hour, minute, second] = match;
    parsed = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}+09:00`);
  } else {
    const cleanStr = trimmed.split(".")[0].replace(/-/g, "/");
    parsed = new Date(`${cleanStr} +0900`);
  }

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// KST 시간 문자열을 Date 객체로 변환 (타임존 보정 포함, 실패 시 현재 시각 폴백)
export function parseKSTDate(dateStr: string): Date {
  return parseValidKSTDate(dateStr) ?? new Date();
}

// 여러 recptnDt 문자열 중 유효하면서 미래 이상치가 아닌 가장 최신 시각을 반환
export function getLatestReceptionDate(
  recptnDts: (string | undefined)[],
  nowMs: number = Date.now()
): Date {
  const MAX_FUTURE_SKEW_MS = 60 * 1000;
  let latestMs: number | null = null;

  for (const dt of recptnDts) {
    const parsed = parseValidKSTDate(dt);
    if (!parsed) continue;
    const ts = parsed.getTime();
    if (ts > nowMs + MAX_FUTURE_SKEW_MS) continue;
    if (latestMs === null || ts > latestMs) {
      latestMs = ts;
    }
  }

  return latestMs !== null ? new Date(latestMs) : new Date(nowMs);
}

// Date 객체를 HH:mm (KST 기준) 문자열로 변환
export function formatKSTTime(date: Date): string {
  // force KST (UTC+9) for display
  const kstDate = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${kstDate.getUTCHours().toString().padStart(2, "0")}:${kstDate.getUTCMinutes().toString().padStart(2, "0")}`;
}

/**
 * 상하행 또는 순환선 라벨(상행, 하행, 내선순환, 외선순환)을 반환합니다.
 */
export function getDirectionLabel(lineName: string, updnLine: string): string {
  const isUp = updnLine === "0" || updnLine.includes("상행") || updnLine.includes("외선");
  if (lineName.includes("2호선") || lineName.includes("02호선")) {
    return isUp ? "외선순환" : "내선순환";
  }
  return isUp ? "상행" : "하행";
}
