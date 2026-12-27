# Subway Tracker (서울 지하철 실시간 도착 정보 및 경로 추적 시스템)

본 문서는 `Subway Tracker` 프로젝트의 전체적인 프로그램 개요, 핵심 기능, 아키텍처 및 기술 스택, 주요 구현 알고리즘, 수정 발전사, 그리고 개발 및 배포 시 참고해야 할 핵심 주의사항을 종합적으로 정리한 개발 통합 문서입니다.

---

## 1. 프로그램 소개 (Program Overview)

**Subway Tracker**는 서울시 지하철 공공데이터를 기반으로 실시간 열차 도착 정보 조회, 열차 위치 기반 실시간 이동 경로 추적, 그리고 목표 역 도착 전 스마트 알림을 제공하는 모던 웹 애플리케이션이자 PWA(Progressive Web App)입니다.

### 1.1. 개발 배경 및 목적
*   **복잡한 지하철 환경에서의 직관적 정보 제공**: 서울 지하철의 복잡한 환승 노선, 순환선(2호선), 분기선(5호선 마천/하남검단산 방면 등) 환경에서도 사용자가 자신이 탈 열차의 현재 위치와 다음 역들의 도착 예정 시각을 한눈에 확인할 수 있도록 돕습니다.
*   **모바일 네이티브 앱 수준의 웹 경험(PWA)**: 별도의 앱스토어 설치 없이 웹 브라우저를 통해 홈 화면에 추가할 수 있으며, 데스크톱과 모바일(iOS Safari 및 Android Chrome) 양쪽 모두에서 최적화된 반응형 인터페이스를 제공합니다.
*   **신뢰성 높은 도착 알림**: 모바일 브라우저의 백그라운드 제약을 극복하기 위해 Serverless Delayed Scheduler(Upstash QStash)와 Web Push API를 결합하여, 사용자가 앱을 닫거나 다른 화면을 보고 있어도 목적지 도착 직전에 정확한 푸시 알림을 수신할 수 있도록 구현되었습니다.

---

## 2. 주요 기능 설명 (Key Features)

| 기능 분류 | 세부 기능 | 설명 |
| :--- | :--- | :--- |
| **실시간 도착 정보** | **역별 실시간 도착 조회** | 특정 지하철 역을 검색하여 상·하행(내선/외선) 방면별 실시간 도착 열차 목록과 잔여 시간/위치를 확인합니다. 연속 요청 시 경쟁 상태 방지(`AbortController`·요청 ID)와 호선별 최신 기준 시각(`recptnDt`) 산출을 지원합니다. |
| | **역명 별칭(Alias) 자동 보정** | '서울역'을 제외한 '역' 접미사 자동 제거 및 사용자가 줄임말이나 혼동하기 쉬운 역명을 입력해도 정규 역명으로 자동 매핑합니다. |
| | **호선별 필터, 상·하행 정렬 & 새로고침** | 조회 결과 내 호선별 아이콘 버튼('전체 조회' 포함)으로 원하는 호선만 필터링하고, `swap_vert` 버튼으로 상행/하행 표시 순서를 전환하며, 상태 배너 우측 기준 시각 버튼으로 원클릭 새로고침할 수 있습니다. 역별로 마지막 선택한 호선과 상·하행 순서를 로컬 스토리지에 기억해 직접 검색·즐겨찾기·최근 검색·초기 진입 시 자동 복원하며, `'전체 조회'` 클릭 시 저장된 호선 선택만 초기화됩니다. |
| | **아코디언 카드 뷰** | 여러 노선이 교차하는 환승역에서도 노선별 도착 정보를 아코디언 형태로 접고 펼치며 깔끔하게 탐색할 수 있습니다. |
| | **최근 검색 기록 & 핀 고정** | 브라우저 로컬 스토리지를 활용하여 최근 검색한 역을 저장하고 원클릭으로 재조회하며, `push_pin` 버튼으로 자주 찾는 역을 상단에 고정할 수 있습니다. |
| **환승 및 빠른 탑승** | **노선 타임라인 바텀시트** | 운행 노선 상세 타임라인에서 정차할 환승역 옆 `swap_horiz` 아이콘을 터치하여 현재 열차 방면 기준 목적 노선별 빠른 하차문(예: 🚪 7-1)을 슬라이드 카드로 즉시 확인합니다. |
| | **실시간 도착 카드 일체형 환승 카드** | 실시간 도착 카드 헤더의 `swap_horiz` 아이콘 클릭 시 해당 역/노선/방면 기준 갈아탈 수 있는 모든 노선, 목적 방면 및 빠른 하차문 번호를 원클릭으로 한눈에 확인합니다. |
| **실시간 경로 추적** | **열차 위치 기반 경로 추적** | 특정 열차를 선택하면 해당 열차의 실시간 운행 위치와 종착역까지의 모든 정차역 목록 및 예상 소요시간을 타임라인으로 시각화합니다. |
| | **도착 예정 시간 자동 계산** | API 정보수신일시(`recptnDt`), 열차 진입/도착/출발 오프셋, 그래프 간선(`edge.sec` / `express_sec`) 또는 역간 보정 시간(`adj_hm`)·기본 시간+정차 시간(30초)을 합산해 도착 시각을 계산합니다. |
| | **복잡 노선 지능형 필터링** | 2호선 무한 순환 및 지선(성수/신정), 5호선 강동 분기(마천/하남검단산) 및 급행 정차/통과역 경로를 목적지에 맞춰 동적으로 필터링합니다. |
| | **마지막 조회 경로 복원** | 최근 추적한 열차 경로를 로컬 스토리지(`lastRoute`)에 저장하여 내비게이션 '경로' 탭에서 즉시 재진입할 수 있으며, 30분 경과 시 자동 만료됩니다. |
| **스마트 도착 알림** | **예상 도착 2분 전 알람** | 경로 추적 화면에서 내릴 역을 선택하면 도착 예정 시각 **2분 전**에 알림을 예약합니다 (잔여 시간 2분 이하 시 예약 제한 및 중복 방지). |
| | **사용자 지정 시간 알람** | 실시간 정보가 없거나(`--:--`) 직접 타이머 형태로 맞추고 싶을 때 `+1, -1, +5, -5, +10, -10`분 단위로 원하는 시점에 알람을 맞춥니다. |
| | **하이브리드 알림 발송** | 일반 브라우저 포그라운드에서는 로컬 Notification API를, PWA Standalone 모드나 백그라운드에서는 Upstash QStash + Web Push를 사용합니다. |
| | **알람 생명주기 관리** | 알람 목록 조회, 단건/전체 삭제(ConfirmModal), 발송 1분 후 자동 청소 및 도착 10분 경과 시 강제 폴백 청소(Auto Cleanup)를 지원합니다. |
| **즐겨찾기 관리** | **즐겨찾기 역 및 환승 통합 모달** | 헤더 우측 별(⭐) 아이콘을 통해 핀 등록된 지하철역 목록(데스크톱/모바일 터치 드래그 순서 조정, 즉시 조회, X 삭제)과 즐겨찾기 환승 정보(드래그 순서 조정, 1줄 요약, 카드 즉시 팝업, X 삭제)를 통합 관리하며, 최하단 `앱 시작 시 즐겨찾기부터` 체크박스(로컬 저장)로 앱 시작 시 즐겨찾기 자동 오픈을 설정할 수 있습니다. |
| | **환승 정보 카드 즐겨찾기 등록** | 환승 정보 카드 헤더 우측 별(⭐) 버튼으로 자주 이용하는 환승 경로를 원클릭 등록/해제합니다. |
| **UI & UX** | **다크/라이트 테마 전환** | 사용자 선호에 따른 테마 전환과 브라우저 로컬 저장, Tailwind CSS v4 기반의 안정적인 테마 스타일을 제공합니다. |
| | **앱 안내 모달 & 브랜딩** | 헤더 로고 클릭 시 상단 타이틀 바 형태의 안내 모달이 오픈되며, 개인정보처리방침 링크 및 버전 정보를 제공합니다. |
| | **원클릭 앱 최신 캐시 업데이트** | 브라우저 캐시로 인해 구버전이 유지되는 문제를 방지하기 위해, 오프라인 캐시를 소각하고 서비스를 즉시 갱신하는 업데이트 버튼을 제공합니다. |

---

## 3. 개발 프레임워크 및 기술 스택 (Tech Stack)

```
┌─────────────────────────────────────────────────────────────┐
│                    Next.js 16 (App Router)                  │
├──────────────────────────────┬──────────────────────────────┤
│      Frontend (Client)       │     Backend (Serverless)     │
├──────────────────────────────┼──────────────────────────────┤
│ • React 19 (Hooks, Context)  │ • Next.js Route Handlers     │
│ • TypeScript 5               │ • Zod 4 (Strict Validation)  │
│ • Tailwind CSS v4            │ • Upstash QStash SDK         │
│ • Native Cache API SW        │ • Web-Push (VAPID Signature) │
│   (App Shell & Static Cache) │ • Seoul Open Data Subway API │
│ • Material Symbols Subset    │                              │
└──────────────────────────────┴──────────────────────────────┘
```

*   **프레임워크**: **Next.js 16.2.4** (App Router 기반, Server & Client Components 분리 아키텍처)
*   **UI 라이브러리**: **React 19.2.4** (`react`, `react-dom`)
*   **언어**: **TypeScript 5** (`tsconfig.json`을 통한 엄격한 정적 타입 검사)
*   **스타일링**: **Tailwind CSS v4** (`@tailwindcss/postcss`), 커스텀 CSS 변수 기반 다크 모드
*   **입력 검증 라이브러리**: **Zod 4.4.3** (API Request Body, Query, Path 안전 파싱)
*   **백그라운드 스케줄링**: **@upstash/qstash 2.10.1** (서버리스 지연 푸시 예약 및 암호화 서명 검증)
*   **웹 푸시**: **web-push 3.6.7** (RFC 8292 VAPID 표준 기반 Web Push 전송)
*   **서비스 워커 및 PWA**: 순수 Cache API 기반 경량 서비스 워커 (`public/sw.js`, App Shell SWR, Navigation Preload, 정적 자산·폰트·외부 이미지 캐싱)
*   **아이콘 및 폰트**: Google Fonts CDN (`Material Symbols Outlined` 32종 `icon_names` 서브셋 + `preconnect`), `next/font/google` (`Inter`)
*   **패키지 관리 및 린터**: npm, ESLint 9 (`eslint.config.mjs`)

---

## 4. 프로젝트 구조 및 파일 역할 (Project Structure)

```text
subway-tracker/
├── .agents/
│   └── environment.json              # Antigravity 클라우드 개발환경 초기화 설정 (npm ci)
├── app/                              # Next.js App Router (페이지 및 API 엔드포인트)
│   ├── layout.tsx                    # 전역 레이아웃 (Server Component, Inter/Material Symbols 32종 서브셋 + preconnect, viewport.themeColor, Early Fetch, Header, Navigation, ThemeProvider, AlarmManager)
│   ├── page.tsx                      # 메인 페이지 (Client Component, 역 검색, 요청 경쟁 상태 방지, SWR 스냅샷 즉시 복원, 역별 호선·상하행 설정 복원, 스켈레톤 UI, 실시간 도착 목록)
│   ├── globals.css                   # Tailwind v4 지시어 및 전역 다크모드 커스텀 변수
│   ├── favicon.ico                   # Next.js App Router 파비콘 (/favicon.ico 서빙)
│   ├── alarms/page.tsx               # 알림 목록 관리 페이지 (Client Component, 알람 추가, 단건/전체 삭제, PWA 설치 유도, 모달 동적 로딩)
│   ├── route/[trainNo]/page.tsx      # 실시간 열차 경로 추적 페이지 (Server Component, 정적 노선 경로 산출 후 RouteTrackerClient 렌더링)
│   └── api/                          # 서버리스 API 라우트
│       ├── subway/route.ts           # 서울시 실시간 역 도착 정보 프록시 API (Zod 검증, GTX-A 1032 제외 및 '서울' 질의 통일, 서버 측 역명/다음역/환승유무 보강, no-store 실시간 조회, 에러 위생화)
│       ├── subway/position/route.ts  # 서울시 실시간 열차 위치 프록시 API (Zod 검증, GTX 요청 즉시 빈 배열 반환, no-store 실시간 조회, 에러 위생화)
│       ├── alarm/reserve/route.ts    # QStash 지연 발송 예약 API (Zod 검증, QStash 클라이언트 연동)
│       ├── alarm/cancel/route.ts     # QStash 예약 취소 API (404 예외 처리, 로컬 동기화)
│       └── push/route.ts             # QStash 웹훅 수신 및 Web Push 실제 발송 API (서명 검증, Zod 검증)
├── components/                       # 재사용 가능한 React UI 컴포넌트
│   ├── Header.tsx                    # 상단 헤더 (앱 로고 클릭 모달, 테마 토글, 즐겨찾기/환승 모달 및 데이터 동적 로딩, 앱 시작 시 즐겨찾기 자동 오픈)
│   ├── FavoritesModal.tsx            # 즐겨찾기 관리 모달 (핀 역·환승 즐겨찾기 데스크톱/모바일 터치 드래그 정렬, 조회/삭제, 자식 모달 ESC 방어, 시작 시 자동 오픈 체크박스)
│   ├── Navigation.tsx                # 데스크톱 사이드바 & 모바일 하단 내비게이션 바 (next/link SPA 전환, lastRouteUpdated 이벤트 동기화)
│   ├── Footer.tsx                    # 하단 카피라이트 및 버전 정보
│   ├── SearchSection.tsx             # 역 검색창, 최근 검색어·핀 토글 태그, 조회 상태 배너 및 기준 시각 원클릭 새로고침 버튼
│   ├── ArrivalCard.tsx               # 도착 정보 카드 (노선별 배지, 열차 위치, 아코디언, 환승 모달/데이터 지연 로딩)
│   ├── TransferInfoSlideCard.tsx     # 빠른 환승 위치 안내 슬라이드 바텀시트 (createPortal z-[110], 환승 즐겨찾기 토글)
│   ├── RouteTrackerClient.tsx        # 열차 경로 시각화 타임라인, 역간 소요시간 계산, 급행 통과/정차 및 환승·도착 알람 설정
│   ├── AlarmButton.tsx               # 도착 2분 전 알람 / 사용자 지정 알람 모달(next/dynamic) 분기 호출 버튼
│   ├── AlarmModal.tsx                # 실시간 도착 정보 연동 알람 설정 모달
│   ├── CustomAlarmModal.tsx          # 사용자 직접 분(+X분) 지정 알람 설정 모달
│   ├── ConfirmModal.tsx              # 범용 확인 모달 (알람 전체 삭제 등)
│   ├── AlarmManager.tsx              # 전역 백그라운드 알람 감시자 (SW 등록 updateViaCache:none, 5초 주기 트리거, 만료 알람 자동 청소)
│   └── ThemeProvider.tsx             # 다크/라이트 모드 상태 관리 Context Provider
├── utils/                            # 비즈니스 로직 및 유틸리티 모듈
│   ├── apiValidation.ts              # Zod 기반 API 입력값 검증 스키마 모음
│   ├── alarmActions.ts               # 알람 등록 공통 함수 (로컬 vs QStash 분기, 중복 검사, VAPID 구독)
│   ├── alarmStorage.ts               # 로컬 스토리지 알람 데이터 CRUD 및 정규화
│   ├── arrivalCache.ts               # 최근 조회 역 도착 스냅샷 5분 TTL SWR 로컬 캐시
│   ├── cachePurging.ts               # PWA 오프라인 캐시 소각 및 로컬 스토리지 전체 초기화
│   ├── config.ts                     # 전역 설정값 (APP_CONFIG: 버전, 안내 메시지)
│   ├── errorMessage.ts               # 에러 메시지 생성 및 포맷팅 유틸
│   ├── favoriteStorage.ts            # 환승 즐겨찾기 및 앱 시작 시 즐겨찾기 자동 오픈 설정(`openFavoritesOnStart`) 로컬 스토리지 CRUD·동기화 이벤트
│   ├── push.ts                       # web-push 라이브러리 연동 및 VAPID 설정
│   ├── qstash.ts                     # Upstash QStash 인스턴스 및 Receiver 팩토리
│   ├── stationHistory.ts             # 최근 검색 역 및 핀 고정 역 로컬 스토리지 입출력·정렬
│   ├── stationPreferences.ts         # 역별 마지막 선택 호선·상하행 정렬 순서(stationDisplayPreferences, 최대 50개 역) 로컬 스토리지 CRUD 및 '전체 조회' 시 호선 초기화 유틸
│   ├── subwayColors.ts               # 노선별 고유 헥스코드 및 UI 색상 매핑
│   ├── subwayData.ts                 # 정적 지하철 데이터 메모이제이션(cachedStations/cachedByLine), GTX 제외·'서울'→'서울역' 별칭 변환, 2/5호선 분기 및 BFS 경로 탐색
│   ├── subwayFormat.ts               # JSON 의존성 없는 순수 노선 ID 맵, KST 시각 파싱(parseValidKSTDate/getLatestReceptionDate)/포맷, 방향 라벨 유틸
│   └── transferData.ts               # 정제 환승 데이터 인덱스 및 역/노선/방향별 조회 유틸 (초기 진입 경로에서는 동적 import)
├── types/                            # TypeScript 타입 선언
│   ├── alarm.ts                      # 알람, 웹푸시 구독, 페이로드, 에러코드 타입
│   ├── subway.ts                     # 서울시 공공데이터 API 응답 및 가공 지하철 데이터 타입
│   └── transfer.ts                   # 정제 환승 레코드 및 노선/방향 선택 옵션 타입
├── json/                             # 지하철 정적 데이터셋
│   ├── subway_data.json              # 통합 정적 데이터 (역 기본정보, 인접역 그래프 간선, 별칭 통합본 — 799개 역)
│   ├── subway_standard_timetables.json # 전처리된 역별·방향별 표준 열차 시간표 데이터 (보류 기능용 사전 빌드 산출물)
│   ├── subway_transfer_data.json     # 정제된 환승 및 빠른 탑승 위치 데이터 (494개 레코드)
│   ├── subway_transfer_info_v4.json  # 최신 원본 환승 정보 데이터셋 v4 (버전 자동 감지)
│   ├── stations.json                 # 원본 역 정보 데이터
│   ├── distances.json                # 원본 역간 소요시간 데이터
│   ├── stations_nm_alias.json        # 역명 별칭 데이터
│   └── adjust.json                   # 노선별·급행 구간 총 소요시간 보정 파라미터 (44개 구간)
├── public/                           # 정적 웹 자산
│   ├── sw.js                         # 순수 Cache API 서비스 워커 (App Shell SWR, Navigation Preload, 정적 자산/폰트/외부 이미지 캐싱, Web Push 처리)
│   ├── manifest.json                 # PWA 웹 매니페스트 (id/scope 명시, 다크 테마 스플래시 #020617 통일)
│   ├── apple-icon.png                # iOS 홈 화면 바로가기 아이콘 (180×180 PNG 경량화, 23.82 KB)
│   ├── icon-192x192.png              # PWA 매니페스트 표준 아이콘 (192×192)
│   └── icon-512x512.png              # PWA 매니페스트 고해상도 아이콘 (512×512)
├── scripts/
│   ├── generate_subway_data.js       # 정적 데이터 파일들을 통합 subway_data.json으로 빌드하는 스크립트
│   ├── generate_transfer_data.js     # 최신 원본 환승 JSON(v*)을 정제해 subway_transfer_data.json으로 빌드하는 스크립트
│   └── preprocess_subway.py          # 코레일 엑셀 및 서울교통공사 CSV 시간표 전처리 파이썬 스크립트
├── docs/
│   └── TIMETABLE_FEATURE_ON_HOLD.md  # 역별 시간표 조회 기능(Dexie.js) 개발 보류 현황 및 재개 조건 문서
├── timetable/                        # 시간표 원본 데이터셋 (코레일 다이어그램 엑셀, 서울교통공사 CSV)
├── next.config.ts                    # Next.js 전역 설정 (6대 HTTP 보안 헤더, CSP, /sw.js 전용 무캐시·CSP 헤더, 허용 개발 오리진)
└── tsconfig.json                     # TypeScript 컴파일러 설정
```

---

## 5. 핵심 기능 구현 및 주요 수정사항 발전사 (Implementation & Evolution)

### 5.1. 정적 데이터 통합 및 소요시간 자동 보정 알고리즘
*   **4개 데이터셋의 단일 통합 (`generate_subway_data.js` -> `subway_data.json`)**:
    *   기존에는 `stations.json`(역 정보), `distances.json`(역간 시간/거리), `stations_nm_alias.json`(역명 별칭), `adjust.json`(보정 시간)을 개별 관리했으나, 런타임 I/O 병목을 줄이기 위해 빌드 스크립트를 통해 단일 고속 JSON(`subway_data.json`)으로 통합 매핑했습니다.
*   **누락 구간 비례 보정 (`adjust.json`)**:
    *   공공데이터의 일부 구간 소요시간이 `0:00`으로 누락되어 있거나 실제 운행 시간과 오차가 있는 구간은, 노선별 공식 총 소요시간(`tot_hm`)을 각 역의 기준 시간(`hm`) 비율에 따라 비례 분배하거나 균등 배분하여 자동 보정(`adj_hm`, `adj_hm2`)합니다.
*   **방향성 판별, 초기 오프셋 및 정차시간 가산 (`RouteTrackerClient.tsx`)**:
    *   열차의 진행 방향을 이전 역과 현재 역의 `fr_code` 증감(`localeCompare`)으로 판별하여 오름차순(정방향)일 때는 `adj_hm2`/`hm2`, 내림차순(역방향)일 때는 `adj_hm`/`hm`을 선택합니다.
    *   보정 시간(`adj_hm`/`adj_hm2`)이 있는 구간은 해당 값을 즉시 사용하고, 기본 시간(`hm`/`hm2`)만 있는 구간은 중간 정차역마다 **30초의 정차시간**을 합산합니다.
    *   현재 열차 상태에 따라 **진입(`60초`), 도착(`30초`), 출발(`0초`)의 초기 오프셋(`initialOffset`)**을 부여하고, API의 **정보수신일시(`recptnDt`, KST 기준)**를 기점으로 각 역의 도착 예정 시각을 정밀하게 도출합니다. 데이터가 완전히 누락된 구간은 임의 추정을 멈추고 `--:--`로 표기합니다.

### 5.2. 복잡한 노선(2호선 순환선 및 5호선 강동 분기) 예외 처리
*   **2호선 무한 순환선 및 지선 분리**:
    *   **순환 루프 배열 확장**: 2호선 본선은 시청역(201)과 충정로역(243)이 양방향에서 끊김 없이 순환하므로, 내부적으로 역 배열을 2배(`[...lineStations, ...lineStations]`)로 확장하여 종착역까지의 루프를 단절 없이 탐색하며, 순환선 특성상 종착역 이후 구간 자르기(slice)를 적용하지 않습니다.
    *   **지선 필터링**: 성수지선(`211` + `211-n`) 및 신정지선(`234` + `234-n`) 열차는 현재역과 목적지(`bstatnNm`)에 따라 본선과 지선을 엄격히 분리해 불필요한 역이 노출되지 않도록 최적화했습니다.
*   **5호선 강동 분기(마천 방면 / 하남검단산 방면) 대응**:
    *   **경로 필터링**: 강동역(548)에서 분기하는 5호선의 특성을 반영하여, 현재역 또는 목적지가 마천 지선(`P549~P555`)인 경우 하남검단산 본선(`549~558`)을 제거하고, 반대의 경우 마천 지선을 제거합니다.
    *   **`hm2` 분기점 강제 매핑**: 둔촌동역(P549)의 물리적 이전 역이 강동역(548)임을 인식시키고, `distances.json`에서 해당 분기 구간 소요시간(1분 50초)을 추출해 `hm2` 필드에 정확히 강제 바인딩했습니다.

### 5.3. 하이브리드 알림 시스템 (Web Push + Upstash QStash)
*   **환경별 이원화 알림 전략 (`alarmActions.ts`)**:
    *   **로컬 전략 (`strategy: "local"`)**: 일반 브라우저에서 앱이 포그라운드(`document.visibilityState === "visible"`)이고 PWA Standalone 모드가 아닐 때 사용하며, `AlarmManager`가 브라우저 `Notification` API로 직접 알림을 띄웁니다.
    *   **QStash 전략 (`strategy: "qstash"`)**: iOS/Android의 PWA Standalone 모드(`display-mode: standalone` 또는 `navigator.standalone`)이거나 백그라운드 상태일 때 사용하며, 모바일 OS의 백그라운드 타이머 정지 제약을 극복하기 위해 VAPID 기반 Web Push와 Upstash QStash를 결합합니다.
*   **도착 2분 전 예약 및 중복 방지**:
    *   실시간 도착 연동 알람은 **도착 예정 시각 2분 전(`arrivalTime - 2분`)**으로 자동 설정되며, 남은 시간이 2분 이하일 경우 예약을 차단합니다. 또한 동일 역·동일 도착 시각에 대한 중복 알람 등록을 방지합니다.
*   **Upstash QStash 스케줄링**:
    *   목표 알림 시간까지 남은 시간(`delayMs`)을 초 단위로 변환하여 `app/api/alarm/reserve`로 지연(Delay) 메시지를 예약하고 반환된 `messageId`를 로컬 알람 객체에 저장합니다.
    *   예약 시각에 QStash 서버가 `app/api/push`를 웹훅으로 호출하면, 암호화 서명을 검증한 뒤 사용자의 디바이스로 Web Push를 발송합니다.

### 5.4. 사용자 정의 알람 및 스마트 라이프사이클 관리
*   **사용자 정의 알람 모달 (`CustomAlarmModal`)**:
    *   실시간 도착 정보가 제공되지 않거나(`--:--` 버튼 클릭 시), 알림 목록 페이지에서 사용자가 직접 타이머를 맞추고 싶을 때 `+1, -1, +5, -5, +10, -10`분 단위로 조절(최소 1분 이상) 가능한 커스텀 알림 모달을 제공합니다.
*   **알람 일괄 삭제 및 QStash 404 예외 핸들링**:
    *   단건 삭제 시 QStash에서 이미 발송 완료되어 404(`ALARM_NOT_FOUND`)가 반환되면 `"존재하지 않거나 이미 삭제된 알람입니다."` 안내 후 로컬 목록에서 정상 삭제합니다.
    *   알림이 1개 이상일 때 노출되는 "전체 삭제" 버튼(`ConfirmModal`) 실행 시에는 모든 QStash 취소 요청을 `Promise.allSettled`로 병렬 처리하며 404 등의 에러를 조용히 무시(Silently Ignore)하고 로컬 스토리지와 오프라인 캐시를 일괄 초기화합니다.
*   **2단계 자동 청소 루틴 (`AlarmManager.tsx`)**:
    *   전역 `AlarmManager`가 5초 주기로 알람 목록을 스캔하여, 1차로 QStash 알람의 알림 예정 시각(`notifyAt`)이 **1분 이상 경과**하면 로컬 스토리지에서 자연스럽게 자동 삭제하고, 2차 폴백으로 도착 예정 시각(`arrivalTime`)이 **10분 이상 경과**한 모든 잔여 알람을 강제 청소합니다.

### 5.5. 4단계 보안 아키텍처 및 하드닝 체계 (Security Hardening)
Next.js App Router와 서버리스 함수 간의 경계를 보호하기 위한 전방위 보안 체계를 구축했습니다.
1.  **엔드포인트 인가 및 Zod 검증**:
    *   모든 API 라우트(`app/api/**`)에 `zod` 기반 스키마 검증(`safeParse`)을 전면 도입하여, 비정상적 페이로드 및 쿼리 파라미터 유입 시 즉시 HTTP 400 Bad Request를 반환합니다.
    *   `app/api/push` 핸들러는 Upstash 암호화 서명(`upstash-signature`)을 대조하여 검증된 호출만 허용하며, 만료된 푸시 구독(HTTP 404/410)은 재시도 루프를 막기 위해 `staleSubscription: true`(HTTP 200)로 우아하게 종료합니다.
2.  **에러 메시지 위생화 (Error Sanitization)**:
    *   공공데이터 API 실패 시 원문 JSON이나 데이터베이스 쿼리 스택 트레이스를 클라이언트에 일절 노출하지 않고, 터미널 로그(`console.error`)에만 남긴 채 브라우저 응답은 `"요청을 처리할 수 없습니다."`로 통일했습니다.
3.  **환경 변수 Zero-Leak 원칙**:
    *   서버 비밀키(`SEOUL_SUBWAY_API_KEY`, `QSTASH_TOKEN`, `VAPID_PRIVATE_KEY` 등)에는 절대 `NEXT_PUBLIC_` 접두사를 붙이지 않고 순수 백엔드 전용 변수로 격리했습니다.
4.  **PWA 오프라인 캐시 소각 (Cache Purging)**:
    *   데이터 초기화, 최신 버전 업데이트 또는 알람 전체 삭제 시 `utils/cachePurging.ts` (`purgeSensitiveOfflineCaches`)를 호출하여 브라우저의 Cache Storage를 완전히 파괴 소각하는 보안 루틴을 도입했습니다.
5.  **6대 강력 HTTP 보안 헤더 (`next.config.ts`)**:
    *   CSP(Content-Security-Policy — 외부 Workbox CDN 제거로 `https://storage.googleapis.com` 허용 제거, `worker-src 'self' blob:` 유지), HSTS, X-Frame-Options(`DENY`), X-Content-Type-Options(`nosniff`), Referrer-Policy, Permissions-Policy를 전역 라우트에 적용했습니다.
    *   `/sw.js` 경로에는 브라우저가 항상 최신 서비스 워커 스크립트를 확인하도록 `Cache-Control: no-cache, no-store, must-revalidate`와 `Content-Type: application/javascript; charset=utf-8` 및 SW 전용 CSP(`connect-src`에 Google Fonts 및 HTTPS 허용)를 별도 적용했습니다.

### 5.6. PWA 다층 캐싱 전략
*   **순수 Cache API 기반 서비스 워커(`public/sw.js`) 캐싱 전략**:
    *   **App Shell HTML (`app-shell-v3`)**: `/`, `/alarms` 네비게이션은 `url.pathname`을 키로 `Stale-While-Revalidate` 처리하여 재실행 시 즉시 렌더링하고 백그라운드 갱신하며(Navigation Preload 활용), `/route/...` 등 동적 경로는 2초 타임아웃 `NetworkFirst` + 캐시 폴백을 적용합니다. `/api/*`와 `/sw.js`는 가로채지 않고 통과시킵니다.
    *   **내부(Self-Origin) 정적 자산 (`internal-static-immutable-assets`)**: `/_next/static/`, `/_next/image`, 로컬 CSS/Script/Font/Image/Manifest에 `CacheFirst` 정책을 적용해 오프라인 및 재방문 시 즉각 로딩합니다.
    *   **Google Fonts (`google-fonts-cache`)**: `fonts.googleapis.com` CSS는 `Stale-While-Revalidate`, `fonts.gstatic.com` 폰트 바이너리는 `CacheFirst`(Opaque 허용)로 캐싱합니다.
    *   **외부(Cross-Origin) 이미지 (`external-cross-origin-images`)**: 외부 도메인 이미지(`url.origin !== self.location.origin`)는 `Stale-While-Revalidate` 전략(Opaque 상태 0 및 200 허용)을 적용합니다.

### 5.7. UI/UX 현대화 (헤더 및 앱 안내 모달 개편)
*   **헤더 안내 트리거 일원화**: 기존의 별도 'i' 안내 버튼을 제거하고, 상단 좌측의 지하철 앱 로고와 'Subway Tracker' 타이틀 영역 전체를 클릭 가능한 버튼으로 통합하여 안내 모달을 호출하도록 일원화했습니다.
*   **상단 타이틀 바 도입 및 닫기 UX 간소화**: 안내 모달 상단에 좌측 정렬된 앱 로고/타이틀과 우측 끝 'X' 닫기 버튼으로 구성된 타이틀 바를 배치하고, 하단의 불필요한 '확인' 버튼을 제거하여 모달 구조를 정돈했습니다.
*   **로컬 캐시 삭제 기반 "최신 버전 업데이트" 버튼**: 모달 안내 문구 바로 아래에 캐시 삭제 업데이트 버튼을 배치하여, 클릭 시 `purgeSensitiveOfflineCaches()`와 서비스 워커 갱신을 수행하고 즉시 새로고침되도록 구현했습니다.
*   **개인정보처리방침 링크 및 버전 바**: 모달 최하단에 `@VERSION` 정보와 동일한 규격으로 "개인정보처리방침" 링크(`https://landing-doohee2.vercel.app/privacy`)를 배치했습니다.

### 5.8. 실시간 도착 정보 호선별 필터링, 상·하행 대분류 및 다음역 안내 UX 도입
*   **호선별 상·하행(내선/외선) 대분류 통합 그룹핑**:
    *   기존에 종착역(`trainLineNm`)마다 5~6개씩 파편화되어 생성되던 카드를 **호선 + 상·하행(내선/외선) 승강장 기준(`lineName_updnLine`)으로 통합**하여, 호선당 상행 1장, 하행 1장(2호선은 내선 1장, 외선 1장)의 직관적인 구조로 개편했습니다.
    *   카드 내부의 열차 목록은 도착 예정 시간(`barvlDt`) 오름차순으로 자동 정렬되며, 각 열차별로 `[소요산행]`, `[청량리행]`, `[광운대행]` 등 **목적지 배지**를 선명하게 부여하여 승강장에 들어올 열차들을 순서대로 한눈에 비교할 수 있습니다.
*   **정적 그래프(`edges`) 기반 하이브리드 "다음역" 및 방면 안내**:
    *   카드 헤더에 `[1호선] 상행 · 다음: 종각 (소요산·광운대 방면)` 형태로 직관적인 방향 지표를 제공합니다.
    *   `utils/subwayData.ts`의 `getNextStation()` 헬퍼를 통해 799개 역 노선 그래프(`json/subway_data.json`)의 `edges` 및 BFS 탐색을 1순위로 조회하여 실제 선로상의 물리적 다음 역명을 100% 보장하며, 데이터가 불명확한 특수 구간은 API의 `trainLineNm`을 2순위 Fallback으로 연동했습니다.
*   **호선별 필터 아이콘 버튼 & '전체 조회' (실시간 재조회 연동)**:
    *   역 검색 결과(`arrivalGroups`)에 포함된 고유 호선(`uniqueLines`)을 추출하여 각 호선의 고유 색상 및 호선 번호/기호가 적용된 원형 배지 버튼으로 렌더링했습니다.
    *   '전체 조회' 또는 각 호선 버튼을 클릭 시 해당 역의 최신 실시간 도착 정보를 API로부터 즉시 다시 조회(새로고침)하면서 선택한 호선 카드만 필터링하여 노출하도록 구현했습니다.
*   **조회 상태 배너 원클릭 새로고침 및 요청 경쟁 상태(Race Condition) 방지**:
    *   정상 조회 배너(`SearchSection.tsx`) 우측의 기준 시각(`HH:mm 기준`)을 클릭 가능한 새로고침 버튼(`refresh` 아이콘)으로 구성해 현재 역·선택 호선의 실시간 데이터를 즉시 갱신(`no-store`)할 수 있습니다.
    *   `app/page.tsx`에 `searchRequestIdRef`와 `AbortController`를 적용하여 빠른 연속 검색·호선 전환 시 이전 응답이 최신 결과를 덮어쓰지 않도록 방어하고, `utils/subwayFormat.ts`의 `parseValidKSTDate()`·`getLatestReceptionDate()`로 미래 60초 초과 이상치를 제외한 선택 호선 기준 최신 `recptnDt`를 기준 시각으로 표시합니다.
*   **위아래 표시(`swap_vert`) 상·하행 간결 정렬 토글**:
    *   호선 버튼 우측에 `swap_vert` 아이콘과 함께 직관적인 `'상행'` ↔ `'하행'` 토글 버튼을 배치하여 상행/내선 우선(`up_first`)과 하행/외선 우선(`down_first`) 표시 순서를 즉시 전환할 수 있도록 구현했습니다.
*   **최상단 카드 단독 자동 오픈 및 아코디언 안정화**:
    *   호선별 검색 결과(또는 호선 변경) 및 상·하행 정렬 순서 전환 시마다 `getDisplayGroups()`의 최상단 카드(`displayGroups[0]`)만 자동으로 열리도록(`setExpandedGroups(new Set([getGroupKey(nextDisplay[0])]))`) 일원화했습니다.
    *   고유 그룹 키(`${group.lineName}_${group.updnLine}`) 기반의 `Set<string>`을 사용하여 정렬 및 필터링 시 아코디언 상태가 오작동하지 않도록 방어했습니다.

### 5.9. 지하철 시간표 원본 데이터 전처리 및 고속 표준화 파이프라인 (`scripts/preprocess_subway.py`)
> ⏸️ **현재 상태 (ON HOLD)**: 전처리 스크립트(`scripts/preprocess_subway.py`)와 표준 JSON(`json/subway_standard_timetables.json`) 생성까지만 완료되었으며, 미지원 노선 커버리지 문제로 **Dexie.js 로컬 DB 적재 및 시간표 UI 연동은 현재 보류 중**입니다. 상세 현황 및 재개 조건은 `docs/TIMETABLE_FEATURE_ON_HOLD.md`를 참고하세요.

*   **개발 배경 및 로컬 DB(`Dexie.js`) 적재 사전 최적화**:
    *   공공데이터포털 및 코레일에서 배포하는 시간표 파일은 서울교통공사 테이블형 CSV와 코레일 2차원 열차 다이어그램 엑셀(`.xlsx`) 등 기관별 규격이 상이하며 수십만 행에 걸쳐 동일한 역명, 호선, 요일, 방향 키가 반복됩니다.
    *   향후 클라이언트 IndexedDB(`Dexie.js`) 적재 속도와 네트워크 전송 효율을 극대화하기 위해, 이기종 원본을 단일 파이프라인으로 파싱하여 역/방향/요일 기준 1개 그룹 내 2차원 테이블 형태로 묶는 파이썬 전처리 엔진(`scripts/preprocess_subway.py`)을 구축했습니다.
*   **이기종 원본 데이터 호환 및 고속 파싱**:
    *   **서울교통공사 CSV**: `pandas.itertuples` 기반의 스트리밍 순회를 적용하여 42만 행 대용량 CSV를 2초대에 파싱하며, `cp949`/`utf-8` 인코딩 자동 감지 및 유연한 컬럼명 매핑(`호선`, `역사명`, `주중주말`, `방향`, `열차출발시간`, `열차도착시간`, `도착역`, `급행여부`, `열차코드`)을 지원합니다.
    *   **코레일 2차원 엑셀(`.xlsx`)**: 시발역, 종착역, 열차번호 행의 동적 인덱스를 자동 탐색하고, 역별 도착·출발 2행 구조를 순회하여 종착역 도착 시각 누락 없이 정확히 파싱합니다.
*   **5단계 데이터 정규화 및 정밀 예외 처리**:
    1.  **역명 정규화 (`KORAIL_STATION_MAP`)**: 코레일 운전용 약칭 32개(`신인천`➔`인천`, `신길온`➔`신길온천`, `과천청`➔`정부과천청사`, `평촌동`➔`평촌` 등) 및 노선 개정 역명(`당고개`➔`불암산`, `별가람`➔`별내별가람`, `총신대`➔`총신대입구(이수)`)을 표준 역명으로 자동 매핑하고, `'서울역'`을 제외한 일반 `'역'` 접미사를 제거합니다.
    2.  **요일 매핑 및 코레일 휴일 복제**: CSV(`DAY`➔`평일`, `SAT`➔`토요일`, `END`/`HOL`➔`휴일`)를 정규화하고, 토·일요일을 통합 운행하는 코레일의 '휴일' 엑셀 시트는 `토요일`과 `휴일` 양쪽 그룹으로 자동 복제 적재합니다.
    3.  **무정차 통과역 필터링**: 시발역이 아닌 역(`is_orig == False`)에서 도착 시각은 비어있고 출발/통과 시각만 존재하는 행(`not has_arr and has_dep`)을 무정차 통과역으로 판별하여 시간표에서 제외합니다 (경의중앙선 급행 `K5702`의 효창공원앞, 강매 무정차 통과 등 완벽 필터링).
    4.  **심야 막차 시각 보정**: 00시대 ➔ `hour: 24`, 01시대 ➔ `hour: 25`, 02시대 ➔ `hour: 26`으로 정규화하여 시간순 오름차순 정렬이 깨지지 않도록 보장합니다.
    5.  **이기종 파일 간 열차 중복 제거 (Deduplication)**: 4호선 등 서울교통공사 CSV와 코레일 엑셀에 동일 열차가 중복 기재된 경우(예: 사당역 상행 `4006`과 `S4006`), `(hour, minute, train_digits)` 정규화 키를 통해 중복 레코드를 원천 차단합니다.
*   **`columns` & `data` 분리 2차원 테이블 구조 도입 (용량 68.7% 절감)**:
    *   48만 건의 도착 정보마다 `"hour"`, `"minute"`, `"destStation"`, `"isExpress"`, `"trainNo"` 키를 반복하는 대신, 역 단위 객체 내 `timetables: { "columns": [...], "data": [[5, "31", "왕십리", false, "K6000"], ...] }` 구조를 채택했습니다.
    *   **용량 최적화 성과**: 기존 딕셔너리 반복 구조 대비 파일 용량이 **`72.28 MB`에서 `22.63 MB`로 약 68.7% 급감**했으며, 압축(`--compact`) 시 **`15.95 MB`**(Gzip **`1.58 MB`**)로 경량화되어 클라이언트 번들 및 PWA 캐싱 부담을 최소화했습니다.
*   **스마트 경로 탐색 및 CLI 실행 가이드**:
    *   스크립트 실행 위치(프로젝트 루트 또는 `scripts/` 폴더)를 자동 감지하여 `timetable/` 원본 폴더와 `json/subway_standard_timetables.json` 출력 경로를 지능적으로 해결합니다.
    ```bash
    # 기본 실행 (timetable 폴더 전체 파싱 후 json/subway_standard_timetables.json 생성)
    python scripts/preprocess_subway.py

    # Dexie.js 적재 및 PWA 캐싱용 단일 압축본 생성
    python scripts/preprocess_subway.py -o json/subway_standard_timetables.min.json --compact

    # 특정 노선 파일만 개별 추출
    python scripts/preprocess_subway.py timetable/2026041619d94115bb0130.xlsx -o json/gyeongui.json
    ```

### 5.10. 수도권 전철 환승 정보 및 빠른 탑승 위치(출입문) 안내 기능
*   **데이터 파이프라인 및 정규화 (`npm run generate:transfer` / `scripts/generate_transfer_data.js`)**:
    *   터미널에서 `npm run generate:transfer` (또는 `node scripts/generate_transfer_data.js`) 명령어를 실행하면 `json/subway_transfer_info_v*.json` 중 가장 높은 버전(v4 > v3 > v2 ...)을 자동으로 감지하여 유효성 검증 및 정제를 거쳐 `json/subway_transfer_data.json`으로 즉시 빌드합니다.
    *   수도권 환승 구간 원본 데이터 중 탑승 위치 미제공(`"-"`) 3건을 제외하고, GTX-A 파싱 결함(하이픈 분리 오류)을 복원하였으며, 신규 추가된 수인분당선(상행: 청량리/왕십리, 하행: 수원/고색/인천)을 포함한 유효 레코드 494건을 정제합니다.
    *   역명 끝의 `'역'` 접미사를 제거(`'서울역'` 예외 유지)하여 기존 `subway_data.json`의 799개 역명 및 별칭과 100% 일치시켰습니다.
    *   텍스트 방면(`current_direction`)을 실시간 API의 `updnLine`(`"0"`: 상행/외선, `"1"`: 하행/내선, `"ALL"`: 공통)과 성수·신정지선, 마천·하남검단산 분기, 급행 태그(`branch_hint`)로 정규화 매핑했습니다.
    *   복수 환승 노선(예: `"경의·중앙선, 경춘선, 수인·분당선"`)을 개별 배열(`target_lines`)로 분리하여 노선별 고유 컬러 배지와 약칭이 렌더링되도록 구현했습니다.
*   **시나리오 1: 열차 노선 타임라인 빠른 환승 바텀시트 (`TransferInfoSlideCard.tsx`)**:
    *   `RouteTrackerClient.tsx`의 운행 노선 타임라인에서 정차할 역(현재 역 포함, 급행 무정차 통과역 제외) 중 현재 열차의 노선·방향·종착역에 맞는 환승 데이터가 존재하는 역에 원형 `swap_horiz` 아이콘 버튼을 렌더링합니다.
    *   클릭 시 하단 슬라이드업 바텀시트가 오픈되며, 갈아탈 노선 컬러 배지, 목적 방면, 빠른 하차문 번호(예: `🚪 7-1`, `🚪 모든 문`)를 0ms 즉시 조회할 수 있습니다.
*   **시나리오 2: 실시간 도착 카드 일체형 환승 바텀시트 (`TransferInfoSlideCard.tsx`)**:
    *   `ArrivalCard.tsx` 헤더 영역에 환승 정보가 있는 역·노선일 때 `swap_horiz` 아이콘 버튼을 노출합니다.
    *   버튼 클릭 시 경로추적 페이지와 동일하게 하단 슬라이드업 바텀시트가 열리며, 추가적인 노선이나 방면 선택 단계 없이 해당 역과 방면에서 갈아탈 수 있는 **모든 환승 목적 노선, 목적 방면 및 빠른 하차문 번호(예: `🚪 7-1`, `🚪 모든 문`)**가 일체형 리스트로 즉시 노출됩니다.
*   **디자인 시스템 및 PWA 0ms 오프라인 보장**:
    *   `createPortal(..., document.body)`(`z-[110]`, `FavoritesModal` 위 레이어 보장) 기반으로 구현되어 상위 요소의 CSS 제약을 받지 않으며, 라이트 모드와 다크 모드에 완벽하게 대응합니다.
    *   초기 진입 경로(`Header.tsx`, `ArrivalCard.tsx`)에서는 `TransferInfoSlideCard`를 `next/dynamic(..., { ssr: false })`로 분리하고 `transferData.ts`를 환승 버튼 클릭 시 동적 `import()`로 지연 로드하여 초기 번들을 가볍게 유지하며, 경로 추적 화면(`RouteTrackerClient.tsx`)에서는 정차역별 환승 버튼 표시를 위해 `transferData.ts`를 직접 참조하고 `TransferInfoSlideCard`만 동적 로드합니다. 한 번 로드된 정적 청크는 `public/sw.js`의 `CacheFirst` 정책으로 오프라인에서도 즉시 동작합니다.

### 5.11. PWA 구동 속도 전면 최적화 (Startup Performance Optimization)
PWA 콜드 스타트(홈 화면 실행 → 첫 화면 표시 → 실시간 도착 정보 표시)와 탭 전환 체감 속도를 높이기 위해 아래 6개 영역의 최적화를 일괄 적용했습니다.
1.  **네이티브 서비스 워커 전환 및 App Shell 캐싱 (`public/sw.js`, `AlarmManager.tsx`)**:
    *   외부 Workbox CDN `importScripts`를 제거해 SW 콜드 부팅 및 외부 네트워크 의존성을 없애고, `/`, `/alarms` HTML App Shell `Stale-While-Revalidate` + Navigation Preload + `updateViaCache: "none"` 등록으로 재실행 시 첫 화면(FCP) 대기 시간을 제거했습니다.
2.  **Material Symbols 32종 폰트 서브셋팅 & `preconnect` (`app/layout.tsx`)**:
    *   수 MB 규모의 전체 가변 폰트 대신 실제 사용 중인 32개 아이콘만 알파벳 순으로 `icon_names=` 쿼리에 지정하고 `fonts.googleapis.com` / `fonts.gstatic.com` `preconnect` 및 SW 폰트 캐싱을 연결해 아이콘 폰트 전송량과 렌더 블로킹을 대폭 축소했습니다.
3.  **초기 JS 번들 경량화 & 서버 측 보강 (`subwayFormat.ts`, `app/api/subway/route.ts`, `next/dynamic`)**:
    *   `utils/subwayData.ts`에서 JSON 의존성이 없는 순수 함수(`SUBWAY_LINE_ID_MAP`, `parseValidKSTDate`, `parseKSTDate`, `getLatestReceptionDate`, `formatKSTTime`, `getDirectionLabel` 등)를 `utils/subwayFormat.ts`로 분리하고, `loadStationsData()`와 노선별 인덱스를 모듈 레벨에 메모이제이션했습니다.
    *   역명 정규화(`resolvedStation`), 다음역(`nextStationName`), 환승 유무(`hasTransfer`) 계산을 `/api/subway` 서버 라우트로 이관해 `/` 초기 클라이언트 번들에서 `subway_data.json`(341.2 KB)과 `subway_transfer_data.json`(147.2 KB)을 완전히 제거했습니다.
    *   `FavoritesModal`, `TransferInfoSlideCard`, `AlarmModal`, `CustomAlarmModal`, `ConfirmModal`을 `next/dynamic(..., { ssr: false })` + 조건부 마운트로 분리하고, `Header`/`ArrivalCard`에서는 `transferData.ts`를 사용자가 환승 항목을 클릭했을 때만 동적 `import()`로 로드합니다.
4.  **첫 화면 데이터 워터폴 제거 — Early Fetch & 5분 SWR 캐시 & 실시간 API 무캐시(`no-store`) (`arrivalCache.ts`, `app/page.tsx`, `app/layout.tsx`)**:
    *   `app/layout.tsx` `<head>`의 경량 인라인 스크립트에서 JS 번들 다운로드와 병렬로 `window.__INITIAL_SUBWAY_FETCH__`(`startedAt` 타임스탬프 포함, 10초 TTL, `{ cache: "no-store" }`) 요청을 선실행하고, `app/page.tsx` 마운트 시 신선한 요청만 즉시 소비합니다.
    *   최근 5분 이내 도착 스냅샷(`lastArrivalSnapshot`)을 `localStorage`에 저장해 재실행 시 기존 도착 카드를 즉시(0ms) 먼저 렌더링한 뒤 백그라운드로 갱신하며, 캐시가 없을 때는 스켈레톤 UI를 표시합니다.
    *   `/api/subway` 및 `/api/subway/position`은 Next.js Data Cache SWR로 인해 최초 실행 시 과거 시점의 Stale 응답이 내려오는 문제를 방지하기 위해 모든 요청에 `{ cache: "no-store" }` 및 `Cache-Control: no-store`를 적용합니다.
5.  **앱 내 SPA 전환 & 레이아웃 통합 (`Navigation.tsx`, `app/layout.tsx`, `app/route/[trainNo]/page.tsx`)**:
    *   `Navigation.tsx`의 내부 페이지 이동 링크(`/`, `/route/...`, `/alarms`)를 `next/link` `<Link>`로 교체하고, `<Header />`와 `<Navigation />`을 `app/layout.tsx`로 통합해 탭 전환 시 전체 리로드 및 중복 내비게이션 마크업(`app/route/[trainNo]/page.tsx` 하단 중복 `<nav>`)을 제거했습니다.
6.  **PWA 스플래시 색상 통일 & 아이콘 경량화 (`manifest.json`, `apple-icon.png`)**:
    *   `manifest.json`의 `background_color`/`theme_color`와 `layout.tsx` `viewport.themeColor`를 기본 다크 배경(`#020617`)에 맞춰 초기 구동 시 흰 화면 번쩍임을 제거하고, `public/apple-icon.png`를 `2048×2048`에서 `180×180`으로 리사이즈했습니다.
*   **측정된 번들·에셋 개선 수치 (Next.js 16 Turbopack 프로덕션 빌드 기준)**:
    *   `/` 초기 모던 브라우저 로드 크기(`noModule` 폴리필 제외): **`968.3 KB raw (204.2 KB gzip)` → `627.0 KB raw (170.9 KB gzip)`** (`-341.3 KB raw`, **-35.2%**)
    *   `/`·`/alarms` 초기 청크 내 대용량 JSON(`subway_data.json`, `subway_transfer_data.json`) 포함 여부: **0건 (완전 제거)**
    *   `public/apple-icon.png` 용량: **`3,921.2 KB` → `23.82 KB`** (`180×180`, **-99.4%**)

### 5.12. GTX 노선 제외, 서울역 조회 통일 및 역별 호선·상하행 표시 설정 기억
1.  **GTX-A(`1032`) 미지원 필터링 및 `"서울"`/`"서울역"` 조회 통일**:
    *   서울시 공공데이터 `realtimeStationArrival` API는 `"서울"` 질의 시 일반 지하철(1·4·경의중앙·공항철도), `"서울역"` 질의 시 GTX-A(`1032`)만 반환하는 비대칭 동작을 보입니다.
    *   정적 JSON(`subway_data.json`, `subway_transfer_data.json`)은 추후 재지원 가능성을 위해 수정하지 않고, 조회/정규화 계층에서 처리합니다.
    *   `app/api/subway/route.ts`에서 `UNSUPPORTED_SUBWAY_IDS = new Set(["1032"])`를 필터링하고, `"서울역"` 예외 없이 끝의 `"역"`을 떼어(`"서울"`) 질의하도록 통일했습니다. `app/api/subway/position/route.ts`도 `"GTX"` 포함 노선 요청 시 빈 배열을 즉시 반환합니다.
    *   내부 표준 키 및 역명 해석(`utils/subwayData.ts`의 `getStationRealName`, `utils/arrivalCache.ts`, `utils/transferData.ts`, `utils/stationPreferences.ts`)에서는 `"서울"`과 `"서울역"`을 모두 `"서울역"`으로 통일하며, `getStationRealName` 탐색 시 GTX 노선을 제외합니다.
2.  **역별 마지막 선택 호선·상하행 정렬 순서 기억 (`utils/stationPreferences.ts`, `app/page.tsx`)**:
    *   `localStorage`의 `stationDisplayPreferences` 키에 역별 `{ line?, directionOrder?, updatedAt }` 맵을 최대 50개 역까지 저장합니다(초과 시 오래된 항목부터 정리).
    *   초기 진입(SWR 캐시 즉시 복원 포함), 검색창 직접 입력, 최근 검색/핀 역 태그 클릭, 즐겨찾기 모달 클릭(`searchStation`), `/?station=` URL 진입 모두에서 해당 역의 마지막 호선·상하행 순서를 자동 복원합니다.
    *   막차 시간대 등으로 저장된 호선이 현재 응답에 없을 경우 저장값은 지우지 않고 화면만 `'전체 조회'`(`"ALL"`)로 폴백 표시합니다.
    *   호선 버튼 클릭 시 해당 역의 `line`을 저장하고, `'전체 조회'` 클릭 시 `clearStationLinePreference()`로 `line`만 제거합니다(`directionOrder`는 유지되며, 둘 다 없으면 해당 역 키 삭제). 상·하행 토글 시 `directionOrder`를 저장합니다.
    *   데이터 초기화 시 `utils/cachePurging.ts`의 `wipeAllSensitiveAppData()`가 `stationDisplayPreferences`도 함께 삭제합니다.

---

## 6. 구현의 기술적 특징 및 주의사항 (Developer Notes)

### 6.1. Next.js App Router 컴포넌트 경계 및 Hydration Mismatch 방어
*   `app/layout.tsx`와 `app/route/[trainNo]/page.tsx`는 **Server Component**로 작동해 정적 노선 데이터 조회(`getStationsForLine`) 및 초기 HTML 셸 구성을 담당하며, 실시간 검색 상태·알람·모달·경로 타임라인 등 브라우저 상호작용이 필요한 `app/page.tsx`, `app/alarms/page.tsx`, `RouteTrackerClient` 및 UI 컴포넌트들은 `'use client'` **Client Component**로 분리했습니다.
*   클라이언트와 서버 간의 시간 차이, `Math.random()`, 브라우저 로컬 스토리지 참조로 인한 **Hydration Mismatch 에러**를 방지하기 위해 `useEffect` 마운트 이후에 상태를 동기화하거나 KST(`UTC+9`) 고정 포맷터(`parseValidKSTDate`, `parseKSTDate`, `formatKSTTime`)를 사용하는 패턴을 준수해야 합니다.

### 6.2. 서울 공공데이터 지하철 API 및 역명 매핑 특이사항
*   **역명 접미사 및 공식 별칭(Alias) 정규화**:
    *   UI와 내부 정규화 키(`SearchSection.tsx`, `getStationRealName`, `arrivalCache.ts`, `transferData.ts`, `stationPreferences.ts`)에서는 `"서울"`/`"서울역"`을 모두 `"서울역"`으로 통일합니다.
    *   반면 서울시 `realtimeStationArrival` API는 일반 지하철 노선(1·4·경의중앙·공항철도)을 `"서울"` 질의에서만 반환하고 `"서울역"` 질의에서는 GTX-A(`1032`)만 반환하므로, `app/api/subway/route.ts`에서는 예외 없이 끝의 `'역'`을 제거해 질의한 뒤 `UNSUPPORTED_SUBWAY_IDS`(`"1032"`)를 필터링합니다.
    *   또한 `'천호'`처럼 괄호 부역명이 포함된 역은 API 질의 시 `'천호(풍납토성)'`으로 조회해야 정확히 반환되는 경우가 있어, `getStationRealName()`을 통해 `station_alias[0]`의 공식 명칭으로 자동 치환하여 요청합니다.
*   **CORS 및 키 노출 방어**: 외부 공공 API는 브라우저에서 직접 호출하지 않고 반드시 내부 API 라우트(`app/api/subway/*`)를 통하도록 프록시 처리하여 CORS 에러와 API Key 클라이언트 노출을 원천 방지합니다.

### 6.3. 환경 변수 설정 및 Vercel 프로덕션 배포 가이드
프로덕션 배포(Vercel 등) 시 아래의 환경 변수 원칙을 반드시 준수해야 합니다:

| 환경 변수명 | 위치 / 노출 여부 | 설명 | 프로덕션 주의사항 |
| :--- | :--- | :--- | :--- |
| `SEOUL_SUBWAY_API_KEY` | Server Only | 서울시 공공데이터 지하철 인증키 | Vercel 환경 변수에 설정 |
| `QSTASH_TOKEN` | Server Only | Upstash QStash API 토큰 | Upstash 콘솔에서 발급 후 설정 |
| `QSTASH_CURRENT_SIGNING_KEY` | Server Only | QStash 웹훅 서명 검증 키 | Upstash 콘솔에서 발급 후 설정 |
| `QSTASH_NEXT_SIGNING_KEY` | Server Only | QStash 웹훅 차기 서명 키 | Upstash 콘솔에서 발급 후 설정 |
| `QSTASH_PUSH_ENDPOINT_URL` | Server Only | QStash가 웹훅을 호출할 서버 URL | **반드시 실제 배포 도메인으로 변경** (예: `https://subway.yourdomain.com/api/push`) |
| `VAPID_PRIVATE_KEY` | Server Only | Web Push VAPID 비밀키 | 서버에서 푸시 암호화 서명 시 사용 |
| `VAPID_SUBJECT` | Server Only | Web Push 연락처 (mailto) | 관리자 이메일 주소 |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`| Client Expose | Web Push 브라우저 구독용 공개키 | 브라우저 PushManager 구독 시 사용 |
| `NEXT_PUBLIC_SHOW_DETAILED_ALARM_ERROR` | Client Expose | 알람 에러 디버깅 플래그 | 프로덕션에서는 false 권장 |

> ⚠️ **중요**: 로컬 개발 시 `QSTASH_PUSH_ENDPOINT_URL`이 `http://localhost:3000/api/push`로 되어 있으나, 로컬호스트 주소는 외부 QStash 서버에서 접근할 수 없습니다. 로컬 푸시 테스트 시에는 `ngrok` 등의 터널링 도구를 사용하거나 실제 배포 서버 URL로 연결해야 합니다.

### 6.4. 코드 품질 및 타입 검증 규칙
*   모든 비즈니스 로직과 컴포넌트 수정 후에는 반드시 아래 명령어를 실행하여 문법 및 타입 무결성을 입증해야 합니다:
    ```bash
    npx tsc --noEmit
    ```
*   `any` 타입의 무분별한 사용을 지양하고, `types/subway.ts`, `types/alarm.ts`, `types/transfer.ts`에 정의된 정규 인터페이스를 활용하여 타입 안정성을 유지합니다.

### 6.5. PWA 성능 유지 및 아이콘 서브셋 관리 주의사항
*   **Material Symbols 아이콘 추가 규칙 (`app/layout.tsx`)**: Google Fonts CSS2 `icon_names=` 파라미터는 **엄격한 알파벳 오름차순**만 허용합니다. 새로운 Material Symbols 아이콘을 UI에 추가할 때는 반드시 `MATERIAL_SYMBOL_ICONS` 배열에 **알파벳 순서대로** 함께 등록해야 아이콘이 깨지지 않습니다.
*   **초기 번들 JSON 유입 방지**: `app/page.tsx`, `components/Header.tsx`, `components/ArrivalCard.tsx` 등 초기 진입 경로의 Client Component에서 `utils/subwayData.ts`(341.2 KB JSON)나 `utils/transferData.ts`(147.2 KB JSON)를 정적 `import`하지 않도록 주의합니다. 순수 시간/방향 유틸은 `utils/subwayFormat.ts`를 사용하고, 정적 데이터 조회는 서버 라우트(`/api/subway`)나 클릭 시점의 동적 `import()`를 통해 처리합니다.

---

## 7. 지하철 노선도 그래프 자료구조 개선 계획 및 로드맵 (Graph Migration Roadmap)

기존 1차원 배열(`fr_code` 단순 정렬) 구조에서 발생하는 다중 분기 노선 왜곡, `distances.json` 역방향 매칭 누락, 급행(Express) 정차역 미반영 문제를 해결하기 위한 3단계 고도화 계획입니다.

### 7.1. 데이터 파일 구성 변화 (기존 5개 파일 체계 유지)
*   `json/stations.json` (유지): 역 기본 정보 원본
*   `json/distances.json` (유지): 서울교통공사(1~8호선) 역간 거리·소요시간 원본 (양방향 매칭 적용)
*   `json/stations_nm_alias.json` (유지): 역명 별칭 원본
*   `json/adjust.json` (**확장 - Step 1 & 3**): 전 노선 주요 구간(일반·급행 포함 총 44개 구간)별 총 소요시간(`tot_hm`) 정의 파일로 확장하여 코레일·민자·외곽 노선(`01호선`, `03호선`, `04호선`, `09호선`, `경의선`, `경춘선`, `공항철도`, `수인분당선`, `서해선` 등) 소요시간 보정
*   `json/subway_data.json` (**스키마 확장 - Step 2**): 기존 필드 하위 호환 유지 + 각 역 노드에 인접 역 연결 그래프 간선 배열(`edges: [{ to: string, sec: number, express_sec?: number }]`) 추가

### 7.2. 단계별 실행 과제 및 진행 상태
*   **[완료] Step 1 (소요시간 매칭 오류 수정 및 전 노선 누락 구간 보완)**:
    *   `scripts/generate_subway_data.js`에서 `distances.json` 매칭 시 정방향·역방향 모두 탐색하도록 수정 완료 (1호선 서울역~청량리 등 복구).
    *   `json/adjust.json`에 주요 노선·지선 구간별 표준 소요시간 추가(Step 3 급행 구간 포함 현재 총 44개 구간) 및 미정의 구간 기본 역간 소요시간(120초) Fallback 적용 완료.
*   **[완료] Step 2 (인접 리스트 그래프 `edges` 전환 및 다중 분기 탐색 엔진 구축)**:
    *   `scripts/generate_subway_data.js`에서 노선별 분기·순환·특수 역코드 토폴로지(1호선 연천/구로/금천구청/병점 분기, 2호선 본선 순환 및 성수/신정 분기, 5호선 강동 분기, 6호선 응암 단선 루프, 경의중앙선 효창공원앞 및 서울역/용산 분기, 경춘선 광운대/상봉 분기, 공항철도 마곡나루/청라국제도시/영종 번호 보정)를 반영하여 총 799개 역의 양방향/단방향 그래프 간선(`edges`) 생성 완료.
    *   `utils/subwayData.ts`의 `normalizeLineName`(경의중앙선↔경의선, 우이신설선↔우이신설경전철 매핑) 및 `getStationsForLine`을 그래프 BFS 최단 경로 탐색 기반으로 리팩토링하고, `components/RouteTrackerClient.tsx`에서 그래프 간선 소요시간(`edge.sec`)을 1순위로 참조하도록 개선 완료.
*   **[완료] Step 3 (실시간 API 급행 `btrainSttus`/`directAt` 연동 및 하이브리드 급행 소요시간 산출)**:
    *   **1단계 (`json/adjust.json` 급행 구간 확장 완료)**: `"is_express": true` 필드를 도입하여 급행 운행 노선(`01호선` 용산~동인천·서울역~천안, `04호선` 금정~오이도, `09호선` 김포공항~신논현~중앙보훈병원, `경의선`, `경춘선`, `공항철도`, `수인분당선`)의 급행 총 소요시간(`tot_hm`) 정의 완료.
    *   **2단계 (`scripts/generate_subway_data.js` 급행 정차역 및 `express_sec` 산출 완료)**:
        *   각 역 노드에 급행 정차 여부(`is_express: boolean`) 태깅 완료.
        *   각 간선(`edges`)에 초기 급행 소요시간(`express_sec`: 통과역은 `sec - 45`초, 정차역은 `sec - 15`초)을 산출한 뒤, `adjust.json`에 `"is_express": true` 구간 데이터가 존재하면 해당 구간의 초기 `express_sec` 비율에 따라 `tot_hm`을 정밀 비례 배분하여 최종 `express_sec` 확정 완료.
    *   **3단계 (API 파이프라인 및 UI 연동 완료)**:
        *   실시간 도착 API(`btrainSttus`: 일반/급행/ITX/특급) 및 실시간 위치 API(`directAt`: 0/1/7)의 급행 여부를 `types/subway.ts`, `app/page.tsx`, `ArrivalCard.tsx`, `app/route/[trainNo]/page.tsx`, `Navigation.tsx`, `RouteTrackerClient.tsx`에 연결하고 `[급행]` 배지 렌더링 완료.
        *   급행열차 경로 추적 시 간선의 `express_sec`를 누적하여 도착 예정 시각을 계산하고, 급행 통과역(`!is_express`이고 종착역이 아닌 역)은 타임라인에서 `통과` 배지로 표시하며 실제 정차역에만 도착 시각 및 알람 버튼 제공 완료.
