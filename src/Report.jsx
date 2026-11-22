import React, { useEffect, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { api, USE_MOCK } from './api';
import { ENERGY_SOURCES, fmtNum, fmtPct, longYm, todayLabel } from './constants';
import { PageHeader, Spinner, ArrowIcon, ErrorNote, EmptyState, MockBadge } from './ui';

// LLM이 작성하는 섹션 제목 옆 표시
const AiTag = () => (
  <span className="inline-flex items-center gap-1.5 ml-2 align-middle">
    <span className="num text-[10.5px] font-medium uppercase tracking-wider text-teal-800 border border-teal-800/30 rounded px-1.5 py-0.5">
      AI 작성
    </span>
    {USE_MOCK && <MockBadge />}
  </span>
);

const Section = ({ no, title, ai, children }) => (
  <section className="grid grid-cols-1 md:grid-cols-[150px_1fr] gap-2 md:gap-8">
    <h4 className="text-[14px] font-semibold text-stone-900">
      <span className="num text-teal-800 mr-2">{no}</span>{title}
      {ai && <span className="block mt-1.5 -ml-2"><AiTag /></span>}
    </h4>
    <div>{children}</div>
  </section>
);

function Report({ company, forecast, report, onReport, onGoTo }) {
  const reportRef = useRef(); // PDF로 만들 영역을 지정하기 위한 변수
  const [baseActual, setBaseActual] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);

  // 기준월 실측 배출량 (증감률 계산용)
  useEffect(() => {
    if (!company || !forecast) return;
    api.getUsage(company.company_id)
      .then((items) => {
        const row = items.find((r) => r.year_month === forecast.base_month);
        setBaseActual(row && row.emission ? row.emission.value : null);
      })
      .catch(() => setBaseActual(null));
  }, [company, forecast]);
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
    const imgWidth = 210; // A4 가로 세팅
    const pageHeight = 297; // A4 세로 세팅
    const imgHeight = (canvas.height * imgWidth) / canvas.width; // 실제 전체 이미지 높이

    let heightLeft = imgHeight; // 남은 이미지 높이
    let position = 0; // 시작 위치

    // 첫 번째 페이지 추가
    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    // 리포트가 한 장(297mm)보다 길면 계속 다음 페이지 추가
    while (heightLeft > 0) {
      position = heightLeft - imgHeight; // 다음 페이지가 시작될 이미지 위치 계산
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

    pdf.save(`Eco-Track_Report_${company.company_name}_${forecast.base_month}.pdf`);
  };

  const generate = async () => {
    try {
      setGenerating(true);
      setError(null);
      const r = await api.createReport(company.company_id, forecast.forecast_id);
      onReport(r);
    } catch (e) {
      setError(e);
    } finally {
      setGenerating(false);
    }
  };

  // --------------------------------------------------
  // 예측 전
  // --------------------------------------------------
  if (!company || !forecast) {
    return (
      <EmptyState
        label="No Forecast"
        title="예측 결과가 있어야 리포트를 만들 수 있습니다."
        desc="01 탭에서 기업 데이터를 등록하고 예측을 실행해 주세요."
        action={<button onClick={() => onGoTo('dashboard')} className="btn-primary">예측하러 가기 <ArrowIcon /></button>}
      />
    );
  }

  const unit = forecast.emission_unit;
  const preds = forecast.predictions || [];
  const avg = preds.length ? preds.reduce((s, p) => s + p.predicted_emission, 0) / preds.length : null;
  const avgChange = baseActual && avg !== null ? ((avg - baseActual) / baseActual) * 100 : null;
  const energyLabel = (key) => (ENERGY_SOURCES.find((e) => e.key === key) || {}).label;
  const issuedAt = report && report.generated_at ? todayLabel(new Date(report.generated_at)) : todayLabel();

  // LLM 섹션 공통 상태 표시
  const llmPlaceholder = (
    <div className="border border-dashed border-stone-300 rounded px-5 py-6 text-[13.5px] text-stone-500">
      {generating ? (
        <span className="flex items-center gap-2"><Spinner /> AI가 리포트를 작성하고 있습니다. 수십 초 걸릴 수 있습니다.</span>
      ) : (
        '상단의 "리포트 생성" 버튼을 누르면 예측 결과를 바탕으로 AI가 작성합니다.'
      )}
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <PageHeader
        step="Step 03"
        title="AI 통합 분석 리포트"
        desc="예측 결과를 바탕으로 향후 3개월 배출 전망과 맞춤형 저감 전략을 정리합니다."
        right={
          <div className="flex gap-2 self-start md:self-auto">
            <button onClick={generate} disabled={generating} className={report ? 'btn-ghost' : 'btn-primary'}>
              {generating && <Spinner light={!report} />}
              {generating ? '작성 중' : report ? '다시 생성' : '리포트 생성'}
            </button>
            <button onClick={downloadPDF} disabled={!report || generating} className={report ? 'btn-primary' : 'btn-ghost opacity-50 cursor-not-allowed'}>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
              </svg>
              PDF로 내보내기
            </button>
          </div>
        }
      />

      {error && <ErrorNote error={error} onRetry={generate} />}

      {/* PDF로 캡처될 영역 (ref 설정) */}
      <div ref={reportRef} className="bg-white border border-stone-200 rounded-md px-8 py-10 lg:px-16 lg:py-14">

        {/* 문서 머리 */}
        <div className="flex justify-between items-start gap-6 border-b-2 border-stone-900 pb-5 mb-10">
          <div>
            <p className="eyebrow mb-2">ECO-TRACK Analysis Report</p>
            <h3 className="text-[24px] font-bold text-stone-900 tracking-tight break-keep">
              {company.company_name} 향후 3개월 배출 전망 및 저감 전략
            </h3>
          </div>
          <span className="num text-[12px] text-stone-500 whitespace-nowrap pt-1">{issuedAt}</span>
        </div>

        <div className="space-y-10">
          {/* 01 예측 결과 (실제 데이터) */}
          <Section no="01" title="예측 결과">
            <div className="grid grid-cols-3 border border-stone-200 rounded divide-x divide-stone-200">
              {preds.map((p) => (
                <div key={p.horizon} className="px-4 py-4">
                  <p className="text-[12px] text-stone-500">{longYm(p.target_month)}</p>
                  <p className="num text-[20px] font-medium text-stone-900 mt-1.5">{fmtNum(p.predicted_emission)}</p>
                  <p className="num text-[11px] text-stone-400 mt-0.5">
                    {unit || ''}{baseActual ? `${unit ? ' · ' : ''}${fmtPct(((p.predicted_emission - baseActual) / baseActual) * 100)}` : ''}
                  </p>
                </div>
              ))}
            </div>
            <p className="text-[13px] text-stone-600 mt-3">
              기준월({longYm(forecast.base_month)}) 실측 <span className="num text-stone-900">{fmtNum(baseActual)}</span>
              {unit ? ` ${unit}` : ''} 대비 향후 3개월 평균 <span className="num text-stone-900">{fmtNum(avg)}</span>
              {unit ? ` ${unit}` : ''} (<span className="num">{fmtPct(avgChange)}</span>)
            </p>
          </Section>

          {/* 02 분석 요약 (LLM) */}
          <Section no="02" title="분석 요약" ai>
            {report ? (
              <p className="text-[15px] text-stone-700 leading-[1.8]">{report.summary}</p>
            ) : llmPlaceholder}
          </Section>

          {/* 03 핵심 저감 타겟 (LLM) */}
          <Section no="03" title="핵심 저감 타겟" ai>
            {report ? (
              <div className="border border-stone-200 rounded divide-y divide-stone-100">
                {(report.targets || []).map((t, i) => (
                  <div key={i} className="px-5 py-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[12px] text-stone-500 block mb-1">{i === 0 ? '최우선 타겟' : `타겟 ${i + 1}`}</span>
                        <span className="text-[16px] font-semibold text-stone-900">{t.title || energyLabel(t.energy)}</span>
                      </div>
                      {t.share !== undefined && t.share !== null && (
                        <div className="text-right">
                          <span className="text-[12px] text-stone-500 block mb-1">배출 비중</span>
                          <span className="num text-[20px] font-medium text-orange-700">{fmtNum(t.share)}%</span>
                        </div>
                      )}
                    </div>
                    {t.description && <p className="text-[13px] text-stone-600 mt-2">{t.description}</p>}
                  </div>
                ))}
              </div>
            ) : llmPlaceholder}
          </Section>

          {/* 04 월별 실행 계획 (LLM) */}
          <Section no="04" title="월별 실행 계획" ai>
            {report ? (
              <ol className="border-t border-stone-200">
                {(report.action_plan || []).map((a, i) => (
                  <li key={i} className="grid grid-cols-[88px_1fr] gap-4 py-4 border-b border-stone-200">
                    <span className="num text-[12px] text-stone-500 pt-0.5">{a.month ? longYm(a.month) : `${i + 1}개월차`}</span>
                    <div>
                      <span className="text-[15px] font-semibold text-stone-900">{a.title}</span>
                      <p className="text-[13px] text-stone-600 mt-1 leading-relaxed">{a.description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : llmPlaceholder}
          </Section>
        </div>

        {/* 리포트 하단 서명란 */}
        <div className="mt-14 pt-6 border-t border-stone-200 flex justify-between items-center text-[12px] text-stone-400">
          <span>발행일: {issuedAt}</span>
          <span className="font-semibold text-stone-700">ECO-TRACK AI 분석 시스템</span>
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
