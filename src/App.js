import React, { useEffect, useState } from 'react';
import Dashboard from './Dashboard';
import Analysis from './Analysis';
import Report from './Report';
import { api, USE_MOCK, API_BASE } from './api';

const TABS = [
  { id: 'dashboard', no: '01', label: '데이터 입력 · 예측' },
  { id: 'analysis', no: '02', label: '분석 결과' },
  { id: 'report', no: '03', label: 'AI 리포트' },
];

function App() {
  const [activeTab, setActiveTab] = useState('dashboard');

  // 화면 간 공유 상태
  const [company, setCompany] = useState(null);   // 선택·등록한 기업 (API 기업 객체)
  const [forecast, setForecast] = useState(null); // 최근 예측 결과 (POST /forecasts 응답)
  const [report, setReport] = useState(null);     // 생성된 리포트

  // 서버 상태: 'checking' | 'ok' | 'down'
  const [serverStatus, setServerStatus] = useState('checking');

  useEffect(() => {
    api.health()
      .then(() => setServerStatus('ok'))
      .catch(() => setServerStatus('down'));
  }, []);

  const handleCompanyChange = (c) => {
    setCompany(c);
    setForecast(null);
    setReport(null);
  };

  const handleForecast = (f) => {
    setForecast(f);
    setReport(null);
  };

  return (
    <div className="min-h-screen bg-[#f7f6f3]">
      <header className="bg-white border-b border-stone-200 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-6">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pt-5">
            {/* 로고 */}
            <div className="pb-4">
              <div className="flex items-baseline gap-3">
                <span className="text-[19px] font-extrabold tracking-tight text-stone-900">
                  데이터로 보는 탄소의 내일
                </span>
                <span className="num text-[11px] text-stone-400">v1.0</span>
              </div>
              <p className="text-[13px] text-stone-500 mt-0.5">
                기업 온실가스 배출량 예측 웹서비스
              </p>
            </div>

            {/* 탭 */}
            <nav className="flex -mb-px overflow-x-auto">
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-baseline gap-2 px-4 pb-4 pt-1 border-b-2 text-[14px] whitespace-nowrap transition-colors ${
                      active
                        ? 'border-stone-900 text-stone-900 font-semibold'
                        : 'border-transparent text-stone-500 hover:text-stone-900'
                    }`}
                  >
                    <span className={`num text-[11px] ${active ? 'text-teal-800' : 'text-stone-400'}`}>
                      {tab.no}
                    </span>
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto py-10 px-6">
        {activeTab === 'dashboard' && (
          <Dashboard
            company={company}
            forecast={forecast}
            onCompanyChange={handleCompanyChange}
            onForecast={handleForecast}
            onGoTo={setActiveTab}
          />
        )}
        {activeTab === 'analysis' && (
          <Analysis company={company} forecast={forecast} onGoTo={setActiveTab} />
        )}
        {activeTab === 'report' && (
          <Report
            company={company}
            forecast={forecast}
            report={report}
            onReport={setReport}
            onGoTo={setActiveTab}
          />
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-6 pb-10">
        <div className="border-t border-stone-200 pt-5 flex flex-col sm:flex-row justify-between gap-2 text-[12px] text-stone-400">
          <span>데이터로 보는 탄소의 내일 · 기업 온실가스 배출량 예측 웹서비스</span>
          <span className="num flex items-center gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                serverStatus === 'ok' ? 'bg-teal-700' : serverStatus === 'down' ? 'bg-orange-700' : 'bg-stone-300'
              }`}
            />
            {USE_MOCK
              ? '예시 데이터 모드 (src/api.js · USE_MOCK)'
              : `API ${serverStatus === 'ok' ? '연결됨' : serverStatus === 'down' ? '연결 안 됨' : '확인 중'} · ${API_BASE.replace(/^https?:\/\//, '')}`}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
