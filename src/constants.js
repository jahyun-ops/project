// ==================================================
// 화면 전체에서 쓰는 상수와 포맷 함수
// ==================================================

// 에너지원: CSV 열 이름(csv) ↔ API 필드 이름(key)  (API 명세서 3.2, 3.3 기준)
export const ENERGY_SOURCES = [
  { key: 'city_gas', csv: '도시가스', label: '도시가스' },
  { key: 'electricity', csv: '전력', label: '전력' },
  { key: 'gasoline', csv: '휘발유', label: '휘발유' },
  { key: 'diesel', csv: '경유', label: '경유' },
  { key: 'heat', csv: '열', label: '열' },
];

// 예측에 필요한 과거 이력 (기준월 포함 최근 12개월 연속)
export const HISTORY_MONTHS = 12;
export const FORECAST_HORIZON = 3;

// 기업 등록 - 지역 (17개 광역시·도)
export const REGIONS = [
  '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시',
  '대전광역시', '울산광역시', '세종특별자치시', '경기도', '강원특별자치도',
  '충청북도', '충청남도', '전북특별자치도', '전라남도', '경상북도',
  '경상남도', '제주특별자치도',
];

// 기업 등록 - 업종 (한국표준산업분류 대분류)
export const INDUSTRIES = [
  { code: 'A', name: '농업, 임업 및 어업' },
  { code: 'B', name: '광업' },
  { code: 'C', name: '제조업' },
  { code: 'D', name: '전기, 가스, 증기 및 공기 조절 공급업' },
  { code: 'E', name: '수도, 하수 및 폐기물 처리, 원료 재생업' },
  { code: 'F', name: '건설업' },
  { code: 'G', name: '도매 및 소매업' },
  { code: 'H', name: '운수 및 창고업' },
  { code: 'I', name: '숙박 및 음식점업' },
  { code: 'J', name: '정보통신업' },
  { code: 'K', name: '금융 및 보험업' },
  { code: 'L', name: '부동산업' },
  { code: 'M', name: '전문, 과학 및 기술 서비스업' },
  { code: 'N', name: '사업시설 관리, 사업 지원 및 임대 서비스업' },
  { code: 'O', name: '공공 행정, 국방 및 사회보장 행정' },
  { code: 'P', name: '교육 서비스업' },
  { code: 'Q', name: '보건업 및 사회복지 서비스업' },
  { code: 'R', name: '예술, 스포츠 및 여가관련 서비스업' },
  { code: 'S', name: '협회 및 단체, 수리 및 기타 개인 서비스업' },
];

// 미래 기상 처리 방식 표시 이름
export const WEATHER_METHOD_LABELS = {
  historical_monthly_average: '관측소별 과거 동월 평균',
};

// ---------- 날짜(YYYY-MM) 계산 ----------
export const ymToIndex = (ym) => {
  const [y, m] = String(ym).split('-').map(Number);
  return y * 12 + (m - 1);
};
export const indexToYm = (i) =>
  `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
export const addMonths = (ym, n) => indexToYm(ymToIndex(ym) + n);
export const makeYm = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

// 2024-01 → 24.01 (차트 축용)
export const shortYm = (ym) => (ym ? `${String(ym).slice(2, 4)}.${String(ym).slice(5, 7)}` : '');
// 2024-01 → 2024년 1월
export const longYm = (ym) => (ym ? `${String(ym).slice(0, 4)}년 ${Number(String(ym).slice(5, 7))}월` : '');

// 숫자 표시
export const fmtNum = (v, digits = 1) =>
  v === null || v === undefined || v === '' || isNaN(Number(v))
    ? '—'
    : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits });

export const fmtPct = (v) =>
  v === null || v === undefined || !isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

export const todayLabel = (date = new Date()) =>
  `${date.getFullYear()}. ${String(date.getMonth() + 1).padStart(2, '0')}. ${String(date.getDate()).padStart(2, '0')}`;
