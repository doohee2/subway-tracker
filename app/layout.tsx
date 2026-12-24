import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import AlarmManager from "@/components/AlarmManager";
import { ThemeProvider } from "@/components/ThemeProvider";
import Header from "@/components/Header";
import Navigation from "@/components/Navigation";

const inter = Inter({ subsets: ["latin"] });

const MATERIAL_SYMBOL_ICONS = [
  "add_alert",
  "add_to_home_screen",
  "arrow_forward",
  "check_circle",
  "chevron_right",
  "close",
  "dark_mode",
  "delete_sweep",
  "directions_subway",
  "drag_indicator",
  "error",
  "expand_more",
  "explore",
  "hub",
  "info",
  "ios_share",
  "light_mode",
  "location_on",
  "map",
  "notifications",
  "notifications_active",
  "notifications_off",
  "push_pin",
  "refresh",
  "schedule",
  "search",
  "star",
  "swap_horiz",
  "swap_vert",
  "sync",
  "train",
  "warning",
].join(",");

const MATERIAL_SYMBOLS_URL = `https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&icon_names=${MATERIAL_SYMBOL_ICONS}&display=swap`;

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export const metadata: Metadata = {
  title: "지하철 도착 정보",
  description: "지하철 실시간 도착정보 조회",
  verification: {
    google: "WdxZQ1sGoma51XTaHhrfapOp64txalt2SBACCB7GOCY",
  },
  icons: {
    apple: "/apple-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "지하철 도착 정보",
    statusBarStyle: "black-translucent",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href={MATERIAL_SYMBOLS_URL} rel="stylesheet" />
        <link rel="manifest" href="/manifest.json" />
        {/* 깜빡임(FOUC) 방지를 위한 인라인 스크립트 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var savedTheme = localStorage.getItem('theme');
                  if (!savedTheme) savedTheme = 'dark';
                  if (savedTheme === 'dark') {
                    document.documentElement.classList.add('dark');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        {/* JS 번들 로드와 동시에 첫 역 도착 정보 API 요청을 병렬 시작 (Early Fetch) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  if (window.location.pathname !== '/') return;
                  var params = new URLSearchParams(window.location.search);
                  var target = params.get('station');
                  if (!target) {
                    var bestTs = 0;
                    var keys = ['pinnedStations', 'recentStations'];
                    for (var k = 0; k < keys.length; k++) {
                      var raw = localStorage.getItem(keys[k]);
                      if (!raw) continue;
                      var arr = JSON.parse(raw);
                      if (!Array.isArray(arr)) continue;
                      for (var i = 0; i < arr.length; i++) {
                        var item = arr[i];
                        if (item && typeof item === 'object' && item.name && item.timestamp > bestTs) {
                          bestTs = item.timestamp;
                          target = item.name;
                        }
                      }
                    }
                  }
                  if (target) {
                    window.__INITIAL_SUBWAY_FETCH__ = {
                      station: target,
                      startedAt: Date.now(),
                      promise: fetch('/api/subway?station=' + encodeURIComponent(target), { cache: 'no-store' })
                    };
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className={`${inter.className} bg-background text-on-background font-body-md h-screen flex flex-col`}>
        <ThemeProvider>
          <Header />
          <Navigation />
          {children}
          <div style={{ display: "none" }}>
            <AlarmManager />
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
