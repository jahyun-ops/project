import { API_BASE } from './api';
import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Scatter,
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ComposedChart
} from 'recharts';


function Analysis({ companyId }) {
  // 데이터 상태
  const [historicalData, setHistoricalData] = useState([]);
  const [predictionData, setPredictionData] = useState([]);
  const [radarData, setRadarData] = useState([]);
  const [topFeature, setTopFeature] = useState({
    name: '분석중...',
    value: 0
  });

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // 이상치 커스텀 점 디자인
  const AnomalyPoint = (props) => {
    const { cx, cy, payload } = props;

    if (payload && payload.isAnomaly) {
      return (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r={7}
            fill="#f43f5e"
            stroke="white"
            strokeWidth={2}
          />
          <circle
            cx={cx}
            cy={cy}
            r={12}
            fill="#f43f5e"
            fillOpacity={0.2}
            className="animate-ping"
          />
        </g>
      );
    }

    return null;
  };

  useEffect(() => {
    const fetchAnalysisData = async () => {
      // companyId가 없는 경우
      if (!companyId) {
        setError(
          "먼저 데이터 업로드 탭에서 기업 데이터를 업로드해 주세요."
        );
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        setError(null);

        const BASE_URL = API_BASE;

        // 백엔드 API 호출
        const [
          historyRes,
          forecastRes,
          radarRes,
          topFeatureRes
        ] = await Promise.all([
          axios.get(
            `${BASE_URL}/api/analysis/history/${companyId}`
          ),
          axios.get(
            `${BASE_URL}/api/analysis/forecast/${companyId}`
          ),
          axios.get(
            `${BASE_URL}/api/analysis/comparison/${companyId}`
          ),
          axios.get(
            `${BASE_URL}/api/analysis/top-feature/${companyId}`
          )
        ]);

        // --------------------------------------------------
        // 1. 과거 데이터 매핑
        // --------------------------------------------------
        setHistoricalData(
          historyRes.data.map((item) => ({
            date: `${String(item.target_year).slice(2)}.${String(
              item.target_month
            ).padStart(2, '0')}`,
            value: item.total_emission,
            isAnomaly: item.is_anomaly === 1
          }))
        );

        // --------------------------------------------------
        // 2. 최근 6개월 실측 + 향후 3개월 예측 데이터
        // --------------------------------------------------

        // 최근 실측 데이터
        const actual = forecastRes.data.actual || [];

        // 마지막 실측값과 예측선을 연결하기 위한 데이터
        const connectionPoint =
          forecastRes.data.connectionPoint || [];

        // 백엔드에서 반환하는 예측 데이터
        // 현재 백엔드는 H1, H2, H3 = 3개월만 반환함
        // 혹시 나중에 더 많은 horizon이 반환되더라도
        // 프론트에서는 1~3개월만 표시하도록 처리
        const predict = (forecastRes.data.predict || []).filter(
          (item) => {
            const horizon = Number(item.horizon);
            return horizon >= 1 && horizon <= 3;
          }
        );

        // 실측 → 마지막 실측 연결점 → 향후 3개월 예측
        setPredictionData([
          ...actual,
          ...connectionPoint,
          ...predict
        ]);

        // --------------------------------------------------
        // 3. 레이더 차트 데이터
        // --------------------------------------------------
        setRadarData(radarRes.data);

        // --------------------------------------------------
        // 4. 기여도 1위 변수명 매핑
        // --------------------------------------------------
        const prettifyFeature = (name) => {
          if (!name) return '알 수 없음';
          const dict = { 'y_log_lag0': '최근 온실가스 배출량', '월': '월(계절)',
            '전력': '전력 사용량', '도시가스': '도시가스 사용량',
            '휘발유': '휘발유 사용량', '경유': '경유 사용량', '열': '열 사용량' };
          if (dict[name]) return dict[name];
          if (name.startsWith('y_log_작년동월')) return '전년도 동월 배출량';
          if (name.startsWith('y_log_lag')) return '과거 온실가스 배출량';
          return name.replace(/_lag\d+$/, ' (이전 월)')
            .replace(/_h\d+$/, ' (미래 월)');
        };

        setTopFeature({
          name: prettifyFeature(topFeatureRes.data.top_feature_name),
          value: Number(topFeatureRes.data.top_feature_importance || 0)
        });

        setIsLoading(false);

      } catch (err) {
        console.error("API 호출 에러:", err);

        const detail = err.response?.data?.detail;
        setError(typeof detail === 'string' ? detail :
          '분석 데이터를 가져오지 못했습니다. 업로드 및 백엔드 상태를 확인하세요.');

        setIsLoading(false);
      }
    };

    fetchAnalysisData();
  }, [companyId]);

  // --------------------------------------------------
  // 로딩 화면
  // --------------------------------------------------
  if (isLoading) {
    return (
      <div className="p-20 text-center text-slate-500">
        데이터 로딩 중...
      </div>
    );
  }

  // --------------------------------------------------
  // 에러 화면
  // --------------------------------------------------
  if (error) {
    return (
      <div className="p-20 text-center text-rose-500 font-bold">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fade-in pb-12">

      {/* ==================================================
          섹션 1: 최근 최대 24개월 배출 추이
      ================================================== */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">

        <h2 className="text-xl font-bold text-slate-800 mb-6">
          최근 최대 24개월 배출 추이
        </h2>

        <div className="w-full h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={historicalData}>

              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#f1f5f9"
              />

              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />

              <YAxis
                axisLine={false}
                tickLine={false}
              />

              <Tooltip />

              <Line
                type="monotone"
                dataKey="value"
                stroke="#334155"
                strokeWidth={2}
                dot={false}
              />

              <Scatter
                dataKey="value"
                shape={<AnomalyPoint />}
              />

            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>


      {/* ==================================================
          섹션 2: 최근 6개월 실측 + 향후 3개월 예측
      ================================================== */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">

        <h2 className="text-xl font-bold text-slate-800 mb-6">
          최근 6개월 실측 및 향후 3개월 탄소 배출 예측
        </h2>

        <div className="w-full h-80">
          <ResponsiveContainer width="100%" height="100%">

            <LineChart data={predictionData}>

              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#f1f5f9"
              />

              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
              />

              <YAxis
                axisLine={false}
                tickLine={false}
              />

              <Tooltip />

              <Legend
                verticalAlign="top"
                align="right"
              />

              {/* 실측 배출량 */}
              <Line
                type="monotone"
                dataKey="actual"
                stroke="#1e293b"
                strokeWidth={3}
                name="실측 배출량"
              />

              {/* AI 예측 배출량 */}
              <Line
                type="monotone"
                dataKey="predict"
                stroke="#10b981"
                strokeWidth={3}
                strokeDasharray="5 5"
                name="AI 예측 배출량"
              />

            </LineChart>

          </ResponsiveContainer>
        </div>
      </div>


      {/* ==================================================
          섹션 3 + 4
      ================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        {/* ==================================================
            섹션 3: 레이더 차트
        ================================================== */}
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">

          <h2 className="text-xl font-bold text-slate-800 mb-6">
            에너지 사용량 지수 (이전 12개월=100)
          </h2>

          <div className="w-full h-72">

            {radarData.length < 1 ? <div className="h-full flex items-center justify-center text-slate-500 text-sm">비교하려면 연속 24개월 데이터가 필요합니다.</div> : <ResponsiveContainer width="100%" height="100%">

              <RadarChart
                cx="50%"
                cy="50%"
                outerRadius="80%"
                data={radarData}
              >

                <PolarGrid stroke="#e2e8f0" />

                <PolarAngleAxis dataKey="subject" />

                <Radar
                  name="최근 12개월"
                  dataKey="company"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.5}
                />

                <Radar
                  name="이전 12개월(100)"
                  dataKey="average"
                  stroke="#94a3b8"
                  fill="#94a3b8"
                  fillOpacity={0.2}
                />

                <Tooltip />

                <Legend />

              </RadarChart>

            </ResponsiveContainer>}
          </div>
        </div>


        {/* ==================================================
            섹션 4: 기여도 카드
        ================================================== */}
        <div className="bg-rose-50 p-8 rounded-3xl border border-rose-100 relative overflow-hidden">

          <div className="relative z-10">

            <span className="text-xs font-bold text-rose-600 uppercase tracking-widest">
              Major Factor
            </span>

            <h2 className="text-2xl font-bold text-slate-900 mt-2">
              모델 전체 중요 변수:{' '}
              <span className="text-rose-600">
                {topFeature.name}
              </span>
            </h2>

            <p className="text-slate-600 mt-4 text-sm">
              전체 학습 모델의 변수 중요도 중 {topFeature.value}%를 차지합니다.
              기업별 배출 원인이나 절감 효과를 뜻하지 않습니다.
            </p>

            <div className="mt-8 bg-slate-200 h-2 rounded-full">

              <div
                className="bg-rose-500 h-2 rounded-full transition-all duration-1000"
                style={{
                  width: `${Math.max(0, Math.min(100, topFeature.value))}%`
                }}
              />

            </div>
          </div>
        </div>

      </div>
    </div>
  );
}

export default Analysis;