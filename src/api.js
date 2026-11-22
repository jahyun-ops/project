// 로컬 개발: 8000번 FastAPI / 배포: 같은 도메인 역방향 프록시 사용.
export const API_BASE =
  typeof window !== 'undefined' && window.__ECO_API_BASE__
    ? window.__ECO_API_BASE__
    : typeof window !== 'undefined' && ['localhost','127.0.0.1'].includes(window.location.hostname)
      ? 'http://127.0.0.1:8000'
      : '';
