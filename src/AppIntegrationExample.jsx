// 기존 App 컴포넌트에서 아래처럼 상태를 연결하세요. 실제 App 전체를 덮어쓰는 파일이 아닙니다.
import React, { useState } from 'react';
import Dashboard from './Dashboard';
import Analysis from './Analysis';
import Report from './Report';

export default function AppIntegrationExample() {
  const [companyId, setCompanyId] = useState(null);
  const [tab, setTab] = useState('dashboard');
  return <main className="p-5">
    <nav className="flex gap-3 mb-6">
      <button onClick={() => setTab('dashboard')}>데이터 업로드</button>
      <button onClick={() => setTab('analysis')}>분석</button>
      <button onClick={() => setTab('report')}>리포트</button>
    </nav>
    {tab === 'dashboard' && <Dashboard onUploadSuccess={id => {
      setCompanyId(id); setTab('analysis');
    }} />}
    {tab === 'analysis' && <Analysis companyId={companyId} />}
    {tab === 'report' && <Report companyId={companyId} />}
  </main>;
}
