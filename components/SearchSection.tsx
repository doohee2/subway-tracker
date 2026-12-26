import { useState, useEffect, KeyboardEvent } from "react";

interface SearchSectionProps {
  onSearch: (station: string) => void;
  onRefresh?: () => void;
  recentSearches: string[];
  onRecentClick: (station: string) => void;
  pinnedStations: string[];
  onPinToggle: (station: string) => void;
  initialValue?: string;
  status: {
    type: "idle" | "loading" | "success" | "error";
    message: string;
    time?: string;
  };
}

export default function SearchSection({
  onSearch,
  onRefresh,
  recentSearches,
  onRecentClick,
  pinnedStations,
  onPinToggle,
  initialValue,
  status,
}: SearchSectionProps) {
  const [inputValue, setInputValue] = useState(initialValue ?? "");

  useEffect(() => {
    if (initialValue) {
      setInputValue(initialValue);
    }
  }, [initialValue]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && inputValue.trim()) {
      let searchQuery = inputValue.trim();
      if (searchQuery.endsWith("역") && searchQuery !== "서울역") {
        searchQuery = searchQuery.slice(0, -1);
      }
      onSearch(searchQuery);
      setInputValue(searchQuery);
    }
  };

  return (
    <section className="flex flex-col gap-sm">
      <div className="relative">
        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline">
          search
        </span>
        <input
          className="w-full pl-10 pr-4 py-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface focus:border-primary focus:ring-1 focus:ring-primary shadow-sm outline-none transition-colors"
          placeholder="지하철역 이름 검색... (엔터)"
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      
      {recentSearches.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center">
          {recentSearches.map((station) => {
            const isPinned = pinnedStations.includes(station);
            return (
              <div key={station} className="flex items-center gap-1 bg-transparent">
                <button
                  onClick={() => onPinToggle(station)}
                  className={`flex items-center justify-center rounded-full transition-all cursor-pointer border ${
                    isPinned
                      ? "bg-amber-100 text-amber-600 border-amber-400 hover:bg-amber-200/80 dark:bg-amber-500/25 dark:text-amber-300 dark:border-amber-400/60 dark:hover:bg-amber-500/35 shadow-xs"
                      : "bg-surface-container/50 text-on-surface-variant/40 hover:bg-surface-container hover:text-on-surface-variant/70 border-transparent"
                  }`}
                  style={{
                    height: "28px",
                    width: "36px",
                  }}
                  title={isPinned ? "즐겨찾기 해제" : "즐겨찾기 등록"}
                >
                  <span
                    className="material-symbols-outlined text-[16px] transition-transform duration-200"
                    style={{
                      fontVariationSettings: isPinned ? "'FILL' 1" : "'FILL' 0",
                      transform: isPinned ? "rotate(0deg)" : "rotate(-45deg)",
                    }}
                  >
                    push_pin
                  </span>
                </button>
                <button
                  onClick={() => onRecentClick(station)}
                  className={`px-3 py-1 rounded-full font-body-sm text-body-sm transition-colors cursor-pointer flex items-center justify-center h-[28px] border ${
                    isPinned
                      ? "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-400/40 dark:hover:bg-amber-500/25 font-semibold shadow-xs"
                      : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high border-transparent"
                  }`}
                >
                  {station}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {status.type === "success" && (
        <div className="mt-2 flex items-center justify-between gap-2 p-3 rounded-lg dark:bg-emerald-900/30 bg-emerald-50 dark:text-emerald-400 text-emerald-800 border dark:border-emerald-800/50 border-emerald-200">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined dark:text-emerald-400 text-emerald-600 shrink-0">
              check_circle
            </span>
            <span className="font-body-sm text-body-sm font-medium truncate">
              {status.message}
            </span>
          </div>
          {status.time && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium dark:bg-emerald-800/40 bg-emerald-100/80 dark:text-emerald-300 text-emerald-700 hover:bg-emerald-200/80 dark:hover:bg-emerald-800/70 border dark:border-emerald-700/50 border-emerald-300/70 transition-all active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
              title="실시간 도착 정보 새로고침"
              aria-label="실시간 도착 정보 새로고침"
            >
              <span className="material-symbols-outlined text-[15px]">refresh</span>
              <span>{status.time}</span>
            </button>
          )}
        </div>
      )}

      {status.type === "error" && (
        <div className="mt-2 flex items-center gap-2 p-3 rounded-lg dark:bg-red-900/30 bg-red-50 dark:text-red-400 text-red-800 border dark:border-red-800/50 border-red-200">
          <span className="material-symbols-outlined dark:text-red-400 text-red-600">error</span>
          <span className="font-body-sm text-body-sm font-medium">
            {status.message}
          </span>
        </div>
      )}
      
      {status.type === "loading" && (
        <div className="mt-2 flex items-center gap-2 p-3 rounded-lg dark:bg-indigo-900/30 bg-indigo-50 dark:text-indigo-400 text-indigo-800 border dark:border-indigo-800/50 border-indigo-200">
          <span className="material-symbols-outlined dark:text-indigo-400 text-indigo-600 animate-spin">
            refresh
          </span>
          <span className="font-body-sm text-body-sm font-medium">
            {status.message}
          </span>
        </div>
      )}
    </section>
  );
}
