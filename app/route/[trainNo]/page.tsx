import {
  getStationsForLine,
  extractCurrentStation
} from '@/utils/subwayData';
import RouteTrackerClient from '@/components/RouteTrackerClient';

export default async function RoutePage({ params, searchParams }: { params: Promise<{ trainNo: string }>, searchParams: Promise<{ [key: string]: string }> }) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const trainNo = resolvedParams.trainNo;
  const { lineName = "", destination = "", currentLocationMsg = "", updnLine = "", bstatnNm = "", subwayId = "", statnNm = "", recptnDt = "", btrainSttus = "일반" } = resolvedSearchParams;

  const currentStationName = extractCurrentStation(currentLocationMsg);
  const stations = getStationsForLine(lineName, updnLine, currentStationName, bstatnNm);

  return (
    <div className="flex-1 overflow-y-auto dark:bg-slate-950 bg-slate-50 dark:text-slate-200 text-slate-800 transition-colors">
      <div className="lg:pl-72">
        <RouteTrackerClient 
          trainNo={trainNo}
          lineName={lineName}
          destination={destination}
          initialCurrentLocationMsg={currentLocationMsg}
          initialCurrentStationName={currentStationName}
          stations={stations}
          bstatnNm={bstatnNm}
          routeParams={{ updnLine, subwayId, statnNm }}
          initialRecptnDt={recptnDt}
          initialBtrainSttus={btrainSttus}
        />
      </div>
    </div>
  );
}
