export type DirectionOrder = "up_first" | "down_first";

export interface StationPreference {
  line?: string;
  directionOrder?: DirectionOrder;
  updatedAt: number;
}

const STORAGE_KEY = "stationDisplayPreferences";
const MAX_STORED_STATIONS = 50;

export function normalizeStationPrefKey(station: string): string {
  if (!station) return "";
  const trimmed = station.trim();
  if (!trimmed) return "";
  if (trimmed === "서울" || trimmed === "서울역") return "서울역";
  return trimmed.replace(/역$/, "").trim();
}

function isValidDirectionOrder(value: unknown): value is DirectionOrder {
  return value === "up_first" || value === "down_first";
}

function isValidLine(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value !== "ALL";
}

function readAllPreferences(): Record<string, StationPreference> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, StationPreference>;
  } catch {
    return {};
  }
}

function writeAllPreferences(map: Record<string, StationPreference>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_STORED_STATIONS) {
      entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      const trimmed: Record<string, StationPreference> = {};
      for (const [key, value] of entries.slice(0, MAX_STORED_STATIONS)) {
        trimmed[key] = value;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // localStorage quota exceeded or unavailable
  }
}

export function loadStationPreference(station: string): StationPreference | null {
  const key = normalizeStationPrefKey(station);
  if (!key) return null;

  const map = readAllPreferences();
  const entry = map[key];
  if (!entry || typeof entry !== "object") return null;

  const pref: StationPreference = {
    updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : 0,
  };

  if (isValidLine(entry.line)) {
    pref.line = entry.line.trim();
  }
  if (isValidDirectionOrder(entry.directionOrder)) {
    pref.directionOrder = entry.directionOrder;
  }

  if (!pref.line && !pref.directionOrder) return null;
  return pref;
}

export function clearStationLinePreference(station: string): void {
  const key = normalizeStationPrefKey(station);
  if (!key) return;

  const map = readAllPreferences();
  const existing = map[key];
  if (!existing || typeof existing !== "object") return;

  if (isValidDirectionOrder(existing.directionOrder)) {
    map[key] = {
      directionOrder: existing.directionOrder,
      updatedAt: Date.now(),
    };
  } else {
    delete map[key];
  }

  writeAllPreferences(map);
}

export function saveStationLinePreference(station: string, line: string): void {
  const key = normalizeStationPrefKey(station);
  if (!key) return;

  if (!line || line === "ALL") {
    clearStationLinePreference(station);
    return;
  }

  const map = readAllPreferences();
  const existing = map[key];
  const next: StationPreference = {
    line: line.trim(),
    updatedAt: Date.now(),
  };
  if (existing && isValidDirectionOrder(existing.directionOrder)) {
    next.directionOrder = existing.directionOrder;
  }

  map[key] = next;
  writeAllPreferences(map);
}

export function saveStationDirectionPreference(
  station: string,
  directionOrder: DirectionOrder
): void {
  const key = normalizeStationPrefKey(station);
  if (!key || !isValidDirectionOrder(directionOrder)) return;

  const map = readAllPreferences();
  const existing = map[key];
  const next: StationPreference = {
    directionOrder,
    updatedAt: Date.now(),
  };
  if (existing && isValidLine(existing.line)) {
    next.line = existing.line.trim();
  }

  map[key] = next;
  writeAllPreferences(map);
}

export function clearAllStationPreferences(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
