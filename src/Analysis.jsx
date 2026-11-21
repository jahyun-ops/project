import React, { useEffect, useMemo, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  ReferenceArea, ReferenceLine,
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
  const [usage, setUsage] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const companyId = company ? company.company_id : null;

  const load = () => {
    if (!companyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    api.getUsage(companyId)
      .then(setUsage)
      .catch(setError)
      .finally(() => setIsLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [companyId]);

  // 월 순서로 정렬한 배출량 시계열
  const series = useMemo(
    () =>
      [...usage]
        .sort((a, b) => ymToIndex(a.year_month) - ymToIndex(b.year_month))
        .map((r) => ({
          ym: r.year_month,
          date: shortYm(r.year_month),
          value: r.emission ? r.emission.value : null,
          energy: r.energy || {},
        })),
    [usage]
  );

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

  // --------------------------------------------------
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
        desc={`업로드한 에너지 사용량으로 계산한 월별 배출량입니다.${unit ? ` (단위: ${unit})` : ''}`}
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
              <XAxis dataKey="date" tick={axisTick} axisLine={{ stroke: '#d6d3d1' }} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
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
                <thead>
                  <tr className="text-stone-400 text-left">
                    <th className="font-normal py-2.5">예측 월</th>
                    <th className="font-normal py-2.5">구간</th>
                    <th className="font-normal py-2.5 text-right">예측 배출량{unit ? ` (${unit})` : ''}</th>
                    <th className="font-normal py-2.5 text-right">기준월 대비</th>
                  </tr>
                </thead>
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
    </div>
  );
}

export default Analysis;
