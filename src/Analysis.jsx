import React, { useEffect, useMemo, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  ReferenceArea, ReferenceLine, RadarChart, Radar, PolarGrid, PolarAngleAxis, Legend,
} from 'recharts';
import { api } from './api';
import {
  ymToIndex,
  fmtNum, fmtPct, shortYm, longYm,
} from './constants';
import { PageHeader, Spinner, ArrowIcon, ErrorNote, EmptyState } from './ui';

// 차트 색상
const C = {
  ink: '#292524',      // 실측
  accent: '#115e59',   // 예측
  muted: '#a8a29e',
  grid: '#eeece9',
  tick: '#78716c',
};

const axisTick = { fontSize: 11, fill: C.tick, fontFamily: 'IBM Plex Mono, monospace' };

// 공통 툴팁
const ChartTooltip = ({ active, payload, label, unit }) => {
  if (!active || !payload || !payload.length) return null;
  const seen = new Set();
  const rows = payload.filter((p) => {
    if (p.value === null || p.value === undefined) return false;
    if (seen.has(p.name)) return false;
    seen.add(p.name);
    return true;
  });
  if (!rows.length) return null;

  return (
    <div className="bg-white border border-stone-300 rounded px-3 py-2 shadow-sm text-[12px]">
      {label !== undefined && <p className="num text-stone-500 mb-1">{label}</p>}
      {rows.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: p.color || p.stroke }} />
          <span className="text-stone-600">{p.name}</span>
          <span className="num font-medium text-stone-900 ml-auto pl-3">
            {fmtNum(p.value)}{unit ? ` ${unit}` : ''}
          </span>
        </div>
      ))}
    </div>
  );
};

// 섹션 카드
const Figure = ({ no, title, desc, right, children, className = '' }) => (
  <section className={`panel ${className}`}>
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 px-7 pt-6 pb-4">
      <div>
        <p className="eyebrow mb-1.5">Fig. {no}</p>
        <h2 className="text-[17px] font-semibold text-stone-900 tracking-tight">{title}</h2>
        {desc && <p className="text-[13px] text-stone-500 mt-1 leading-relaxed">{desc}</p>}
      </div>
      {right}
    </div>
    <div className="px-4 pb-6">{children}</div>
  </section>
);

const LegendItem = ({ color, label, dashed }) => (
  <span className="inline-flex items-center gap-1.5 text-[12px] text-stone-600">
    <span className="w-5 h-0" style={{ borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
    {label}
  </span>
);

// 예측 전 자리 표시
const NeedForecast = ({ onGoTo }) => (
  <div className="mx-3 my-2 border border-dashed border-stone-300 rounded py-12 text-center">
    <p className="text-[14px] text-stone-600">예측을 실행하면 표시됩니다.</p>
    <button onClick={() => onGoTo('dashboard')} className="btn-ghost mt-4">01 탭에서 예측 실행</button>
  </div>
);

function Analysis({ company, forecast, onGoTo }) {
  const companyId = company ? company.company_id : null;
  const [usage, setUsage] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [comparison, setComparison] = useState([]);
  const [energyInsights, setEnergyInsights] = useState(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  const load = () => {
    if (!companyId) { setUsage([]); setIsLoading(false); return; }
    setIsLoading(true);
    setError(null);
    api.getUsage(companyId)
      .then(setUsage)
      .catch(setError)
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    load();
    if (companyId) {
      api.getComparison(companyId).then(setComparison).catch(() => setComparison([]));
      setInsightsLoading(true);
      setEnergyInsights(null);
      api.getEnergyInsights(companyId)
        .then(setEnergyInsights)
        .catch(() => setEnergyInsights(null))
        .finally(() => setInsightsLoading(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const series = useMemo(() => usage
    .filter(row => row.emission?.value !== null && row.emission?.value !== undefined)
    .map(row => ({
      ym: String(row.year_month).slice(0, 7),
      date: shortYm(row.year_month),
      value: Number(row.emission.value),
    }))
    .sort((a, b) => ymToIndex(a.ym) - ymToIndex(b.ym)), [usage]);

  // --------------------------------------------------
  // 상태별 화면
  // --------------------------------------------------
  if (!company) {
    return (
      <EmptyState
        label="No Data"
        title="분석할 기업이 선택되지 않았습니다."
        desc="01 탭에서 기업을 선택하고 사용량 데이터를 등록해 주세요."
        action={<button onClick={() => onGoTo('dashboard')} className="btn-primary">데이터 입력하러 가기 <ArrowIcon /></button>}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="panel py-24 flex flex-col items-center gap-4 text-stone-500">
        <Spinner />
        <p className="text-[14px]">분석 데이터를 불러오는 중입니다</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel p-8">
        <ErrorNote error={error} onRetry={load} />
      </div>
    );
  }

  if (!series.length) {
    return (
      <EmptyState
        label="No Data"
        title={`${company.company_name}의 사용량 데이터가 없습니다.`}
        desc="01 탭에서 월별 에너지 사용량 CSV를 업로드해 주세요."
        action={<button onClick={() => onGoTo('dashboard')} className="btn-primary">CSV 업로드하러 가기 <ArrowIcon /></button>}
      />
    );
  }
  // 화면 표시용 값 계산
  // --------------------------------------------------
  const unit = (forecast && forecast.emission_unit) || (usage[0] && usage[0].emission && usage[0].emission.unit) || null;
  const base = forecast ? forecast.base_month : null;
  const baseActual = base ? (series.find((d) => d.ym === base) || {}).value : null;
  const preds = forecast ? forecast.predictions : [];
  const next = preds[0];
  const changePct = next && baseActual ? ((next.predicted_emission - baseActual) / baseActual) * 100 : null;

  // Fig.02: 기준월 이전 6개월 실측 + 3개월 예측
  let fig2 = [];
  if (forecast) {
    const actual = series.filter(
      (d) => ymToIndex(d.ym) <= ymToIndex(base) && ymToIndex(d.ym) > ymToIndex(base) - 6
    );
    fig2 = [
      ...actual.map((d) => ({
        date: d.date,
        actual: d.value,
        // 기준월 점에서 예측선이 시작되도록 연결
        predict: d.ym === base ? d.value : null,
      })),
      ...preds.map((p) => ({ date: shortYm(p.target_month), actual: null, predict: p.predicted_emission })),
    ];
  }

  // 데이터가 길면 4~6개월 간격, 24개월 이내면 2개월 간격으로 축 표시.
  // 원본 월별 데이터 포인트는 모두 유지하며, 좁은 화면에서는 Recharts가 축만 축약합니다.
  const fig1TickMonths = series.length <= 24 ? 2 : series.length <= 48 ? 4 : 6;
  const firstIndex = series.length ? ymToIndex(series[0].ym) : 0;
  const fig1Ticks = series.filter((d) => (ymToIndex(d.ym) - firstIndex) % fig1TickMonths === 0).map((d) => d.date);

  const stats = [
    { label: '분석 대상', value: company.company_name, isText: true, sub: company.region },
    { label: '데이터 기간', value: series.length, unit: '개월', sub: `${series[0].ym} ~ ${series[series.length - 1].ym}` },
    {
      label: '다음 달 예측 배출량',
      value: next ? fmtNum(next.predicted_emission) : '—',
      unit: next ? unit : null,
      sub: next ? longYm(next.target_month) : '예측 전',
    },
    {
      label: '기준월 대비',
      value: fmtPct(changePct),
      sub: base ? `기준월 ${base} 실측 대비` : '예측 전',
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in pb-12">

      <PageHeader
        step="Step 02"
        title="배출량 분석 결과"
        desc="과거 배출 추이와 향후 3개월 예측을 확인합니다."
      />

      {/* 요약 지표 */}
      <div className="panel grid grid-cols-2 lg:grid-cols-4 divide-x divide-stone-200">
        {stats.map((s, i) => (
          <div key={s.label} className={`px-6 py-5 ${i >= 2 ? 'border-t lg:border-t-0 border-stone-200' : ''}`}>
            <p className="text-[12px] text-stone-500 mb-2">{s.label}</p>
            {s.isText ? (
              <p className="text-[17px] font-semibold text-stone-900 leading-snug break-keep">{s.value}</p>
            ) : (
              <p className="leading-none">
                <span className="num text-[26px] font-medium text-stone-900">{s.value}</span>
                {s.unit && <span className="num text-[12px] text-stone-400 ml-1.5">{s.unit}</span>}
              </p>
            )}
            {s.sub && <p className="num text-[12px] text-stone-400 mt-2">{s.sub}</p>}
          </div>
        ))}
      </div>

      {/* ==================================================
          Fig.01 월별 배출량 추이 (GET /usage)
      ================================================== */}
      <Figure
        no="01"
        title="월별 온실가스 배출량 추이"
        desc={`CSV에 입력한 월별 배출량입니다.${unit ? ` (단위: ${unit})` : ''} · 가로축 ${fig1TickMonths}개월 간격`}
        right={
          <div className="flex gap-4 sm:pt-6">
            <LegendItem color={C.ink} label="월별 배출량" />
            {base && <LegendItem color={C.muted} label="예측 기준월" dashed />}
          </div>
        }
      >
        <div className="w-full h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              {base && (
                <ReferenceLine
                  x={shortYm(base)}
                  stroke={C.muted}
                  strokeDasharray="2 3"
                  label={{ value: '기준월', position: 'top', fill: C.tick, fontSize: 11 }}
                />
              )}
              <XAxis dataKey="date" ticks={fig1Ticks} tick={axisTick} axisLine={{ stroke: '#d6d3d1' }} tickLine={false} interval="preserveStartEnd" minTickGap={20} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={56} tickFormatter={(v) => Number(v).toLocaleString()} />
              <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: '#d6d3d1' }} />
              <Line
                type="linear"
                dataKey="value"
                name="배출량"
                stroke={C.ink}
                strokeWidth={1.75}
                dot={series.length <= 24 ? { r: 2.5, fill: C.ink, strokeWidth: 0 } : false}
                activeDot={{ r: 4, fill: C.ink, stroke: '#fff', strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Figure>

      {/* ==================================================
          Fig.02 최근 6개월 실측 + 3개월 예측 (GET /usage + POST /forecasts)
      ================================================== */}
      <Figure
        no="02"
        title="최근 6개월 실측 및 향후 3개월 예측"
        desc="음영 구간이 모델 예측 구간입니다. 기준월 실측값에서 예측선이 이어집니다."
        right={forecast && (
          <div className="flex gap-4 sm:pt-6">
            <LegendItem color={C.ink} label="실측 배출량" />
            <LegendItem color={C.accent} label="AI 예측 배출량" dashed />
          </div>
        )}
      >
        {!forecast ? (
          <NeedForecast onGoTo={onGoTo} />
        ) : (
          <>
            <div className="w-full h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={fig2} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={C.grid} />
                  <ReferenceArea x1={shortYm(base)} x2={fig2[fig2.length - 1].date} fill={C.accent} fillOpacity={0.05} ifOverflow="extendDomain" />
                  <ReferenceLine
                    x={shortYm(base)}
                    stroke={C.muted}
                    strokeDasharray="2 3"
                    label={{ value: '예측 시작', position: 'top', fill: C.tick, fontSize: 11 }}
                  />
                  <XAxis dataKey="date" tick={axisTick} axisLine={{ stroke: '#d6d3d1' }} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={56} tickFormatter={(v) => Number(v).toLocaleString()} />
                  <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: '#d6d3d1' }} />
                  <Line
                    type="linear"
                    dataKey="actual"
                    name="실측 배출량"
                    stroke={C.ink}
                    strokeWidth={2}
                    dot={{ r: 3, fill: C.ink, strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: C.ink, stroke: '#fff', strokeWidth: 2 }}
                  />
                  <Line
                    type="linear"
                    dataKey="predict"
                    name="AI 예측 배출량"
                    stroke={C.accent}
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    dot={{ r: 3.5, fill: '#fff', stroke: C.accent, strokeWidth: 2, strokeDasharray: '0' }}
                    activeDot={{ r: 5, fill: C.accent, stroke: '#fff', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* 예측값 표 */}
            <div className="mx-3 mt-4 border-t border-stone-200">
              <table className="w-full text-[13px]">
                <thead><tr className="text-stone-400 text-left">
                  <th className="font-normal py-2.5">예측 월</th>
                  <th className="font-normal py-2.5">구간</th>
                  <th className="font-normal py-2.5 text-right">예측 배출량{unit ? ` (${unit})` : ''}</th>
                  <th className="font-normal py-2.5 text-right">기준월 대비</th>
                </tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {preds.map((p) => (
                    <tr key={p.horizon}>
                      <td className="num py-2.5 text-stone-700">{p.target_month}</td>
                      <td className="num py-2.5 text-stone-500">H{p.horizon}</td>
                      <td className="num py-2.5 text-right font-medium text-stone-900">{fmtNum(p.predicted_emission)}</td>
                      <td className="num py-2.5 text-right text-stone-600">
                        {fmtPct(baseActual ? ((p.predicted_emission - baseActual) / baseActual) * 100 : null)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Figure>

      {/* 업로드 데이터가 24개월 이상일 때만 비교 지수를 표시 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="panel p-6">
          <p className="eyebrow mb-1.5">Fig. 03</p>
          <h2 className="text-[17px] font-semibold text-stone-900 mb-2">에너지 사용량 지수</h2>
          <p className="text-[12px] text-stone-500 mb-4">이전 12개월 = 100, 최근 12개월 대비</p>
          {comparison.length ? (
            <div className="h-64"><ResponsiveContainer width="100%" height="100%">
              <RadarChart data={comparison} outerRadius="65%" margin={{ top: 12, right: 12, bottom: 12, left: 12 }}>
                <PolarGrid stroke={C.grid} />
                <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11 }} />
                <Radar name="최근 12개월" dataKey="company" stroke={C.accent} fill={C.accent} fillOpacity={0.35}/>
                <Radar name="이전 12개월(100)" dataKey="average" stroke={C.muted} fill={C.muted} fillOpacity={0.12}/>
                <Tooltip/><Legend verticalAlign="bottom" height={26} iconSize={9} wrapperStyle={{ fontSize: 10, lineHeight: '14px' }} />
              </RadarChart>
            </ResponsiveContainer></div>
          ) : <p className="text-[13px] text-stone-500 py-12 text-center">이전 12개월과 비교하려면 연속 24개월 데이터가 필요합니다.</p>}
        </div>
        <div className="panel p-6 flex flex-col">
          <p className="eyebrow mb-1.5">Energy Insights</p>
          <h2 className="text-[17px] font-semibold text-stone-900 mb-3">기업별 에너지원 분석</h2>
          {insightsLoading ? (
            <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>
          ) : (
            <div className="flex flex-col gap-5">
              <section>
                <p className="text-[12px] font-semibold text-stone-600">01 · 배출량 예측에 가장 크게 기여한 에너지원</p>
                {energyInsights?.emission_prediction_driver?.status === 'available' ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-2">
                      <span className="text-[22px] font-semibold text-teal-900">{energyInsights.emission_prediction_driver.energy_source}</span>
                      <span className="num text-[15px] font-medium text-stone-600">{fmtNum(energyInsights.emission_prediction_driver.relative_importance_percent)}%</span>
                    </div>
                    <p className="text-[11px] text-stone-500 leading-relaxed mt-1">해당 기업 다음 달(H1) 예측에 사용된 5개 에너지원의 SHAP 절댓값 합 기준 비중</p>
                  </>
                ) : (
                  <p className="text-[12px] text-stone-500 mt-2">{energyInsights?.emission_prediction_driver?.reason || '예측 실행 후 확인할 수 있습니다.'}</p>
                )}
              </section>
              <div className="border-t border-stone-200" />
              <section>
                <p className="text-[12px] font-semibold text-stone-600">02 · 사용량 변화가 가장 큰 에너지원</p>
                {energyInsights?.largest_usage_change?.status === 'available' ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-2">
                      <span className="text-[22px] font-semibold text-stone-900">{energyInsights.largest_usage_change.energy_source}</span>
                      <span className={`num text-[15px] font-medium ${energyInsights.largest_usage_change.change_percent > 0 ? 'text-teal-800' : 'text-stone-600'}`}>
                        {fmtPct(energyInsights.largest_usage_change.change_percent)}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 leading-relaxed mt-1">최근 12개월과 이전 12개월의 사용량 증감률 절댓값 기준</p>
                    {energyInsights.largest_usage_change.new_usage?.length > 0 && (
                      <p className="text-[11px] text-stone-500 mt-1">신규 사용 항목({energyInsights.largest_usage_change.new_usage.join(', ')})은 증감률 순위에서 제외했습니다.</p>
                    )}
                  </>
                ) : (
                  <p className="text-[12px] text-stone-500 mt-2">{energyInsights?.largest_usage_change?.reason || '최근 24개월 사용량 데이터가 필요합니다.'}</p>
                )}
              </section>
              
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default Analysis;
