import { NextResponse } from "next/server";
import { RealtimeArrival, SubwayAPIResponse } from "@/types/subway";
import { SubwayQuerySchema } from "@/utils/apiValidation";
import { getNextStation, getStationRealName } from "@/utils/subwayData";
import { hasTransferForLineDirection } from "@/utils/transferData";
import { SUBWAY_LINE_ID_MAP, isUpboundDirection } from "@/utils/subwayFormat";

interface GroupMetaEntry {
  nextStationName: string;
  hasTransfer: boolean;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawStation = searchParams.get("station") ?? "";
  const fresh = searchParams.get("fresh") === "1";

  // 1. 엄격한 입력 유효성 검사 (Zod 도입)
  const validation = SubwayQuerySchema.safeParse({ station: rawStation });
  if (!validation.success) {
    return NextResponse.json(
      { code: "STATION_PARAM_REQUIRED", error: "요청을 처리할 수 없습니다." },
      { status: 400 }
    );
  }

  const resolvedStation = getStationRealName(validation.data.station);
  let apiStation = resolvedStation;
  // 역명에서 '역'으로 끝나는 경우 제거 (API 특성상 '역'을 빼야 검색이 잘 됨. 단, 서울역 예외 유지)
  if (apiStation.endsWith("역") && apiStation !== "서울역") {
    apiStation = apiStation.slice(0, -1);
  }

  const API_KEY = process.env.SEOUL_SUBWAY_API_KEY;
  if (!API_KEY) {
    console.error("SEOUL_SUBWAY_API_KEY is missing in server environment.");
    return NextResponse.json(
      { code: "SUBWAY_API_KEY_MISSING", error: "요청을 처리할 수 없습니다." },
      { status: 500 }
    );
  }

  const cacheControl = fresh
    ? "no-store"
    : "public, s-maxage=5, stale-while-revalidate=10";

  try {
    const url = `http://swopenapi.seoul.go.kr/api/subway/${API_KEY}/json/realtimeStationArrival/0/20/${encodeURIComponent(
      apiStation
    )}`;

    const response = await fetch(
      url,
      fresh ? { cache: "no-store" } : { next: { revalidate: 5 } }
    );
    const data: Partial<SubwayAPIResponse> = await response.json();

    // 2. 에러 메시지 위생화 (Error Sanitization) - 외부 raw details 및 스택 트레이스 비노출
    if (data.errorMessage && data.errorMessage.status !== 200) {
      console.error("[Subway API Response Error]", data.errorMessage);
      return NextResponse.json(
        { code: "SUBWAY_API_RESPONSE_ERROR", error: "요청을 처리할 수 없습니다." },
        { status: 500 }
      );
    }

    const list: RealtimeArrival[] = Array.isArray(data.realtimeArrivalList)
      ? data.realtimeArrivalList
      : [];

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
