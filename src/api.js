// ==================================================
// 백엔드 API 연결 (API 명세서 기준)
//
// ▶ 백엔드 연동할 때는 이 파일만 보면 됩니다.
//   1. USE_MOCK 을 false 로 바꾸기
//   2. API_BASE 주소 확인
//   3. 응답 형식이 다르면 아래 함수들의 normalize 부분만 수정
// ==================================================
import { ApiError } from './apiError';
import * as mock from './mockApi';

// true  : 백엔드 없이 예시 데이터로 화면 확인 (src/mockApi.js)
// false : 실제 백엔드 서버에 요청
export const USE_MOCK = true;

export const API_BASE = 'http://localhost:8000';
const V1 = `${API_BASE}/api/v1`;

export { ApiError };

// ---------- 공통 요청 함수 ----------
async function request(url, { method = 'GET', json, form, query } = {}) {
  const q = query ? `?${new URLSearchParams(query).toString()}` : '';
  let res;
  try {
    res = await fetch(url + q, {
      method,
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(json) : form,
    });
  } catch (e) {
    throw ApiError.network();
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = text;
  }

  if (!res.ok) throw ApiError.fromResponse(res.status, data);
  return data;
}

// 배열로 오든 { items: [...] } 로 오든 배열로 맞춤
const toList = (data) => (Array.isArray(data) ? data : (data && data.items) || []);

// ---------- 실제 API ----------
const real = {
  // GET /health
  health: () => request(`${API_BASE}/health`),

  // GET /api/v1/weather-stations
  getStations: async () =>
    toList(await request(`${V1}/weather-stations`)).map((s) => ({
      station_id: String(s.station_id ?? s.id),
      name: s.name ?? s.station_name ?? String(s.station_id),
    })),

  // GET /api/v1/companies
  getCompanies: async () => toList(await request(`${V1}/companies`)),

  // POST /api/v1/companies
  createCompany: (body) => request(`${V1}/companies`, { method: 'POST', json: body }),

  // POST /api/v1/companies/{id}/usage/upload  (multipart/form-data, 필드 이름: file)
  uploadUsage: (companyId, file) => {
    const form = new FormData();
    form.append('file', file);
    return request(`${V1}/companies/${companyId}/usage/upload`, { method: 'POST', form });
  },

  // GET /api/v1/companies/{id}/usage
  getUsage: async (companyId) => toList(await request(`${V1}/companies/${companyId}/usage`)),

  // GET /api/v1/companies/{id}/forecast-readiness?base_month=YYYY-MM
  getReadiness: (companyId, baseMonth) =>
    request(`${V1}/companies/${companyId}/forecast-readiness`, { query: { base_month: baseMonth } }),

  // POST /api/v1/companies/{id}/forecasts
  createForecast: (companyId, baseMonth) =>
    request(`${V1}/companies/${companyId}/forecasts`, { method: 'POST', json: { base_month: baseMonth } }),

  // GET /api/v1/companies/{id}/forecasts/{forecast_id}
  getForecast: (companyId, forecastId) => request(`${V1}/companies/${companyId}/forecasts/${forecastId}`),

  // ※ 명세서에 아직 없음 (프론트 제안안 — API_연동_메모.md 참고)
  // POST /api/v1/companies/{id}/forecasts/{forecast_id}/report
  createReport: (companyId, forecastId) =>
    request(`${V1}/companies/${companyId}/forecasts/${forecastId}/report`, { method: 'POST' }),
};

export const api = USE_MOCK ? mock : real;
// 로컬 개발: 8000번 FastAPI / 배포: 같은 도메인 역방향 프록시 사용.
export const API_BASE =
  typeof window !== 'undefined' && window.__ECO_API_BASE__
    ? window.__ECO_API_BASE__
    : typeof window !== 'undefined' && ['localhost','127.0.0.1'].includes(window.location.hostname)
      ? 'http://127.0.0.1:8000'
      : '';
