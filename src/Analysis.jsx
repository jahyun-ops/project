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
        const BASE_URL = 'http://127.0.0.1:8000'; // 백엔드 타겟 주소 명시

        // 실제 API 호출
        const [historyRes, forecastRes, radarRes, topFeatureRes] = await Promise.all([
          axios.get(`${BASE_URL}/api/analysis/history/${companyId}`),
          axios.get(`${BASE_URL}/api/analysis/forecast/${companyId}`), 
          axios.get(`${BASE_URL}/api/analysis/comparison/${companyId}`),
          axios.get(`${BASE_URL}/api/analysis/top-feature/${companyId}`)
        ]);

        // 1. 과거 데이터 매핑
        setHistoricalData(historyRes.data.map(item => ({
          date: `${String(item.target_year).slice(2)}.${String(item.target_month).padStart(2, '0')}`,
          value: item.total_emission,
          isAnomaly: item.is_anomaly === 1
        })));

        // 2. 예측 데이터 배열 결합 (백엔드에서 넘겨주는 input_avg_temp, off_days 가 자연스럽게 포함됨)
        setPredictionData([...forecastRes.data.actual, forecastRes.data.connectionPoint, ...forecastRes.data.predict]);
        setRadarData(radarRes.data);

        // 3. 기여도 1위 변수명 매핑 확장 (새로운 학습 변수 한글명 등록)
        const featureNameMapping = {
          'elec_usage': '전력 사용량', 
          'gasline_usage': '휘발유 사용량', 
          'diesel_usage': '경유 사용량', 
          'butane_usage': '부탄 사용량', 
          'gas_usage': '도시가스 사용량',
          'input_avg_temp': '평균 기온 (기후 요소)',
          'off_days': '월간 휴무일수 (조업 환경)',
          'is_holiday': '법정 공휴일 수'
        };
        
        setTopFeature({
          name: featureNameMapping[topFeatureRes.data.top_feature_name] || topFeatureRes.data.top_feature_name || '알 수 없음',
          value: topFeatureRes.data.top_feature_importance
        });

        setIsLoading(false);
      } catch (err) {
        console.error("API 호출 에러:", err);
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
      
      {/* 섹션 1: 2년 추이 */}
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
              <Scatter dataKey="value" shape={<AnomalyPoint />} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 섹션 2: 향후 예측 차트 고도화 (우측 보조축 및 기온/휴무일 선 추가) */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
        <h2 className="text-xl font-bold text-slate-800 mb-2">최근 조업 환경 분석 및 향후 6개월 탄소 배출 예측</h2>
        <p className="text-xs text-slate-400 mb-6">* 우측 축을 통해 예측된 기온 환경과 휴무 일수 요소를 함께 비교 분석합니다.</p>
        <div className="w-full h-80"> 
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={predictionData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="date" axisLine={false} tickLine={false} />
              
              {/* 왼쪽 Y축: 탄소 배출량 용 */}
              <YAxis yAxisId="left" axisLine={false} tickLine={false} />
              
              {/* 우측 Y축: 기온 및 휴무일수 공용 보조축 추가 */}
              <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} />
              
              <Tooltip />
              <Legend verticalAlign="top" align="right" />
              
              {/* 배출량 라인 (왼쪽 Y축 매핑) */}
              <Line yAxisId="left" type="monotone" dataKey="actual" stroke="#1e293b" strokeWidth={3} name="실측 배출량" />
              <Line yAxisId="left" type="monotone" dataKey="predict" stroke="#10b981" strokeWidth={3} strokeDasharray="5 5" name="AI 예측 배출량" />
              
              {/* 🚀 새로운 모델 환경변수 예측선 추가 (우측 보조축 매핑) */}
              <Line yAxisId="right" type="monotone" dataKey="input_avg_temp" stroke="#0284c7" strokeWidth={1.5} dot={false} name="예측 기온 (°C)" />
              <Line yAxisId="right" type="monotone" dataKey="off_days" stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="예측 휴무일수 (일)" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* 섹션 3: 레이더 차트 */}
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

        {/* 섹션 4: 기여도 카드 */}
        <div className="bg-rose-50 p-8 rounded-3xl border border-rose-100 relative overflow-hidden">
          <div className="relative z-10">
            <span className="text-xs font-bold text-rose-600 uppercase tracking-widest">Major Factor</span>
            <h2 className="text-2xl font-bold text-slate-900 mt-2">
              기여도 1위: <span className="text-rose-600">{topFeature.name}</span>
            </h2>
            <p className="text-slate-600 mt-4 text-sm">해당 요인 변수가 전체 탄소 배출 변동량 모델 예측에 {topFeature.value}%의 중요도로 기여하고 있습니다.</p>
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