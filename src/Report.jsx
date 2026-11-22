import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { API_BASE } from './api';

function Report({ companyId }) {
  const reportRef = useRef(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!companyId) {
      setReport(null); setError('기업 데이터를 업로드한 뒤 리포트를 조회하세요.'); setLoading(false);
      return;
    }
    let active = true;
    setLoading(true); setError('');
    axios.get(`${API_BASE}/api/report/${companyId}`)
      .then(({ data }) => { if (active) setReport(data); })
      .catch((err) => { if (active) setError(err.response?.data?.detail || '리포트를 가져올 수 없습니다.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId]);

  const downloadPDF = async () => {
    if (!reportRef.current || !report) return;
    const canvas = await html2canvas(reportRef.current, { scale: 2, backgroundColor: '#ffffff' });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = 210;
    const pageHeight = 297;
    const imgHeight = canvas.height * pageWidth / canvas.width;
    let remaining = imgHeight;
    let position = 0;
    pdf.addImage(imgData, 'PNG', 0, position, pageWidth, imgHeight);
    remaining -= pageHeight;
    while (remaining > 0) {
      position = remaining - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, pageWidth, imgHeight);
      remaining -= pageHeight;
    }
    pdf.save(`EcoTrack_${companyId}_${report.base_month}.pdf`);
  };

  if (loading) return <div className="p-12 text-center text-slate-500">리포트를 불러오는 중...</div>;
  if (error) return <div className="p-12 text-center text-rose-500">{String(error)}</div>;
  if (!report) return null;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="bg-emerald-600 p-8 rounded-3xl text-white flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold">AI 통합 분석 리포트</h2>
          <p className="mt-2 text-emerald-100">{report.company_name} · 기준월 {report.base_month}</p>
        </div>
        <button onClick={downloadPDF} className="bg-white text-emerald-700 px-5 py-3 rounded-xl font-bold">
          PDF로 내보내기
        </button>
      </div>
      <div ref={reportRef} className="bg-white p-8 lg:p-12 rounded-3xl border border-slate-200 space-y-8">
        <div>
          <h3 className="text-xl font-bold text-slate-900">1. 향후 3개월 배출량 예측</h3>
          <p className="mt-3 text-slate-700">{report.summary}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
            {report.predictions.map(item => (
              <div key={item.horizon} className="bg-slate-50 rounded-xl p-4">
                <p className="text-sm text-slate-500">H{item.horizon} · {item.target_month}</p>
                <p className="font-bold text-xl mt-1">{Number(item.predicted_emission).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}</p>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h3 className="text-xl font-bold text-slate-900">2. 모델의 주요 입력 변수</h3>
          <p className="mt-3 text-slate-700">{report.top_feature?.top_feature_name || '확인 불가'}
            {report.top_feature?.top_feature_importance != null ? ` · 전체 모델 변수 중요도 ${report.top_feature.top_feature_importance}%` : ''}</p>
          <p className="text-xs text-slate-500 mt-2">모델 전체에서 계산된 중요도입니다. 기업별 인과적 기여율이 아닙니다.</p>
        </div>
        <div>
          <h3 className="text-xl font-bold text-slate-900">3. 배출량 관리 제안</h3>
          <ol className="mt-3 list-decimal pl-5 space-y-3 text-slate-700">
            {report.recommendations.map((item, index) => <li key={index}>{item}</li>)}
          </ol>
        </div>
        <p className="text-xs text-slate-500 border-t pt-5">{report.limitations}</p>
        <p className="text-xs text-slate-400">모델: {report.model_name} · 기상 추정 방식: {report.weather_method}</p>
      </div>
    </div>
  );
}

export default Report;
