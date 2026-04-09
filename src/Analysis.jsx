import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Scatter,
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ComposedChart
} from 'recharts';

function Analysis() {
  const [historicalData, setHistoricalData] = useState([]);
  const [predictionData, setPredictionData] = useState([]);
  const [radarData, setRadarData] = useState([]);
  const [topFeature, setTopFeature] = useState({ name: '분석중...', value: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // 이상치 커스텀 점 디자인
  const AnomalyPoint = (props) => {
    const { cx, cy, payload } = props;
    if (payload && payload.isAnomaly) {
      return (
        <g>
          <circle cx={cx} cy={cy} r={7} fill="#f43f5e" stroke="white" strokeWidth={2} />
          <circle cx={cx} cy={cy} r={12} fill="#f43f5e" fillOpacity={0.2} className="animate-ping" />
        </g>
      );
    }
    return null;
  };

  useEffect(() => {
    const fetchAnalysisData = async () => {
      try {
        setIsLoading(true);
        const companyId = 'companyA';

        // 실제 API 호출 (백엔드 서버가 켜져 있어야 합니다)
        const [historyRes, forecastRes, radarRes, topFeatureRes] = await Promise.all([
          axios.get(`/api/analysis/history/${companyId}`),
          axios.get(`/api/analysis/forecast/${companyId}`),
          axios.get(`/api/analysis/comparison/${companyId}`),
          axios.get(`/api/analysis/top-feature/${companyId}`)
        ]);

        // 데이터 매핑 로직
        setHistoricalData(historyRes.data.map(item => ({
          date: `${String(item.target_year).slice(2)}.${String(item.target_month).padStart(2, '0')}`,
          value: item.total_emission,
          isAnomaly: item.is_anomaly === 1
        })));

        setPredictionData([...forecastRes.data.actual, forecastRes.data.connectionPoint, ...forecastRes.data.predict]);
        setRadarData(radarRes.data);

        const featureNameMapping = {
          'elec_usage': '전력', 'gasline_usage': '휘발유', 'diesel_usage': '경유', 'butane_usage': '부탄', 'gas_usage': '도시가스'
        };
        setTopFeature({
          name: featureNameMapping[topFeatureRes.data.top_feature_name] || '알 수 없음',
          value: topFeatureRes.data.top_feature_importance
        });

        setIsLoading(false);
      } catch (err) {
        console.error("API 호출 에러:", err);
        // 에러 시 디자인 확인을 위해 가짜 데이터를 넣어둘 수도 있습니다.
        setError("서버와 연결되지 않았습니다. 백엔드 서버를 확인해주세요.");
        setIsLoading(false);
      }
    };
    fetchAnalysisData();
  }, []);

  if (isLoading) return <div className="p-20 text-center text-slate-500">데이터 로딩 중...</div>;
  if (error) return <div className="p-20 text-center text-rose-500 font-bold">{error}</div>;

  return (
    <div className="space-y-8 animate-fade-in pb-12">
      
      {/* 섹션 1: 2년 추이 (ComposedChart 내부 채움) */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
        <h2 className="text-xl font-bold text-slate-800 mb-6">최근 2개년 탄소 배출 추이</h2>
        <div className="w-full h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={historicalData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="date" tick={{fontSize: 10}} axisLine={false} tickLine={false} />
              <YAxis axisLine={false} tickLine={false} />
              <Tooltip />
              <Line type="monotone" dataKey="value" stroke="#334155" strokeWidth={2} dot={false} />
              {/* 이상치 지점을 찍어주는 Scatter 추가 */}
              <Scatter dataKey="value" shape={<AnomalyPoint />} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 섹션 2: 향후 예측 (LineChart 내부 채움) */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
        <h2 className="text-xl font-bold text-slate-800 mb-6">최근 3개월 분석 및 향후 예측</h2>
        <div className="w-full h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={predictionData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="date" axisLine={false} tickLine={false} />
              <YAxis axisLine={false} tickLine={false} />
              <Tooltip />
              <Legend verticalAlign="top" align="right" />
              <Line type="monotone" dataKey="actual" stroke="#1e293b" strokeWidth={3} name="실측값" />
              <Line type="monotone" dataKey="predict" stroke="#10b981" strokeWidth={3} strokeDasharray="5 5" name="AI 예측치" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* 섹션 3: 레이더 차트 (알맹이 채움) */}
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
          <h2 className="text-xl font-bold text-slate-800 mb-6">에너지 효율 레이더</h2>
          <div className="w-full h-72">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="80%" data={radarData}>
                <PolarGrid stroke="#e2e8f0" />
                <PolarAngleAxis dataKey="subject" />
                <Radar name="자사" dataKey="company" stroke="#10b981" fill="#10b981" fillOpacity={0.5} />
                <Radar name="평균" dataKey="average" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.2} />
                <Tooltip />
                <Legend />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 섹션 4: 기여도 카드 (이미 완성됨) */}
        <div className="bg-rose-50 p-8 rounded-3xl border border-rose-100 relative overflow-hidden">
          <div className="relative z-10">
            <span className="text-xs font-bold text-rose-600 uppercase tracking-widest">Major Factor</span>
            <h2 className="text-2xl font-bold text-slate-900 mt-2">
              기여도 1위: <span className="text-rose-600">{topFeature.name}</span>
            </h2>
            <p className="text-slate-600 mt-4 text-sm">전체 배출량의 {topFeature.value}%를 차지하고 있습니다.</p>
            <div className="mt-8 bg-slate-200 h-2 rounded-full">
              <div className="bg-rose-500 h-2 rounded-full transition-all duration-1000" style={{ width: `${topFeature.value}%` }}></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Analysis;