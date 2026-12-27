"use client";

import { useState, useEffect, useRef } from "react";
import Footer from "@/components/Footer";
import SearchSection from "@/components/SearchSection";
import ArrivalCard from "@/components/ArrivalCard";
import { ArrivalGroup, RealtimeArrival } from "@/types/subway";
import {
  parseValidKSTDate,
  getLatestReceptionDate,
  formatKSTTime,
  getDirectionLabel,
  SUBWAY_LINE_ID_MAP,
  isUpboundDirection,
} from "@/utils/subwayFormat";
import { getLineColor, getLineNumberText } from "@/utils/subwayColors";
import { createClientError, extractClientErrorInfo, formatUserErrorMessage } from "@/utils/errorMessage";
import { loadArrivalSnapshot, saveArrivalSnapshot } from "@/utils/arrivalCache";
import {
  DirectionOrder,
  loadStationPreference,
  saveStationLinePreference,
  clearStationLinePreference,
  saveStationDirectionPreference,
} from "@/utils/stationPreferences";
import {
  StationRecord,
  loadPinnedStations,
  loadRecentStations,
  savePinnedStations,
  saveRecentStations,
  normalizeStationStorage,
  getMostRecentStation,
  getOrderedStationButtons,
  recordSearch,
  togglePin,
} from "@/utils/stationHistory";

declare global {
  interface Window {
    __INITIAL_SUBWAY_FETCH__?: {
      station: string;
      startedAt?: number;
      promise: Promise<Response>;
    };
  }
}

const getGroupKey = (group: ArrivalGroup) =>
  `${group.lineName}_${group.updnLine ?? ""}`;

const isUpbound = (updnLine?: string) => {
  if (!updnLine) return true;
  return updnLine === "0" || updnLine.includes("상행") || updnLine.includes("외선");
};

const getDisplayGroups = (
  groups: ArrivalGroup[],
  line: string,
  order: "up_first" | "down_first"
) => {
  return groups
    .filter((group) => line === "ALL" || group.lineName === line)
    .sort((a, b) => {
      const lineCompare = a.lineName.localeCompare(b.lineName);
      if (lineCompare !== 0) return lineCompare;

      const aIsUp = isUpbound(a.updnLine ?? a.arrivals[0]?.updnLine);
      const bIsUp = isUpbound(b.updnLine ?? b.arrivals[0]?.updnLine);

      if (aIsUp !== bIsUp) {
        return order === "up_first" ? (aIsUp ? -1 : 1) : (aIsUp ? 1 : -1);
      }

      return a.destination.localeCompare(b.destination);
    });
};

export default function Home() {
  const [recentSearches, setRecentSearches] = useState<StationRecord[]>([]);
  const [pinnedStations, setPinnedStations] = useState<StationRecord[]>([]);
  const [arrivalGroups, setArrivalGroups] = useState<ArrivalGroup[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [selectedLine, setSelectedLine] = useState<string>("ALL");
  const [directionOrder, setDirectionOrder] = useState<DirectionOrder>("up_first");
  const [currentStation, setCurrentStation] = useState<string>("");
  const [initialSearchValue, setInitialSearchValue] = useState("");
  const [status, setStatus] = useState<{
    type: "idle" | "loading" | "success" | "error";
    message: string;
    time?: string;
  }>({ type: "idle", message: "" });

  const recentRef = useRef<StationRecord[]>([]);
  const pinnedRef = useRef<StationRecord[]>([]);
  const searchRequestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    recentRef.current = recentSearches;
  }, [recentSearches]);

  useEffect(() => {
    pinnedRef.current = pinnedStations;
  }, [pinnedStations]);

  const saveRecentSearch = (station: string) => {
    const { recent, pinned } = recordSearch(station, recentRef.current, pinnedRef.current);
    setRecentSearches(recent);
    setPinnedStations(pinned);
    recentRef.current = recent;
    pinnedRef.current = pinned;
    saveRecentStations(recent);
    savePinnedStations(pinned);
  };

  const handlePinToggle = (station: string) => {
    const { recent, pinned } = togglePin(station, recentRef.current, pinnedRef.current);
    setRecentSearches(recent);
    setPinnedStations(pinned);
    recentRef.current = recent;
    pinnedRef.current = pinned;
    saveRecentStations(recent);
    savePinnedStations(pinned);
  };

  const handleSearch = async (
    station: string,
    targetLine?: string,
    options?: {
      fresh?: boolean;
      preserveExisting?: boolean;
      directionOrder?: DirectionOrder;
    }
  ) => {
    if (!station) return;

    const preserveExisting = Boolean(options?.preserveExisting);
    const isFresh = Boolean(options?.fresh);
    const trimmedStation = station.trim();
    const isDifferentStation = trimmedStation !== currentStation;

    const requestId = ++searchRequestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setCurrentStation(trimmedStation);
    setStatus({
      type: "loading",
      message: preserveExisting ? "최신 도착 정보 갱신 중..." : "조회 중입니다...",
    });
    if (isDifferentStation && !preserveExisting) {
      setArrivalGroups([]);
    }

    try {
      let resPromise: Promise<Response>;
      const initialFetch =
        typeof window !== "undefined" ? window.__INITIAL_SUBWAY_FETCH__ : undefined;
      if (typeof window !== "undefined" && initialFetch) {
        delete window.__INITIAL_SUBWAY_FETCH__;
      }

      const isInitialFetchFresh =
        initialFetch &&
        (!initialFetch.startedAt || Date.now() - initialFetch.startedAt < 10_000);

      if (!isFresh && initialFetch && isInitialFetchFresh && initialFetch.station === trimmedStation) {
        resPromise = initialFetch.promise;
      } else {
        resPromise = fetch(`/api/subway?station=${encodeURIComponent(trimmedStation)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
      }

      const res = await resPromise;
      const data = await res.json();

      if (requestId !== searchRequestIdRef.current) return;

      if (!res.ok) {
        throw createClientError(data.code ?? "SUBWAY_FETCH_FAILED", data.error || "도착 정보를 불러오지 못했습니다.");
      }

      const resolvedStation: string = data.resolvedStation || trimmedStation;
      const groupMeta: Record<string, { nextStationName?: string; hasTransfer?: boolean }> =
        data.groupMeta || {};

      if (!data.realtimeArrivalList || data.realtimeArrivalList.length === 0) {
        setCurrentStation(resolvedStation);
        setStatus({
          type: "error",
          message: "검색 결과가 없습니다. 역 이름을 다시 확인해주세요.",
        });
        return;
      }

      setCurrentStation(resolvedStation);
      saveRecentSearch(resolvedStation);

      const groupsMap = new Map<string, ArrivalGroup>();

      data.realtimeArrivalList.forEach((item: RealtimeArrival) => {
        const lineName = SUBWAY_LINE_ID_MAP[item.subwayId] || item.subwayId;
        const normalizedUpdn = isUpboundDirection(item.updnLine) ? "0" : "1";
        const groupKey = `${lineName}_${normalizedUpdn}`;

        if (!groupsMap.has(groupKey)) {
          const directionLabel = getDirectionLabel(lineName, normalizedUpdn);
          const meta = groupMeta[groupKey];

          groupsMap.set(groupKey, {
            lineName,
            lineNumber: lineName,
            destination: item.trainLineNm,
            directionLabel,
            nextStationName: meta?.nextStationName || "",
            updnLine: normalizedUpdn,
            hasTransfer: Boolean(meta?.hasTransfer),
            arrivals: [],
          });
        }

        const group = groupsMap.get(groupKey)!;

        const estTime = item.arvlMsg2;
        let isUrgent = false;

        if (estTime.includes("진입") || estTime.includes("도착") || estTime.includes("전역")) {
          isUrgent = true;
        }

        let calculatedArrivalTime = "";
        if (item.barvlDt && item.barvlDt !== "0") {
          const recptnTime = parseValidKSTDate(item.recptnDt);
          const barvlSeconds = parseInt(item.barvlDt, 10);
          if (recptnTime && !Number.isNaN(barvlSeconds)) {
            const arrivalDate = new Date(recptnTime.getTime() + barvlSeconds * 1000);
            calculatedArrivalTime = formatKSTTime(arrivalDate);
          }
        }

        const rawSttus = item.btrainSttus?.trim() || "일반";
        const isExpress = rawSttus !== "일반";

        group.arrivals.push({
          id: item.btrainNo + "_" + item.barvlDt + "_" + Math.random(),
          estimatedTimeMsg: estTime,
          currentLocationMsg: item.arvlMsg3,
          trainNumber: item.btrainNo,
          isUrgent,
          updnLine: normalizedUpdn,
          bstatnNm: item.bstatnNm,
          subwayId: item.subwayId,
          statnNm: resolvedStation,
          recptnDt: item.recptnDt,
          calculatedArrivalTime,
          btrainSttus: rawSttus,
          isExpress,
          barvlDt: item.barvlDt,
          destination: item.trainLineNm,
        });
      });

      // 각 그룹별 후처리 (도착 시간순 정렬 및 방면 요약 정리)
      groupsMap.forEach((group) => {
        // 1. 도착 시간순 오름차순 정렬
        group.arrivals.sort((a, b) => {
          const timeA = a.barvlDt && a.barvlDt !== "0" ? parseInt(a.barvlDt, 10) : 999999;
          const timeB = b.barvlDt && b.barvlDt !== "0" ? parseInt(b.barvlDt, 10) : 999999;
          return timeA - timeB;
        });

        // 2. 종착역 목록 기반 방면 텍스트 요약 (예: "소요산 · 광운대 방면")
        const destNames = Array.from(new Set(group.arrivals.map((a) => a.bstatnNm).filter(Boolean)));
        if (destNames.length > 0) {
          group.destination = `${destNames.slice(0, 3).join(" · ")} 방면`;
        }
      });

      const parsedGroups = Array.from(groupsMap.values());
      parsedGroups.sort((a, b) => a.lineName.localeCompare(b.lineName));

      const savedPref =
        loadStationPreference(resolvedStation) ?? loadStationPreference(trimmedStation);
      const requestedLine =
        targetLine !== undefined ? targetLine : (savedPref?.line ?? "ALL");
      const effectiveLine =
        requestedLine !== "ALL" &&
        !parsedGroups.some((g) => g.lineName === requestedLine)
          ? "ALL"
          : requestedLine;
      const effectiveOrder: DirectionOrder =
        options?.directionOrder ?? savedPref?.directionOrder ?? "up_first";

      setArrivalGroups(parsedGroups);
      setSelectedLine(effectiveLine);
      setDirectionOrder(effectiveOrder);

      const nextDisplay = getDisplayGroups(parsedGroups, effectiveLine, effectiveOrder);
      if (nextDisplay.length > 0) {
        setExpandedGroups(new Set([getGroupKey(nextDisplay[0])]));
      } else {
        setExpandedGroups(new Set());
      }

      let timeStr = "조회 완료";
      if (data.realtimeArrivalList.length > 0) {
        const arrivalList: RealtimeArrival[] = data.realtimeArrivalList;
        const targetArrivals =
          effectiveLine === "ALL"
            ? arrivalList
            : arrivalList.filter(
                (item) => (SUBWAY_LINE_ID_MAP[item.subwayId] || item.subwayId) === effectiveLine
              );
        const recptnSource = targetArrivals.length > 0 ? targetArrivals : arrivalList;
        const latestRecptnTime = getLatestReceptionDate(
          recptnSource.map((item) => item.recptnDt)
        );
        timeStr = `${formatKSTTime(latestRecptnTime)} 기준`;
      }

      saveArrivalSnapshot({
        station: resolvedStation,
        queryStation: trimmedStation,
        groups: parsedGroups,
        statusTime: timeStr,
        fetchedAt: Date.now(),
      });

      const stationDisplayName = resolvedStation.endsWith("역") ? resolvedStation : `${resolvedStation}역`;

      setStatus({
        type: "success",
        message: `${stationDisplayName} 정상 운행 (조회 완료)`,
        time: timeStr,
      });

    } catch (err: unknown) {
      if (
        (err instanceof DOMException && err.name === "AbortError") ||
        requestId !== searchRequestIdRef.current
      ) {
        return;
      }
      console.error(err);
      const { code, technicalMessage } = extractClientErrorInfo(err, "SUBWAY_FETCH_FAILED");
      setStatus({
        type: "error",
        message: formatUserErrorMessage("도착 정보를 불러오지 못했습니다.", code, technicalMessage),
      });
    }
  };

  useEffect(() => {
    const loadedPinned = loadPinnedStations();
    const loadedRecent = loadRecentStations();
    const { recent, pinned } = normalizeStationStorage(loadedRecent, loadedPinned);

    setRecentSearches(recent);
    setPinnedStations(pinned);
    recentRef.current = recent;
    pinnedRef.current = pinned;
    saveRecentStations(recent);
    savePinnedStations(pinned);

    const params = new URLSearchParams(window.location.search);
    const stationParam = params.get("station");
    const mostRecent = getMostRecentStation(recent, pinned);
    const targetStation = stationParam || (mostRecent && mostRecent.timestamp > 0 ? mostRecent.name : "");

    if (targetStation) {
      const snapshot = loadArrivalSnapshot(targetStation);
      if (snapshot && snapshot.groups.length > 0) {
        const snapshotPref =
          loadStationPreference(snapshot.station) ?? loadStationPreference(targetStation);
        const snapLine =
          snapshotPref?.line &&
          snapshot.groups.some((g) => g.lineName === snapshotPref.line)
            ? snapshotPref.line
            : "ALL";
        const snapOrder: DirectionOrder = snapshotPref?.directionOrder ?? "up_first";

        setCurrentStation(snapshot.station);
        setInitialSearchValue(snapshot.station);
        setArrivalGroups(snapshot.groups);
        setSelectedLine(snapLine);
        setDirectionOrder(snapOrder);
        const nextDisplay = getDisplayGroups(snapshot.groups, snapLine, snapOrder);
        if (nextDisplay.length > 0) {
          setExpandedGroups(new Set([getGroupKey(nextDisplay[0])]));
        }
        handleSearch(targetStation, undefined, { preserveExisting: true });
      } else {
        setInitialSearchValue(targetStation);
        handleSearch(targetStation);
      }
    }

    // 즐겨찾기 변경 및 외부 검색 트리거 이벤트 연동
    const handlePinnedChange = () => {
      const updatedPinned = loadPinnedStations();
      setPinnedStations(updatedPinned);
      pinnedRef.current = updatedPinned;
    };

    const handleStationSearch = (e: Event) => {
      const customEvent = e as CustomEvent<{ station: string }>;
      if (customEvent.detail?.station) {
        setInitialSearchValue(customEvent.detail.station);
        handleSearch(customEvent.detail.station, undefined, { fresh: true });
      }
    };

    window.addEventListener("pinnedStationsChanged", handlePinnedChange);
    window.addEventListener("searchStation", handleStationSearch);

    return () => {
      abortControllerRef.current?.abort();
      window.removeEventListener("pinnedStationsChanged", handlePinnedChange);
      window.removeEventListener("searchStation", handleStationSearch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const orderedStations = getOrderedStationButtons(recentSearches, pinnedStations);
  const pinnedStationNames = pinnedStations.map((s) => s.name);

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleLineSelect = (line: string) => {
    setSelectedLine(line);
    const nextDisplay = getDisplayGroups(arrivalGroups, line, directionOrder);
    if (nextDisplay.length > 0) {
      setExpandedGroups(new Set([getGroupKey(nextDisplay[0])]));
    } else {
      setExpandedGroups(new Set());
    }

    if (currentStation) {
      if (line === "ALL") {
        clearStationLinePreference(currentStation);
      } else {
        saveStationLinePreference(currentStation, line);
      }
      handleSearch(currentStation, line, {
        fresh: true,
        preserveExisting: true,
        directionOrder,
      });
    }
  };

  const handleDirectionToggle = () => {
    const nextOrder: DirectionOrder =
      directionOrder === "up_first" ? "down_first" : "up_first";
    setDirectionOrder(nextOrder);
    if (currentStation) {
      saveStationDirectionPreference(currentStation, nextOrder);
    }
    const nextDisplay = getDisplayGroups(arrivalGroups, selectedLine, nextOrder);
    if (nextDisplay.length > 0) {
      setExpandedGroups(new Set([getGroupKey(nextDisplay[0])]));
    } else {
      setExpandedGroups(new Set());
    }
  };

  const uniqueLines = Array.from(new Set(arrivalGroups.map((g) => g.lineName)));
  const displayGroups = getDisplayGroups(arrivalGroups, selectedLine, directionOrder);

  return (
      <main className="flex-1 overflow-y-auto mt-16 pb-20 lg:pb-0 lg:ml-72 bg-surface">
        <div className="max-w-container-max mx-auto w-full p-4 md:p-lg flex flex-col gap-sm min-h-[calc(100vh-4rem)]">
          <SearchSection
            onSearch={(station) => handleSearch(station, undefined, { fresh: true })}
            onRefresh={() => {
              if (currentStation) {
                handleSearch(currentStation, selectedLine, {
                  fresh: true,
                  preserveExisting: true,
                  directionOrder,
                });
              }
            }}
            recentSearches={orderedStations.map((s) => s.name)}
            pinnedStations={pinnedStationNames}
            onPinToggle={handlePinToggle}
            onRecentClick={(station) => {
              setInitialSearchValue(station);
              handleSearch(station, undefined, { fresh: true });
            }}
            initialValue={initialSearchValue}
            status={status}
          />

          {status.type === "loading" && arrivalGroups.length === 0 && (
            <section className="flex flex-col gap-md" aria-label="도착 정보 로딩 중">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md items-start">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="bg-surface-container-lowest rounded-lg border border-surface-container-high overflow-hidden animate-pulse"
                  >
                    <div className="p-sm border-b border-surface-container-high bg-surface-container-low flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-surface-container-high" />
                        <div className="h-4 w-16 rounded bg-surface-container-high" />
                        <div className="h-4 w-10 rounded bg-surface-container-high" />
                      </div>
                      <div className="h-4 w-20 rounded bg-surface-container-high" />
                    </div>
                    {idx === 0 && (
                      <div className="p-sm flex flex-col gap-2">
                        <div className="h-10 rounded bg-surface-container" />
                        <div className="h-10 rounded bg-surface-container" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {arrivalGroups.length > 0 && (
            <section className="flex flex-col gap-md">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {/* 호선별 필터 및 전체 조회 버튼 그룹 */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* 전체 조회 버튼 */}
                  <button
                    type="button"
                    onClick={() => handleLineSelect("ALL")}
                    className={`h-7 px-2.5 text-xs font-semibold rounded-full border transition-all cursor-pointer ${
                      selectedLine === "ALL"
                        ? "bg-primary text-on-primary border-primary shadow-sm"
                        : "bg-surface-container text-on-surface-variant hover:text-on-surface border-surface-container-high hover:bg-surface-container-high"
                    }`}
                    aria-pressed={selectedLine === "ALL"}
                  >
                    전체 조회
                  </button>

                  {/* 호선별 아이콘 버튼 */}
                  {uniqueLines.map((line) => {
                    const isSelected = selectedLine === line;
                    const lineColor = getLineColor(line);
                    const lineText = getLineNumberText(line);

                    return (
                      <button
                        key={line}
                        type="button"
                        onClick={() => handleLineSelect(line)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold transition-all cursor-pointer ${lineColor} ${
                          isSelected
                            ? "ring-2 ring-primary ring-offset-2 ring-offset-surface scale-110 shadow-md opacity-100"
                            : selectedLine === "ALL"
                            ? "opacity-85 hover:opacity-100 hover:scale-105"
                            : "opacity-40 hover:opacity-90 hover:scale-105"
                        }`}
                        title={`${line} 새로고침 및 필터링`}
                        aria-label={`${line} 필터링`}
                        aria-pressed={isSelected}
                      >
                        {lineText}
                      </button>
                    );
                  })}
                </div>

                {/* 상행/하행 정렬 순서 토글 버튼 */}
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={handleDirectionToggle}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-semibold rounded-md bg-surface-container hover:bg-surface-container-high border border-surface-container-high text-on-surface transition-all shadow-sm active:scale-95 cursor-pointer"
                    title="상행/하행 표시 순서 변경"
                    aria-label="상행/하행 표시 순서 변경"
                  >
                    <span className="material-symbols-outlined text-[18px]">swap_vert</span>
                    <span className="whitespace-nowrap font-medium">
                      {directionOrder === "up_first" ? "상행" : "하행"}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md items-start">
                {displayGroups.map((group) => {
                  const key = getGroupKey(group);
                  return (
                    <ArrivalCard
                      key={key}
                      group={group}
                      isExpanded={expandedGroups.has(key)}
                      onToggle={() => toggleGroup(key)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          <Footer />
        </div>
      </main>
  );
}
