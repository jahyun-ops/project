// ==================================================
// 예시 데이터 모드 (api.js 의 USE_MOCK = true 일 때 사용)
// 백엔드 없이 화면을 확인하기 위한 가짜 서버입니다.
// 여기 나오는 숫자와 배출계수는 실제 값이 아닙니다.
// ==================================================
import { ApiError } from './apiError';
import { parseUsageCsv, readCsvFile } from './csv';
import {
  ENERGY_SOURCES, HISTORY_MONTHS, FORECAST_HORIZON,
  addMonths, ymToIndex, indexToYm, longYm,
} from './constants';

const wait = (ms = 350) => new Promise((r) => setTimeout(r, ms));

// 화면 확인용 임의 계수 (실제 배출계수 아님)
const MOCK_FACTORS = { city_gas: 0.00216, electricity: 0.000459, gasoline: 0.0022, diesel: 0.0026, heat: 0.0006 };

const STATIONS = [
  { station_id: '108', name: '서울' },
  { station_id: '112', name: '인천' },
  { station_id: '119', name: '수원' },
  { station_id: '105', name: '강릉' },
  { station_id: '133', name: '대전' },
  { station_id: '143', name: '대구' },
  { station_id: '152', name: '울산' },
  { station_id: '156', name: '광주' },
  { station_id: '159', name: '부산' },
  { station_id: '184', name: '제주' },
];

const calcEmission = (energy) =>
  Math.round(ENERGY_SOURCES.reduce((sum, e) => sum + (energy[e.key] || 0) * MOCK_FACTORS[e.key], 0) * 10) / 10;

// 샘플 기업 A: 2023-01 ~ 2024-12 (24개월) 데이터
function seedUsage() {
  const items = [];
  for (let i = 0; i < 24; i++) {
    const ym = indexToYm(ymToIndex('2023-01') + i);
    const m = (i % 12) + 1;
    const winter = Math.max(0, Math.cos(((m - 1) / 12) * 2 * Math.PI)); // 1월 최대
    const summer = Math.max(0, -Math.cos(((m - 1) / 12) * 2 * Math.PI)); // 7월 최대
    const noise = (k) => 1 + Math.sin(i * 1.7 + k) * 0.04;
    const energy = {
      city_gas: Math.round((900 + 2600 * winter) * noise(1)),
      electricity: Math.round((46000 + 9000 * summer + 4000 * winter) * noise(2) * (1 + i * 0.002)),
      gasoline: Math.round(180 * noise(3)),
      diesel: Math.round(320 * noise(4)),
      heat: Math.round((400 + 1500 * winter) * noise(5)),
    };
    items.push({ year_month: ym, energy, emission: { value: calcEmission(energy), unit: null, status: 'calculated' } });
  }
  return items;
}

const db = {
  companies: [
    { company_id: 1, company_name: '샘플 기업 A', industry_code: 'O', region: '부산광역시', station_id: '159' },
    { company_id: 2, company_name: '샘플 기업 B (데이터 없음)', industry_code: 'C', region: '대전광역시', station_id: '133' },
  ],
  usage: { 1: seedUsage(), 2: [] },
  forecasts: {},
  nextCompanyId: 3,
  nextForecastId: 101,
};

const findCompany = (id) => {
  const c = db.companies.find((x) => String(x.company_id) === String(id));
  if (!c) throw new ApiError({ status: 404, code: 'COMPANY_NOT_FOUND', message: '기업을 찾을 수 없습니다.' });
  return c;
};

// ---------- API와 같은 이름의 함수들 ----------
export async function health() {
  await wait(100);
  return { status: 'ok', model_loaded: true };
}

export async function getStations() {
  await wait();
  return STATIONS.map((s) => ({ ...s }));
}

export async function getCompanies() {
  await wait();
  return db.companies.map((c) => ({ ...c }));
}

export async function createCompany(body) {
  await wait();
  const missing = ['company_name', 'industry_code', 'region', 'station_id'].filter((k) => !String(body[k] || '').trim());
  if (missing.length) {
    throw new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: `필수값이 없습니다: ${missing.join(', ')}` });
  }
  if (db.companies.some((c) => c.company_name === body.company_name.trim())) {
    throw new ApiError({ status: 409, code: 'DUPLICATE_COMPANY', message: '이미 등록된 기업명입니다.' });
  }
  const company = { company_id: db.nextCompanyId++, ...body, company_name: body.company_name.trim() };
  db.companies.push(company);
  db.usage[company.company_id] = [];
  return { ...company };
}

export async function uploadUsage(companyId, file) {
  await wait(700);
  findCompany(companyId);
  const { text } = await readCsvFile(file);
  const parsed = parseUsageCsv(text);
  if (parsed.errors.length) {
    throw new ApiError({ status: 400, code: 'INVALID_CSV', message: 'CSV 형식 오류가 있습니다.', details: { errors: parsed.errors } });
  }
  const list = db.usage[companyId];
  const existing = new Set(list.map((r) => r.year_month));
  const dup = parsed.rows.filter((r) => existing.has(r.ym)).map((r) => r.ym);
  if (dup.length) {
    throw new ApiError({
      status: 409,
      code: 'DUPLICATE_MONTHS',
      message: '이미 저장된 월의 데이터가 포함되어 있습니다.',
      details: { duplicate_months: dup },
    });
  }
  parsed.rows.forEach((r) =>
    list.push({ year_month: r.ym, energy: r.energy, emission: { value: calcEmission(r.energy), unit: null, status: 'calculated' } })
  );
  list.sort((a, b) => ymToIndex(a.year_month) - ymToIndex(b.year_month));
  return {
    company_id: Number(companyId),
    total_rows: parsed.rows.length,
    inserted_rows: parsed.rows.length,
    emission_calculation_status: 'completed',
  };
}

export async function getUsage(companyId) {
  await wait();
  findCompany(companyId);
  return db.usage[companyId].map((r) => ({ ...r }));
}

function missingFor(companyId, baseMonth) {
  const have = new Set(db.usage[companyId].map((r) => r.year_month));
  const missing = [];
  for (let k = HISTORY_MONTHS - 1; k >= 0; k--) {
    const ym = addMonths(baseMonth, -k);
    if (!have.has(ym)) missing.push(ym);
  }
  return missing;
}

export async function getReadiness(companyId, baseMonth) {
  await wait(300);
  findCompany(companyId);
  const missing = missingFor(companyId, baseMonth);
  return {
    company_id: Number(companyId),
    base_month: baseMonth,
    ready: missing.length === 0,
    issues: missing.length
      ? [{
          code: 'INSUFFICIENT_HISTORY',
          message: `${longYm(baseMonth)} 기준 최근 ${HISTORY_MONTHS}개월 중 ${missing.length}개월의 데이터가 없습니다.`,
          missing_months: missing,
        }]
      : [],
  };
}

export async function createForecast(companyId, baseMonth) {
  await wait(1100);
  const company = findCompany(companyId);
  const missing = missingFor(companyId, baseMonth);
  if (missing.length) {
    throw new ApiError({
      status: 400,
      code: 'INSUFFICIENT_HISTORY',
      message: '예측에 필요한 과거 데이터가 부족합니다.',
      details: { missing_months: missing },
    });
  }

  const byYm = Object.fromEntries(db.usage[companyId].map((r) => [r.year_month, r.emission.value]));
  // 최근 3개월이 전년 같은 기간보다 얼마나 늘었는지를 전년 동월 값에 곱하는 단순 계산 (화면 확인용)
  const recent = [0, 1, 2].map((k) => byYm[addMonths(baseMonth, -k)]);
  const lastYear = [0, 1, 2].map((k) => byYm[addMonths(baseMonth, -12 - k)]);
  const ratio = lastYear.every(Boolean)
    ? recent.reduce((a, b) => a + b, 0) / lastYear.reduce((a, b) => a + b, 0)
    : 1;

  const predictions = [];
  for (let h = 1; h <= FORECAST_HORIZON; h++) {
    const target = addMonths(baseMonth, h);
    const ref = byYm[addMonths(target, -12)] ?? recent[0];
    predictions.push({ horizon: h, target_month: target, predicted_emission: Math.round(ref * ratio * 10) / 10 });
  }

  const forecast = {
    forecast_id: db.nextForecastId++,
    company_id: Number(companyId),
    base_month: baseMonth,
    model: { name: 'XGBoost Recursive', version: 'xgb-recursive-v1' },
    weather: { station_id: company.station_id, method: 'historical_monthly_average' },
    emission_unit: null,
    predictions,
  };
  db.forecasts[forecast.forecast_id] = forecast;
  return forecast;
}

export async function getForecast(companyId, forecastId) {
  await wait();
  const f = db.forecasts[forecastId];
  if (!f || String(f.company_id) !== String(companyId)) {
    throw new ApiError({ status: 404, code: 'FORECAST_NOT_FOUND', message: '예측 결과를 찾을 수 없습니다.' });
  }
  return f;
}

// 명세서에 없는 리포트 API의 프론트 제안 형식 (API_연동_메모.md 참고)
export async function createReport(companyId, forecastId) {
  await wait(1800);
  const f = await getForecast(companyId, forecastId);
  const usage = db.usage[companyId];
  const base = usage.find((r) => r.year_month === f.base_month);
  const avg = f.predictions.reduce((s, p) => s + p.predicted_emission, 0) / f.predictions.length;
  const change = base ? ((avg - base.emission.value) / base.emission.value) * 100 : 0;

  // 최근 12개월 에너지원별 배출 비중
  const recent = usage.slice(-12);
  const shares = ENERGY_SOURCES.map((e) => ({
    ...e,
    amount: recent.reduce((s, r) => s + (r.energy[e.key] || 0) * MOCK_FACTORS[e.key], 0),
  }));
  const total = shares.reduce((s, x) => s + x.amount, 0) || 1;
  const top = shares.sort((a, b) => b.amount - a.amount).slice(0, 2);

  return {
    report_id: `r-${forecastId}`,
    forecast_id: f.forecast_id,
    generated_at: new Date().toISOString(),
    summary:
      `${longYm(f.base_month)} 기준으로 향후 3개월 평균 배출량은 기준월 대비 약 ${Math.abs(change).toFixed(1)}% ` +
      `${change >= 0 ? '증가' : '감소'}할 것으로 예측됩니다. 최근 12개월 배출량의 대부분은 ` +
      `${top[0].label}과(와) ${top[1].label} 사용에서 발생하고 있어, 두 에너지원의 관리가 저감 효과가 가장 큽니다.`,
    targets: top.map((t, i) => ({
      energy: t.key,
      title: t.label,
      share: Math.round((t.amount / total) * 1000) / 10,
      description:
        i === 0
          ? '피크 시간대 부하를 분산하고 고효율 설비로 교체하는 방안을 우선 검토합니다.'
          : '계절별 사용 패턴을 점검하고 설정 온도와 가동 시간을 조정합니다.',
    })),
    action_plan: f.predictions.map((p, i) => ({
      month: p.target_month,
      title: ['사용량 모니터링 강화', '설비 운영 최적화', '저감 효과 점검'][i],
      description: [
        '에너지원별 월간 사용량을 주 단위로 점검하고 이상 증가 시 원인을 확인합니다.',
        '냉난방·조명 설비의 가동 스케줄을 조정하고 노후 설비 점검을 진행합니다.',
        '예측 대비 실제 배출량을 비교해 조치 효과를 확인하고 다음 분기 계획에 반영합니다.',
      ][i],
    })),
  };
}
