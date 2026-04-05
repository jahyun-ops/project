import React from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar } from 'recharts';

export default function Analysis() {
  // 시계열 데이터 (isAnomaly가 true인 경우 붉은 점으로 표시)
  const timeSeriesData = [
    { month: '1월', actual: 400, predicted: 410, isAnomaly: false },
    { month: '2월', actual: 450, predicted: 430, isAnomaly: false },
    { month: '3월', actual: 800, predicted: 460, isAnomaly: true }, // 이상치 발생
    { month: '4월', actual: 480, predicted: 490, isAnomaly: false },
  ];

  const radarData = [
    { subject: '전력 냉각', A: 120, B: 110, fullMark: 150 },
    { subject: '조명', A: 98, B: 130, fullMark: 150 },
    { subject: '공조 설비', A: 86, B: 130, fullMark: 150 },
    { subject: '기타 전력', A: 99, B: 100, fullMark: 150 },
  ];

  return (
    <div className="bg-white p-6 rounded-lg shadow space-y-8">
      <div>
        <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">
          이상치 탐지 및 배출량 예측
          <span className="text-sm bg-red-100 text-red-600 px-2 py-1 rounded">경고: 3월 비정상 배출 감지</span>
        </h2>
      </div>

      <div className="h-80 w-full">
        <h3 className="text-lg font-semibold mb-2">실측 vs 예측 배출량 (Line Chart)</h3>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={timeSeriesData}>
            <XAxis dataKey="month" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="actual" stroke="#10B981" strokeWidth={2} dot={(props) => {
              const { cx, cy, payload } = props;
              if (payload.isAnomaly) return <circle cx={cx} cy={cy} r={6} fill="red" stroke="none" />;
              return <circle cx={cx} cy={cy} r={4} fill="#10B981" stroke="none" />;
            }} />
            <Line type="monotone" dataKey="predicted" stroke="#6B7280" strokeDasharray="5 5" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="h-80 w-full">
        <h3 className="text-lg font-semibold mb-2">산업 평균 vs 기업 비교 (Radar Chart)</h3>
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart cx="50%" cy="50%" outerRadius="80%" data={radarData}>
            <PolarGrid />
            <PolarAngleAxis dataKey="subject" />
            <PolarRadiusAxis angle={30} domain={[0, 150]} />
            <Radar name="우리 기업" dataKey="A" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.6} />
            <Radar name="산업 평균" dataKey="B" stroke="#9CA3AF" fill="#9CA3AF" fillOpacity={0.5} />
            <Legend />
          </RadarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}