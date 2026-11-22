import React, { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { readCsvFile, parseUsageCsv, toUtf8File, downloadTemplate, REQUIRED_HEADERS } from './csv';
import {
  ENERGY_SOURCES, HISTORY_MONTHS, FORECAST_HORIZON, INDUSTRIES, REGIONS,
  addMonths, fmtNum, longYm, shortYm,
} from './constants';
import { PageHeader, Spinner, ArrowIcon, CheckIcon, ErrorNote } from './ui';

const inputCls =
  'w-full px-3.5 py-2.5 rounded border border-stone-300 bg-white text-[14.5px] text-stone-900 outline-none ' +
  'transition-colors hover:border-stone-400 focus:border-teal-800 focus:ring-2 focus:ring-teal-800/10 ' +
  'disabled:bg-stone-50 disabled:text-stone-500';

const SelectBox = ({ children, ...props }) => (
  <div className="relative">
    <select {...props} className={`${inputCls} appearance-none pr-9`}>{children}</select>
    <svg className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
    </svg>
  </div>
);

const Field = ({ label, hint, htmlFor, children }) => (
  <div>
    <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-stone-700 mb-1.5">{label}</label>
    {children}
    {hint && <p className="text-[12px] text-stone-400 mt-1.5">{hint}</p>}
  </div>
);

const SectionTitle = ({ no, title, desc, right }) => (
  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
    <div>
      <p className="eyebrow mb-1.5">{no}</p>
      <h2 className="text-[17px] font-semibold text-stone-900 tracking-tight">{title}</h2>
      {desc && <p className="text-[13px] text-stone-500 mt-1">{desc}</p>}
    </div>
    {right}
  </div>
);

const EMPTY_FORM = { company_name: '', industry_code: '', region: '', station_id: '' };

// 예측 실행 시 내부적으로 진행되는 API 순서
const RUN_STEPS = [
  { key: 'company', label: '기업 등록' },
  { key: 'upload', label: '사용량 업로드' },
  { key: 'readiness', label: '예측 가능 여부 확인' },
  { key: 'forecast', label: '배출량 예측' },
];

function Dashboard({ company, forecast, onCompanyChange, onForecast, onGoTo }) {
  const [stations, setStations] = useState([]);
  const [stationError, setStationError] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [csv, setCsv] = useState(null); // { fileName, encoding, text, parsed, readError }
  const [dragOver, setDragOver] = useState(false);

  // 실행 상태
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(null);        // 지금 진행 중인 단계 key
  const [doneStages, setDoneStages] = useState([]); // 끝난 단계 key 목록
  const [runError, setRunError] = useState(null);
  // 중간에 실패한 뒤 다시 실행할 때 기업을 중복 등록하지 않기 위해 기억
  const [created, setCreated] = useState(null);     // { formKey, company }
  const [uploadedKey, setUploadedKey] = useState(null);

  const loadStations = () => {
    setStationError(null);
    api.getStations().then(setStations).catch(setStationError);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadStations, []);

  const handleFile = async (file) => {
    if (!file) return;
    setRunError(null);
    if (!/\.csv$/i.test(file.name)) {
      setCsv({ fileName: file.name, readError: 'CSV 파일(.csv)만 올릴 수 있습니다.' });
      return;
    }
    try {
      const { text, encoding } = await readCsvFile(file);
      setCsv({ fileName: file.name, encoding, text, parsed: parseUsageCsv(text) });
    } catch (e) {
      setCsv({ fileName: file.name, readError: '파일을 읽지 못했습니다.' });
    }
  };

  // ---------- 입력 확인 ----------
  const parsed = csv && csv.parsed;
  const baseMonth = parsed && parsed.lastMonth; // 기준월 = CSV의 가장 최근 월
  const missingFields = [
    ['company_name', '기업명'], ['industry_code', '업종'], ['region', '지역'], ['station_id', '기상관측소'],
  ].filter(([k]) => !String(form[k]).trim()).map(([, label]) => label);
  const csvOk = parsed && !parsed.errors.length && parsed.rows.length > 0;
  const historyOk = csvOk && parsed.recentStreak >= HISTORY_MONTHS;
  const canRun = !running && !missingFields.length && historyOk;

  const checklist = [
    { ok: !missingFields.length, label: missingFields.length ? `기업 정보 입력 (${missingFields.join(', ')})` : '기업 정보 입력' },
    { ok: !!csvOk, label: 'CSV 파일 형식 확인' },
    {
      ok: !!historyOk,
      label: csvOk && !historyOk
        ? `최근 ${HISTORY_MONTHS}개월 연속 데이터 (현재 ${parsed.recentStreak}개월)`
        : `최근 ${HISTORY_MONTHS}개월 연속 데이터`,
    },
  ];

  // ---------- 예측 실행: 기업 등록 → 업로드 → 확인 → 예측 → 분석 페이지 ----------
  const handleRun = async () => {
    const formKey = JSON.stringify({ ...form, company_name: form.company_name.trim() });
    const fileKey = `${formKey}|${csv.fileName}|${csv.text.length}`;
    setRunning(true);
    setRunError(null);
    setDoneStages([]);
    const done = [];
    const mark = (k) => { done.push(k); setDoneStages([...done]); };

    try {
      // 1) 기업 등록 (같은 입력으로 이미 등록했으면 재사용)
      setStage('company');
      let c = created && created.formKey === formKey ? created.company : null;
      if (!c) {
        c = await api.createCompany(JSON.parse(formKey));
        setCreated({ formKey, company: c });
      }
      mark('company');

      // 2) 사용량 업로드 (같은 파일을 이미 올렸으면 건너뜀)
      setStage('upload');
      if (uploadedKey !== fileKey) {
        await api.uploadUsage(c.company_id, toUtf8File(csv.text, csv.fileName));
        setUploadedKey(fileKey);
      }
      mark('upload');

      // 3) 예측 가능 여부 확인
      setStage('readiness');
      const ready = await api.getReadiness(c.company_id, baseMonth);
      if (!ready.ready) {
        const issues = ready.issues || [];
        const missing = issues.flatMap((i) => (typeof i === 'object' && i.missing_months) || []);
        throw new ApiError({
          status: 400,
          code: 'NOT_READY',
          message: issues.map((i) => (typeof i === 'string' ? i : i.message)).filter(Boolean).join(' ')
            || '예측에 필요한 데이터가 부족합니다.',
          details: missing.length ? { missing_months: missing } : null,
        });
      setIsUploading(true);
      
      const response = await fetch('http://127.0.0.1:8000/upload-usage', { //포트번호 8000번 주소 일치 처리
        method: 'POST',
        body: formData 
      });

      if (!response.ok) throw new Error("서버 응답 에러");

      const result = await response.json();
      alert(`업로드 성공: ${result.message}`);
      setActualData(result.data); 
      setSelectedFile(null);

      //업로드 성공 시 App.js로 companyId 전달
      if (onUploadSuccess) {
        if (result.ready) {
          onUploadSuccess(result.company_id);
        }
      }
      mark('readiness');

      // 4) 예측
      setStage('forecast');
      const f = await api.createForecast(c.company_id, baseMonth);
      mark('forecast');

      // 완료 → 분석 페이지로 이동
      onCompanyChange(c);
      onForecast(f);
      setForm(EMPTY_FORM);
      setCsv(null);
      setCreated(null);
      setUploadedKey(null);
      onGoTo('analysis');
    } catch (e) {
      setRunError(e);
      setRunning(false);
    }
  };

  const lockInputs = running;

  return (
    <div className="animate-fade-in pb-12">
      <PageHeader
        step="Step 01"
        title="데이터 입력 및 예측"
        desc={`새 기업의 정보와 월별 에너지 사용량을 입력하면, 가장 최근 달을 기준으로 향후 ${FORECAST_HORIZON}개월의 온실가스 배출량을 예측합니다.`}
      />

      {/* 이전 예측이 있으면 바로가기 */}
      {company && forecast && !running && (
        <div className="max-w-4xl mb-4 flex flex-wrap items-center justify-between gap-3 border border-stone-200 bg-white rounded-md px-5 py-3 text-[13px]">
          <span className="text-stone-600">
            최근 예측 · <span className="font-medium text-stone-900">{company.company_name}</span>
            <span className="num text-stone-400 ml-2">기준월 {forecast.base_month}</span>
          </span>
          <button onClick={() => onGoTo('analysis')} className="text-stone-700 hover:text-stone-900 underline underline-offset-2">
            분석 결과 보기
          </button>
        </div>
      )}

      <div className="panel max-w-4xl">

        {/* ============ A. 기업 정보 ============ */}
        <div className="px-6 sm:px-8 pt-7 pb-8">
          <SectionTitle no="A" title="기업 정보" desc="예측할 새 기업을 등록합니다." />

          {stationError && <div className="mb-5"><ErrorNote error={stationError} onRetry={loadStations} /></div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Field label="기업명" htmlFor="company_name">
              <input
                id="company_name"
                className={inputCls}
                value={form.company_name}
                disabled={lockInputs}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                placeholder="예: 한국가스기술공사"
              />
            </Field>
            <Field label="업종" htmlFor="industry_code" hint="한국표준산업분류 대분류">
              <SelectBox id="industry_code" value={form.industry_code} disabled={lockInputs} onChange={(e) => setForm({ ...form, industry_code: e.target.value })}>
                <option value="">선택</option>
                {INDUSTRIES.map((i) => <option key={i.code} value={i.code}>{i.code} · {i.name}</option>)}
              </SelectBox>
            </Field>
            <Field label="지역" htmlFor="region">
              <SelectBox id="region" value={form.region} disabled={lockInputs} onChange={(e) => setForm({ ...form, region: e.target.value })}>
                <option value="">선택</option>
                {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </SelectBox>
            </Field>
            <Field label="기상관측소" htmlFor="station_id" hint="미래 기상값(과거 동월 평균) 계산에 사용됩니다">
              <SelectBox id="station_id" value={form.station_id} disabled={lockInputs} onChange={(e) => setForm({ ...form, station_id: e.target.value })}>
                <option value="">선택</option>
                {stations.map((s) => <option key={s.station_id} value={s.station_id}>{s.name} ({s.station_id})</option>)}
              </SelectBox>
            </Field>
          </div>
        </div>

        {/* ============ B. 에너지 사용량 CSV ============ */}
        <div className="px-6 sm:px-8 pt-7 pb-8 border-t border-stone-200">
          <SectionTitle
            no="B"
            title="월별 에너지 사용량"
            desc={`가장 최근 달을 포함해 ${HISTORY_MONTHS}개월 이상 연속된 사용량이 필요합니다.`}
            right={<button onClick={downloadTemplate} className="btn-ghost shrink-0">CSV 양식 받기</button>}
          />

          {!csv && (
            <>
              <label
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]); }}
                className={`block cursor-pointer rounded border border-dashed px-6 py-9 text-center transition-colors ${
                  dragOver ? 'border-teal-800 bg-teal-50/50' : 'border-stone-300 hover:border-stone-500 bg-[#fbfaf8]'
                }`}
              >
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = ''; }} />
                <p className="text-[14.5px] text-stone-800 font-medium">CSV 파일을 끌어다 놓거나 클릭해서 선택</p>
                <p className="text-[12.5px] text-stone-500 mt-1.5">엑셀에서 저장한 CSV도 올릴 수 있습니다</p>
              </label>
              <div className="flex flex-wrap items-center gap-1.5 mt-4">
                <span className="text-[12px] text-stone-500 mr-1">필수 열</span>
                {REQUIRED_HEADERS.map((h) => (
                  <span key={h} className="text-[12px] text-stone-700 bg-white border border-stone-200 rounded px-1.5 py-0.5">{h}</span>
                ))}
              </div>
            </>
          )}

          {csv && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-stone-900 truncate">{csv.fileName}</p>
                  {parsed && (
                    <p className="num text-[12px] text-stone-500 mt-0.5">
                      {parsed.rows.length}개월
                      {parsed.firstMonth && ` · ${parsed.firstMonth} ~ ${parsed.lastMonth}`}
                      {` · ${csv.encoding}`}
                    </p>
                  )}
                </div>
                <button onClick={() => { setCsv(null); setRunError(null); }} disabled={running} className="btn-ghost">다른 파일 선택</button>
              </div>

              {csv.readError && <ErrorNote error={{ message: csv.readError }} />}

              {parsed && parsed.errors.length > 0 && (
                <ErrorNote error={{ message: '파일을 고친 뒤 다시 올려 주세요.', details: { errors: parsed.errors } }} />
              )}

              {parsed && parsed.warnings.length > 0 && (
                <div className="border-l-2 border-stone-400 bg-stone-50 px-4 py-3 text-[13px] text-stone-700 space-y-1">
                  {parsed.warnings
                    .filter((w) => !w.startsWith('예측하려면'))
                    .map((w) => <p key={w}>{w}</p>)}
                  {csvOk && !historyOk && (
                    <p className="text-orange-800">
                      가장 최근 달({parsed.lastMonth})부터 거꾸로 {parsed.recentStreak}개월만 연속입니다.
                      예측하려면 {HISTORY_MONTHS}개월 이상 연속이어야 합니다.
                    </p>
                  )}
                  {csv.encoding === 'CP949' && <p>엑셀(CP949) 형식 파일이라 UTF-8로 변환해서 보냅니다.</p>}
                </div>
              )}

              {parsed && parsed.rows.length > 0 && (
                <div className="border border-stone-200 rounded max-h-64 overflow-auto">
                  <table className="w-full text-[12.5px]">
                    <thead className="sticky top-0 bg-stone-50 text-stone-500">
                      <tr>
                        <th className="text-left font-medium px-3 py-2">년월</th>
                        {ENERGY_SOURCES.map((e) => <th key={e.key} className="text-right font-medium px-3 py-2">{e.label}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {[...parsed.rows].reverse().map((r) => (
                        <tr key={r.ym} className={r.ym === baseMonth ? 'bg-teal-50/60' : ''}>
                          <td className="num px-3 py-1.5 text-stone-700">
                            {r.ym}
                            {r.ym === baseMonth && <span className="ml-2 text-[10.5px] text-teal-800">기준월</span>}
                          </td>
                          {ENERGY_SOURCES.map((e) => (
                            <td key={e.key} className="num px-3 py-1.5 text-right text-stone-900">{fmtNum(r.energy[e.key], 2)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ============ C. 예측 실행 ============ */}
        <div className="px-6 sm:px-8 pt-7 pb-8 border-t border-stone-200 bg-[#fbfaf8] rounded-b-md">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 md:items-end">
            <div>
              <p className="eyebrow mb-3">C · 예측 정보</p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div>
                  <p className="text-[12px] text-stone-500 mb-1">기준월 (가장 최근 달)</p>
                  <p className="text-[15px] font-medium text-stone-900">{baseMonth ? longYm(baseMonth) : '—'}</p>
                </div>
                <div>
                  <p className="text-[12px] text-stone-500 mb-1">예측 대상</p>
                  <div className="flex gap-1.5">
                    {[1, 2, 3].map((h) => (
                      <span key={h} className="num text-[13px] text-stone-900 bg-white border border-stone-200 rounded px-2 py-0.5">
                        {baseMonth ? shortYm(addMonths(baseMonth, h)) : `H${h}`}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* 입력 확인 목록 */}
              {!running && (
                <ul className="mt-5 space-y-1.5 text-[13px]">
                  {checklist.map((c) => (
                    <li key={c.label} className={`flex items-center gap-2 ${c.ok ? 'text-stone-700' : 'text-stone-400'}`}>
                      {c.ok
                        ? <CheckIcon className="w-3.5 h-3.5 text-teal-800" />
                        : <span className="w-3.5 h-3.5 rounded-full border border-stone-300 inline-block" />}
                      {c.label}
                    </li>
                  ))}
                </ul>
              )}

              {/* 실행 진행 상황 */}
              {(running || runError) && (
                <ol className="mt-5 space-y-1.5 text-[13px]">
                  {RUN_STEPS.map((s) => {
                    const isDone = doneStages.includes(s.key);
                    const isNow = stage === s.key && !isDone;
                    const failed = isNow && runError;
                    return (
                      <li key={s.key} className={`flex items-center gap-2 ${isDone ? 'text-stone-700' : failed ? 'text-orange-800' : isNow ? 'text-stone-900' : 'text-stone-400'}`}>
                        {isDone ? <CheckIcon className="w-3.5 h-3.5 text-teal-800" />
                          : failed ? <span className="w-3.5 text-center font-bold">!</span>
                          : isNow ? <Spinner />
                          : <span className="w-3.5 h-3.5 rounded-full border border-stone-300 inline-block" />}
                        {s.label}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            <button onClick={handleRun} disabled={!canRun} className="btn-primary !px-7 !py-3.5 justify-center">
              {running && <Spinner light />}
              {running ? '예측 중' : runError ? '다시 실행' : '예측 실행'}
              {!running && <ArrowIcon />}
            </button>
          </div>

          {runError && <div className="mt-5"><ErrorNote error={runError} /></div>}
        </div>
      </div>
    </div>
  );
}

export default Dashboard;
