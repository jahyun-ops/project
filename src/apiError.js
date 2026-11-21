// API 오류를 한 가지 형태로 통일 (명세서 4. 공통 오류 응답 기준)
//   { error: { code, message, details } }
// FastAPI 기본 422 형식 { detail: [...] } 도 함께 처리

const STATUS_MESSAGES = {
  400: '요청한 데이터에 문제가 있습니다.',
  404: '기업이나 예측 결과를 찾을 수 없습니다.',
  409: '기존 데이터와 중복됩니다.',
  422: '필수값이 없거나 입력 형식이 올바르지 않습니다.',
  500: '서버 내부 오류가 발생했습니다.',
  503: '모델 또는 배출계수를 사용할 수 없습니다.',
};

export class ApiError extends Error {
  constructor({ status = 0, code = 'UNKNOWN', message, details = null }) {
    super(message || STATUS_MESSAGES[status] || '알 수 없는 오류가 발생했습니다.');
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static fromResponse(status, data) {
    if (data && data.error) {
      return new ApiError({
        status,
        code: data.error.code,
        message: data.error.message,
        details: data.error.details,
      });
    }
    if (data && data.detail) {
      const message = Array.isArray(data.detail)
        ? data.detail
            .map((d) => `${(d.loc || []).filter((x) => x !== 'body').join('.')}: ${d.msg}`)
            .join(' / ')
        : String(data.detail);
      return new ApiError({ status, code: 'VALIDATION_ERROR', message });
    }
    return new ApiError({ status, code: `HTTP_${status}` });
  }

  static network() {
    return new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: '서버에 연결할 수 없습니다. 백엔드 서버가 켜져 있는지 확인해 주세요.',
    });
  }
}
