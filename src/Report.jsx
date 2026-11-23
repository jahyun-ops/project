import React, { useEffect, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { api } from './api';
import { fmtNum, fmtPct, longYm, todayLabel } from './constants';
import { PageHeader, Spinner, ArrowIcon, ErrorNote, EmptyState } from './ui';

const Section = ({ no, title, children }) => (
  <section className="grid grid-cols-1 md:grid-cols-[150px_1fr] gap-2 md:gap-8">
    <h4 className="text-[14px] font-semibold text-stone-900">
      <span className="num text-teal-800 mr-2">{no}</span>{title}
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

  const downloadPDF = async () => {
    if (!report || !reportRef.current) return;
    try {
      const canvas = await html2canvas(reportRef.current, { scale: 2, backgroundColor: '#ffffff' });
      const img = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const width = 210;
      const height = canvas.height * width / canvas.width;
      const pageHeight = 297;
      let remaining = height;
      let position = 0;
      pdf.addImage(img, 'PNG', 0, position, width, height);
      remaining -= pageHeight;
      while (remaining > 0) {
        position = remaining - height;
        pdf.addPage();
        pdf.addImage(img, 'PNG', 0, position, width, height);
        remaining -= pageHeight;
      }
      // 리포트 생성 날짜
      const createdAt = report?.generated_at
        ? new Date(report.generated_at)
        : new Date();

      const year = createdAt.getFullYear();
      const month = String(createdAt.getMonth() + 1).padStart(2, '0');
      const day = String(createdAt.getDate()).padStart(2, '0');

      // 파일명에 사용할 수 없는 특수문자 제거
      const companyName = company.company_name.replace(/[\\/:*?"<>|]/g, '_');

      // PDF 저장
      pdf.save(`${companyName}-${year}-${month}-${day}.pdf`);
    } catch (e) { setError(e); }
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
  const issuedAt = report && report.generated_at ? todayLabel(new Date(report.generated_at)) : todayLabel();
  const peak = report?.management_month;
  const energyChanges = report?.energy_changes;
  const changeLabel = (row) => {
    if (row.status === 'new') return '신규 사용';
    if (row.status === 'unused') return '사용 없음';
    if (row.status === 'unavailable' || row.change_percent == null) return '비교 불가';
    return fmtPct(row.change_percent);
  };

  // 서버 요약 응답 대기 상태
  const llmPlaceholder = (
    <div className="border border-dashed border-stone-300 rounded px-5 py-6 text-[13.5px] text-stone-500">
      {generating ? (
        <span className="flex items-center gap-2"><Spinner /> 분석 결과를 가져오고 있습니다.</span>
      ) : (
        '상단의 "리포트 생성" 버튼을 누르면 저장된 예측 결과를 바탕으로 요약을 표시합니다.'
      )}
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <PageHeader
        step="Step 03"
        title="AI 통합 분석 리포트"
        desc="예측 결과와 실제 에너지 사용 이력을 기반으로 월별 관리 항목을 제공합니다."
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
            <p className="eyebrow mb-2">Analysis Report</p>
            <h3 className="text-[24px] font-bold text-stone-900 tracking-tight break-keep">
              {company.company_name} 향후 3개월 배출 전망 및 관리 리포트
            </h3>
          </div>
          <span className="num text-[12px] text-stone-500 whitespace-nowrap pt-1">{issuedAt}</span>
        </div>

        <div className="space-y-10">
          {report && (
            <p className="text-[11px] text-stone-500 text-right">
              작성 방식: {report.generation_mode === 'ai' ? 'AI 보조 작성 (수치: DB 기반)' : 'DB 기반 자동 분석 (AI 미사용)'}
            </p>
          )}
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

          {/* 02 분석 요약 (백엔드 산출값) */}
          <Section no="02" title="분석 요약">
            {report ? (
              <p className="text-[15px] text-stone-700 leading-[1.8]">{report.summary}</p>
            ) : llmPlaceholder}
          </Section>

          {/* 03 향후 3개월 집중 관리 월 */}
          <Section no="03" title="향후 3개월 집중 관리 월">
            {report && peak ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-stone-200 rounded px-5 py-4 bg-[#faf9f6]">
                    <p className="text-[12px] text-stone-500 mb-1">예측 배출량 최고 월</p>
                    <p className="text-[19px] font-semibold text-stone-900">{longYm(peak.target_month)}</p>
                    <p className="num text-[13px] text-stone-600 mt-1">예측 {fmtNum(peak.predicted_emission)}{unit ? ` ${unit}` : ''}</p>
                  </div>
                  <div className="border border-stone-200 rounded px-5 py-4">
                    <p className="text-[12px] text-stone-500 mb-1">직전 3개월 실측 합계 대비</p>
                    <p className="num text-[19px] font-semibold text-stone-900">
                      {peak.change_percent == null ? '비교 불가' : fmtPct(peak.change_percent)}
                    </p>
                    <p className="text-[12px] text-stone-500 mt-1">향후 3개월 합계 기준</p>
                  </div>
                </div>
                <p className="text-[13px] text-stone-700 leading-[1.7]">{peak.guidance}</p>
                <p className="text-[12px] text-stone-500">{peak.notice}</p>
              </div>
            ) : llmPlaceholder}
          </Section>

          {/* 04 에너지원별 사용량 변화: 동일 에너지원 전년대비만 비교 */}
          <Section no="04" title="에너지원별 사용량 변화 분석">
            {report ? (
              energyChanges?.status === 'available' ? (
                <div>
                  <p className="text-[12px] text-stone-500 mb-3">
                    {energyChanges.previous_period?.join(' ~ ')} 대비 {energyChanges.recent_period?.join(' ~ ')}
                  </p>
                  <div className="border border-stone-200 rounded overflow-hidden">
                    <div className="grid grid-cols-[90px_1fr_1fr_96px] gap-2 bg-[#faf9f6] px-4 py-3 text-[11px] text-stone-500">
                      <span>에너지원</span><span className="text-right">이전 12개월</span>
                      <span className="text-right">최근 12개월</span><span className="text-right">증감률</span>
                    </div>
                    {(energyChanges.items || []).map((row) => (
                      <div key={row.energy_source} className="grid grid-cols-[90px_1fr_1fr_96px] gap-2 px-4 py-3 border-t border-stone-100 text-[12px]">
                        <span className="font-semibold text-stone-800">{row.energy_source}</span>
                        <span className="num text-right text-stone-600">{fmtNum(row.previous_total)}</span>
                        <span className="num text-right text-stone-600">{fmtNum(row.recent_total)}</span>
                        <span className={`num text-right font-semibold ${row.change_percent > 0 ? 'text-orange-700' : row.change_percent < 0 ? 'text-teal-800' : 'text-stone-700'}`}>
                          {changeLabel(row)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {energyChanges.interpretation && (
                    <div className="mt-4 px-4 py-3 bg-[#faf9f6] border border-stone-200 rounded">
                      <p className="text-[12px] font-semibold text-stone-800 mb-1">사용량 변화 해석</p>
                      <p className="text-[13px] leading-[1.7] text-stone-700">{energyChanges.interpretation}</p>
                    </div>
                  )}
                  <p className="text-[12px] text-stone-500 mt-3 leading-relaxed">
                    증감률은 같은 에너지원의 전후 기간 사용량을 비교한 값입니다. 에너지원별 단위가 다를 수 있어 서로 합산하거나 배출 기여도로 해석하지 않습니다.
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-stone-600 border border-stone-200 rounded px-4 py-4">
                  {energyChanges?.message || '에너지원별 사용량 비교 자료가 없습니다.'}
                </p>
              )
            ) : llmPlaceholder}
          </Section>

          {/* 05 월별 배출 관리 체크리스트 */}
          <Section no="05" title="월별 배출 관리 체크리스트">
            {report ? (
              <ol className="border-t border-stone-200">
                {(report.checklist || []).map((item, i) => (
                  <li key={`${item.month}-${i}`} className="grid grid-cols-[92px_1fr] gap-4 py-4 border-b border-stone-200">
                    <span className="num text-[12px] text-stone-500 pt-0.5">{longYm(item.month)}</span>
                    <div>
                      <span className="text-[14px] font-semibold text-stone-900">{item.title}</span>
                      <p className="text-[13px] text-stone-600 mt-1 leading-[1.7]">{item.description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : llmPlaceholder}
          </Section>

          {/* 06 예측 결과 활용 시 유의사항 */}
          <Section no="06" title="예측 결과 활용 시 유의사항">
            {report ? (
              <ul className="list-disc pl-5 space-y-2 text-[13px] text-stone-600 leading-[1.7]">
                {(report.limitations || []).map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            ) : llmPlaceholder}
          </Section>
        </div>

        {/* 리포트 하단 서명란 */}
        <div className="mt-14 pt-6 border-t border-stone-200 flex justify-between items-center text-[12px] text-stone-400">
          <span>발행일: {issuedAt}</span>
          <span className="font-semibold text-stone-700">데이터로 보는 탄소의 내일 : 분석 시스템</span>

        </div>
      </div>
    </div>
  );
}

export default Report;
