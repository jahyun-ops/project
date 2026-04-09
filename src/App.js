import React, { useState } from 'react';
import Dashboard from './Dashboard';
import Analysis from './Analysis';
import Report from './Report';

function App() {
  const [activeTab, setActiveTab] = useState('dashboard');

  return (
    <div className="min-h-screen bg-slate-50 font-sans">
      <nav className="bg-white shadow-sm border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex justify-between h-20 items-center">
            <div className="flex items-center text-emerald-600">
              <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center mr-3">
                <span className="text-white font-bold text-xl">E</span>
              </div>
              <span className="text-2xl font-black text-slate-800 tracking-tight">ECO-TRACK</span>
            </div>
            
            <div className="flex space-x-2 bg-slate-100 p-1 rounded-xl">
              <button onClick={() => setActiveTab('dashboard')} className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'dashboard' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:bg-slate-200'}`}>데이터 업로드</button>
              <button onClick={() => setActiveTab('analysis')} className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'analysis' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:bg-slate-200'}`}>AI 분석 모델</button>
              <button onClick={() => setActiveTab('report')} className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'report' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:bg-slate-200'}`}>제미나이 리포트</button>
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto py-10 px-6">
        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'analysis' && <Analysis />}
        {activeTab === 'report' && <Report />}
      </main>
    </div>
  );
}

export default App;