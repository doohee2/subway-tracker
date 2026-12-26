import { NextResponse } from "next/server";
import { RealtimeArrival, SubwayAPIResponse } from "@/types/subway";
import { SubwayQuerySchema } from "@/utils/apiValidation";
import { getNextStation, getStationRealName } from "@/utils/subwayData";
import { hasTransferForLineDirection } from "@/utils/transferData";
import { SUBWAY_LINE_ID_MAP, isUpboundDirection } from "@/utils/subwayFormat";

// 현재 미지원 노선 코드 (1032: GTX-A)
const UNSUPPORTED_SUBWAY_IDS = new Set(["1032"]);

interface GroupMetaEntry {
  nextStationName: string;
  hasTransfer: boolean;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawStation = searchParams.get("station") ?? "";

  // 1. 엄격한 입력 유효성 검사 (Zod 도입)
  const validation = SubwayQuerySchema.safeParse({ station: rawStation });
  if (!validation.success) {
    return NextResponse.json(
      { code: "STATION_PARAM_REQUIRED", error: "요청을 처리할 수 없습니다." },
      { status: 400 }
    );
  }

  const resolvedStation = getStationRealName(validation.data.station);
  // 서울 공공데이터 API는 '서울역' 대신 '서울'로 질의해야 일반 노선(1·4·경의중앙·공항철도)이 반환됨
  const apiStation = resolvedStation.endsWith("역")
    ? resolvedStation.slice(0, -1)
    : resolvedStation;

  const API_KEY = process.env.SEOUL_SUBWAY_API_KEY;
  if (!API_KEY) {
    console.error("SEOUL_SUBWAY_API_KEY is missing in server environment.");
    return NextResponse.json(
      { code: "SUBWAY_API_KEY_MISSING", error: "요청을 처리할 수 없습니다." },
      { status: 500 }
    );
  }

  const cacheControl = "no-store";

  try {
    const url = `http://swopenapi.seoul.go.kr/api/subway/${API_KEY}/json/realtimeStationArrival/0/20/${encodeURIComponent(
      apiStation
    )}`;

    const response = await fetch(url, { cache: "no-store" });
    const data: Partial<SubwayAPIResponse> = await response.json();

    // 2. 에러 메시지 위생화 (Error Sanitization) - 외부 raw details 및 스택 트레이스 비노출
    if (data.errorMessage && data.errorMessage.status !== 200) {
      console.error("[Subway API Response Error]", data.errorMessage);
      return NextResponse.json(
        { code: "SUBWAY_API_RESPONSE_ERROR", error: "요청을 처리할 수 없습니다." },
        { status: 500 }
      );
    }

    const list: RealtimeArrival[] = (Array.isArray(data.realtimeArrivalList)
      ? data.realtimeArrivalList
      : []
    ).filter((item) => !UNSUPPORTED_SUBWAY_IDS.has(item.subwayId));

    if (list.length === 0) {
      return NextResponse.json(
        { resolvedStation, realtimeArrivalList: [], groupMeta: {} },
        { headers: { "Cache-Control": cacheControl } }
      );
    }

    const groupMeta: Record<string, GroupMetaEntry> = {};
    for (const item of list) {
      const lineName = SUBWAY_LINE_ID_MAP[item.subwayId] || item.subwayId;
      const normalizedUpdn = isUpboundDirection(item.updnLine) ? "0" : "1";
      const groupKey = `${lineName}_${normalizedUpdn}`;

      if (!groupMeta[groupKey]) {
        groupMeta[groupKey] = {
          nextStationName: getNextStation(
            resolvedStation,
            lineName,
            normalizedUpdn,
            item.bstatnNm,
            item.trainLineNm
          ),
          hasTransfer: hasTransferForLineDirection(
            resolvedStation,
            lineName,
            normalizedUpdn
          ),
        };
      } else if (!groupMeta[groupKey].nextStationName) {
        groupMeta[groupKey].nextStationName = getNextStation(
          resolvedStation,
          lineName,
          normalizedUpdn,
          item.bstatnNm,
          item.trainLineNm
        );
      }
    }

    return NextResponse.json(
      {
        resolvedStation,
        realtimeArrivalList: list,
        groupMeta,
      },
      { headers: { "Cache-Control": cacheControl } }
    );
  } catch (error) {
    console.error("[Subway Fetch Failed Error]", error);
    return NextResponse.json(
      { code: "SUBWAY_FETCH_FAILED", error: "요청을 처리할 수 없습니다." },
      { status: 500 }
    );
  }
}
