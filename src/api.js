// EcoDB FastAPI 연동. 최신 프론트에서 사용하던 api.* 인터페이스를 유지합니다.
import { ApiError } from './apiError';
import * as mock from './mockApi';

// 실제 서비스에서 가짜 데이터가 나오지 않도록 기본값 false
export const USE_MOCK = false;
export const API_BASE = (process.env.REACT_APP_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
export { ApiError };

async function request(path, { method = 'GET', form } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method, body: form });
  } catch (_) {
    throw ApiError.network();
  }
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = raw; }
  if (!response.ok) throw ApiError.fromResponse(response.status, data);
  return data;
}

const formatForecast = (data) => ({
  forecast_id: data.run_id,
  run_id: data.run_id,
  company_id: data.company_id,
  base_month: data.base_month,
  model: { name: data.model_name || 'XGBoost Recursive', version: data.model_version },
  weather: { station_id: data.station_id, method: data.weather_method },
  emission_unit: null,
  predictions: (data.predictions || []).map(p => ({
    horizon: Number(p.horizon),
    target_month: String(p.target_month).slice(0, 7),
    predicted_emission: Number(p.predicted_emission),
  })),
});

// 실제 백엔드는 기업등록+업로드+예측을 POST /upload-usage 한 번에 처리합니다.
// 사용자가 입력한 업종 코드는 현재 DB에서 별도로 보관하지 않습니다.
const real = {
  health: () => request('/'),
  getStations: async () => {
    const data = await request('/stations');
    // weather_monthly에 실제로 저장된 관측소만 지역 목록에 사용합니다.
    // 평균을 계산하기 어려운 12개월 미만 관측소는 선택지에서 제외합니다.
    return (data.stations || []).map(s => ({
      station_id: Number(s.station_id ?? s.id),
      station_name: String(s.station_name ?? s.name ?? '').trim(),
      months: Number(s.months ?? 0),
    })).filter(s => Number.isInteger(s.station_id) && s.station_id > 0 &&
                    s.station_name && s.months >= 12)
      .sort((a, b) => a.station_name.localeCompare(b.station_name, 'ko-KR'));
  },
  getCompanies: async () => request('/api/companies'),
  getStationForRegion: async (region) =>
    request(`/api/stations/resolve?region=${encodeURIComponent(region)}`),
  uploadAndPredict: async (form, file, onStage) => {
    const body = new FormData();
    const tempId = `eco_${Date.now()}`;
    body.append('company_id', tempId);
    body.append('company_name', form.company_name.trim());
    body.append('industry_code', form.industry_code || '');
    body.append('region', form.region.trim());
    body.append('file', file);
    if (onStage) onStage('upload');
    const data = await request('/upload-usage', { method: 'POST', form: body });
    if (!data.ready || !data.forecast) {
      throw new ApiError({
        status: 422,
        code: 'INSUFFICIENT_HISTORY',
        message: '업로드는 되었지만 예측에 필요한 연속 12개월 데이터가 부족합니다.',
        details: { missing_months: data.requirements?.missing_months || [] },
      });
    }
    if (onStage) onStage('forecast');
    return {
      company: {
        company_id: data.company_id,
        company_name: form.company_name.trim(),
        industry_code: form.industry_code,
        region: data.region || form.region,
        station_id: String(data.station_id),
        station_name: data.station_name || null,
      },
      forecast: formatForecast(data.forecast),
    };
  },
  // 과거 배출량은 DB에 저장된 전체 월별 이력을 읽습니다.
  getUsage: async (companyId) => {
    const data = await request(`/api/analysis/history/${encodeURIComponent(companyId)}`);
    return data.map(d => ({
      year_month: `${d.target_year}-${String(d.target_month).padStart(2, '0')}`,
      energy: {},
      emission: { value: Number(d.total_emission), unit: null, status: 'actual' },
      is_anomaly: Boolean(d.is_anomaly),
    }));
  },
  getComparison: (companyId) => request(`/api/analysis/comparison/${encodeURIComponent(companyId)}`),
  getTopFeature: (companyId) => request(`/api/analysis/top-feature/${encodeURIComponent(companyId)}`),
  getEnergyInsights: (companyId) => request(`/api/analysis/energy-insights/${encodeURIComponent(companyId)}`),
  createReport: async (companyId) => {
    const result = await request(`/api/report/${encodeURIComponent(companyId)}`);
    const top = result.top_feature;
    const targets = top?.top_feature_name ? [{
      title: '모델의 주요 입력 변수',
      description: `${top.top_feature_name} (전체 모델 변수 중요도 ${top.top_feature_importance ?? '미확인'}%). 기업별 배출 원인이나 에너지원별 배출 비중은 아닙니다.`,
    }] : [];
    const titles = ['사용량 기록 및 점검', '에너지원별 변화 확인', '실측과 예측 비교'];
    return {
      report_id: `run-${result.company_id}-${result.base_month}`,
      forecast_id: null,
      generated_at: new Date().toISOString(),
      summary: result.summary,
      targets,
      action_plan: (result.recommendations || []).map((description, i) => ({
        month: result.predictions?.[i]?.target_month,
        title: titles[i] || `관리 항목 ${i+1}`,
        description,
      })),
      limitations: result.limitations,
      weather_method: result.weather_method,
    };
  },
};

// 목업 모드는 원래 프론트가 기대하던 4단계 API를 이어서 호출
const mockFacade = {
  ...mock,
  getStations: async () => (await mock.getStations()).map(s => ({
    station_id: Number(s.station_id), station_name: s.name, months: 24,
  })).sort((a, b) => a.station_name.localeCompare(b.station_name, 'ko-KR')),
  getStationForRegion: async (region) => {
    const stations = await mockFacade.getStations();
    const match = stations.find(s => s.station_name === region);
    if (!match) throw new ApiError({ status: 422, message: '목업에 등록된 지역이 아닙니다.' });
    return { region, ...match, selection_method: 'mock_station_name' };
  },
  uploadAndPredict: async (form, file, onStage) => {
    if (onStage) onStage('company');
    const station = await mockFacade.getStationForRegion(form.region);
    const company = await mock.createCompany({ ...form, station_id: String(station.station_id) });
    if (onStage) onStage('upload');
    await mock.uploadUsage(company.company_id, file);
    if (onStage) onStage('readiness');
    const { text } = await import('./csv').then(m => m.readCsvFile(file));
    const parsed = (await import('./csv')).parseUsageCsv(text);
    const ready = await mock.getReadiness(company.company_id, parsed.lastMonth);
    if (!ready.ready) throw new ApiError({ status: 422, message: '최근 12개월 데이터가 부족합니다.' });
    if (onStage) onStage('forecast');
    const forecast = await mock.createForecast(company.company_id, parsed.lastMonth);
    return { company, forecast };
  },
  getComparison: async () => [],
  getTopFeature: async () => ({ top_feature_name: null, top_feature_importance: null }),
  getEnergyInsights: async () => ({ emission_prediction_driver: { status: 'unavailable' }, largest_usage_change: { status: 'unavailable' } }),
};

export const api = USE_MOCK ? mockFacade : real;
