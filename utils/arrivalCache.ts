import { ArrivalGroup } from "@/types/subway";

const STORAGE_KEY = "lastArrivalSnapshot";
const ARRIVAL_CACHE_TTL_MS = 5 * 60 * 1000; // 5분

export interface ArrivalSnapshot {
  station: string;
  queryStation?: string;
  groups: ArrivalGroup[];
  statusTime: string;
  fetchedAt: number;
}

function normalizeStationForCache(name?: string): string {
  if (!name) return "";
  const trimmed = name.trim();
  if (trimmed === "서울" || trimmed === "서울역") return "서울역";
  return trimmed.replace(/역$/, "");
}

export function loadArrivalSnapshot(station?: string): ArrivalSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as ArrivalSnapshot;
    if (
      !parsed ||
      typeof parsed.station !== "string" ||
      !Array.isArray(parsed.groups) ||
      typeof parsed.fetchedAt !== "number"
    ) {
      return null;
    }

    if (Date.now() - parsed.fetchedAt > ARRIVAL_CACHE_TTL_MS) {
      return null;
    }

    if (station) {
      const target = normalizeStationForCache(station);
      const cachedResolved = normalizeStationForCache(parsed.station);
      const cachedQuery = normalizeStationForCache(parsed.queryStation);
      if (target !== cachedResolved && target !== cachedQuery) {
        return null;
      }
    }

    return parsed;
  } catch {
    return null;
  }
}

export function saveArrivalSnapshot(snapshot: ArrivalSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // localStorage quota exceeded or unavailable
  }
}

export function clearArrivalSnapshot(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
