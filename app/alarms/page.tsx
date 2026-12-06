"use client";

import { useState, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import Footer from "@/components/Footer";
import { SubwayAlarm } from "@/types/alarm";
import { loadAndNormalizeAlarms, saveAlarms } from "@/utils/alarmStorage";
import { createClientError, extractClientErrorInfo, formatUserErrorMessage } from "@/utils/errorMessage";
import { setupSubwayAlarm } from "@/utils/alarmActions";
import { purgeSensitiveOfflineCaches } from "@/utils/cachePurging";

const CustomAlarmModal = dynamic(() => import("@/components/CustomAlarmModal"), { ssr: false });
const ConfirmModal = dynamic(() => import("@/components/ConfirmModal"), { ssr: false });

export default function AlarmsPage() {
  const [alarms, setAlarms] = useState<SubwayAlarm[]>(() => loadAndNormalizeAlarms());
  const [showPwaPrompt, setShowPwaPrompt] = useState(false);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isDeleteAllModalOpen, setIsDeleteAllModalOpen] = useState(false);

  const loadAlarms = useCallback(() => {
    try {
      setAlarms(loadAndNormalizeAlarms());
    } catch (e) {
      console.error("Failed to load alarms", e);
    }
  }, []);

  useEffect(() => {
    // Check if device is iOS and not in PWA standalone mode
    const checkPwaStatus = () => {
      const userAgent = window.navigator.userAgent.toLowerCase();
      const isIos = /iphone|ipad|ipod/.test(userAgent);
      const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
      const isStandalone = Boolean(navigatorWithStandalone.standalone);

      if (isIos && !isStandalone) {
        setShowPwaPrompt(true);
      }
    };
    checkPwaStatus();

    // Listen for updates from AlarmManager or other tabs
    window.addEventListener("subway_alarms_updated", loadAlarms);

    // Also set an interval to refresh the UI in case of background deletions
    const interval = setInterval(loadAlarms, 5000);

    return () => {
      window.removeEventListener("subway_alarms_updated", loadAlarms);
      clearInterval(interval);
    };
  }, [loadAlarms]);

  const handleDelete = async (id: string) => {
    try {
      const target = alarms.find((a) => a.id === id);

      if (target?.qstashMessageId) {
        const res = await fetch("/api/alarm/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId: target.qstashMessageId }),
        });

        if (!res.ok) {
          const errorData = (await res.json()) as { code?: string; error?: string };
          
          // Special case: Alarm already deleted or processed in QStash
          if (res.status === 404 && errorData.code === "ALARM_NOT_FOUND") {
            alert("존재하지 않거나 이미 삭제된 알람입니다.");
            // Continue to delete from local state
          } else {
            console.warn("Failed to cancel remote alarm job", errorData);
            throw createClientError(errorData.code ?? "ALARM_CANCEL_FAILED", errorData.error || "Failed to cancel remote alarm.");
          }
        }
      }

      const newAlarms = alarms.filter((a) => a.id !== id);
      saveAlarms(newAlarms);
      setAlarms(newAlarms);
      window.dispatchEvent(new Event("subway_alarms_updated"));
    } catch (e) {
      console.error("Failed to delete alarm", e);
      const { code, technicalMessage } = extractClientErrorInfo(e, "ALARM_DELETE_FAILED");
      alert(formatUserErrorMessage("알람 삭제 중 오류가 발생했습니다.", code, technicalMessage));
    }
  };

  const formatTime = (timestamp: number) => {
    // Format to KST (UTC+9)
    const kstDate = new Date(timestamp + (9 * 60 * 60 * 1000));
    const hours = kstDate.getUTCHours().toString().padStart(2, '0');
    const minutes = kstDate.getUTCMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  };

  const handleCustomConfirm = async (minutes: number) => {
    setIsCustomModalOpen(false);
    const now = Date.now();
    const notifyAt = now + minutes * 60 * 1000;
    
    await setupSubwayAlarm({
      stationName: "사용자 지정",
      arrivalTime: notifyAt,
      notifyAt,
      title: `지하철 알림: 사용자 지정`,
      body: `설정하신 사용자 지정 알람 시간입니다!`,
      successMessage: `사용자 지정 ${minutes}분 후 알람이 설정되었습니다.`
    });
  };

  const handleDeleteAll = async () => {
    setIsDeleteAllModalOpen(false);
    
    // QStash 서버 알람들을 병렬로 조용히 취소 요청 (404 등의 에러 무시)
    const cancelPromises = alarms.map(async (alarm) => {
      if (alarm.qstashMessageId) {
        try {
          await fetch("/api/alarm/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ messageId: alarm.qstashMessageId }),
          });
        } catch (e) {
          // silently ignore
        }
      }
    });

    await Promise.allSettled(cancelPromises);

    // PWA 오프라인 캐시 및 로컬 스토리지 안전 클리어
    await purgeSensitiveOfflineCaches();
    saveAlarms([]);
    setAlarms([]);
    window.dispatchEvent(new Event("subway_alarms_updated"));
  };

  return (
    <>
      <main className="flex-1 overflow-y-auto mt-16 pb-20 lg:pb-0 lg:ml-72 bg-surface min-h-screen">
        <div className="max-w-container-max mx-auto w-full p-4 md:p-lg flex flex-col gap-md min-h-[calc(100vh-4rem)]">

          {showPwaPrompt && (
            <div className="dark:bg-indigo-500/10 bg-indigo-50 border dark:border-indigo-500/30 border-indigo-200 rounded-2xl p-4 flex flex-col gap-3 mt-4 relative overflow-hidden shadow-lg transition-colors">
              <div className="absolute top-0 right-0 p-2 z-10">
                <button
                  onClick={() => setShowPwaPrompt(false)}
                  className="text-indigo-400 hover:text-indigo-300 w-8 h-8 flex items-center justify-center rounded-full hover:bg-indigo-500/20 transition-colors"
                  aria-label="안내 닫기"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <div className="flex items-start gap-3 relative z-0">
                <div className="dark:bg-indigo-500/20 bg-indigo-100 p-2.5 rounded-xl text-indigo-400 mt-1">
                  <span className="material-symbols-outlined text-2xl">add_to_home_screen</span>
                </div>
                <div className="flex-1 pr-4">
                  <h3 className="dark:text-white text-slate-800 font-bold text-lg mb-1">앱처럼 편리하게 사용하세요</h3>
                  <p className="dark:text-slate-300 text-slate-600 text-sm leading-relaxed">
                    하단의 <span className="inline-block dark:bg-slate-800 bg-slate-200 px-1.5 py-0.5 rounded align-middle mx-1"><span className="material-symbols-outlined text-[16px] leading-none block">ios_share</span></span> 공유 버튼을 누르고<br />
                    <strong className="text-indigo-400 font-semibold">홈 화면에 추가</strong>를 선택하면 앱처럼 사용할 수 있습니다.
                  </p>
                </div>
              </div>
            </div>
          )}

          <section className="flex flex-col gap-md mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-h3 text-h3 text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-indigo-500 text-3xl">notifications_active</span>
                설정된 알람 목록
              </h2>
              <button 
                onClick={() => setIsCustomModalOpen(true)}
                className="px-3 py-1.5 text-sm font-semibold rounded-lg dark:bg-indigo-500/20 bg-indigo-50 dark:text-indigo-400 text-indigo-600 hover:bg-indigo-100 dark:hover:bg-indigo-500/30 transition-colors flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[18px]">add_alert</span>
                알람 설정
              </button>
            </div>

            {alarms.length === 0 ? (
              <div className="dark:bg-slate-900/50 bg-slate-50 border dark:border-slate-800 border-slate-200 rounded-2xl p-10 text-center flex flex-col items-center justify-center gap-4 shadow-sm mt-4 transition-colors">
                <span className="material-symbols-outlined text-5xl dark:text-slate-700 text-slate-300">notifications_off</span>
                <p className="dark:text-slate-400 text-slate-600 font-medium text-lg">설정된 알람이 없습니다.</p>
                <p className="dark:text-slate-500 text-slate-400 text-sm">경로 상세 페이지에서 도착 예정 시간 버튼을 눌러 알람을 설정해보세요.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md mt-4">
                {alarms.map((alarm) => (
                  <div
                    key={alarm.id}
                    className="dark:bg-slate-900 bg-white border dark:border-slate-700 border-slate-200 rounded-xl p-5 flex items-center justify-between shadow-lg relative overflow-hidden group transition-colors"
                  >
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-500"></div>
                    <div className="flex flex-col gap-1 ml-2">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl font-bold dark:text-white text-slate-800 tracking-tight">{formatTime(alarm.arrivalTime)}</span>
                        <span className="text-xs font-semibold px-2 py-1 dark:bg-indigo-500/20 bg-indigo-50 text-indigo-500 rounded-full">예정</span>
                      </div>
                      <div className="dark:text-slate-400 text-slate-500 font-medium flex items-center gap-1 mt-1">
                        <span className="material-symbols-outlined text-[16px]">location_on</span>
                        {alarm.stationName === "사용자 지정" ? "사용자 지정 알람" : `${alarm.stationName}역 도착 전`}
                      </div>
                    </div>

                    <button
                      onClick={() => void handleDelete(alarm.id)}
                      className="w-10 h-10 rounded-full flex items-center justify-center dark:bg-slate-800 bg-slate-100 dark:text-slate-400 text-slate-500 hover:bg-red-500/20 hover:text-red-500 transition-colors"
                      aria-label="알람 삭제"
                    >
                      <span className="material-symbols-outlined">close</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {alarms.length > 0 && (
              <div className="flex justify-end mt-2">
                <button 
                  onClick={() => setIsDeleteAllModalOpen(true)}
                  className="px-4 py-2 text-sm font-semibold rounded-lg dark:bg-red-500/10 bg-red-50 dark:text-red-400 text-red-600 hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
                  전체 삭제
                </button>
              </div>
            )}
          </section>

          <Footer />
        </div>
      </main>

      {isCustomModalOpen && (
        <CustomAlarmModal
          isOpen={isCustomModalOpen}
          onConfirm={handleCustomConfirm}
          onCancel={() => setIsCustomModalOpen(false)}
        />
      )}

      {isDeleteAllModalOpen && (
        <ConfirmModal
          isOpen={isDeleteAllModalOpen}
          title="알람 전체 삭제"
          message="모든 알람 설정을 삭제하겠습니까?"
          icon="delete_sweep"
          onConfirm={() => void handleDeleteAll()}
          onCancel={() => setIsDeleteAllModalOpen(false)}
        />
      )}
    </>
  );
}
