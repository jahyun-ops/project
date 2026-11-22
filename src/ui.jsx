// 여러 화면에서 같이 쓰는 작은 UI 조각
import React from 'react';

export const PageHeader = ({ step, title, desc, right }) => (
  <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-8">
    <div>
      <p className="eyebrow mb-2">{step}</p>
      <h1 className="text-[28px] font-bold tracking-tight text-stone-900">{title}</h1>
      {desc && <p className="text-stone-500 mt-2 text-[15px] max-w-2xl leading-relaxed">{desc}</p>}
    </div>
    {right}
  </div>
);

export const Spinner = ({ light }) => (
  <span className={`spinner ${light ? '!border-stone-400 !border-t-white' : ''}`} />
);

export const ArrowIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7l5 5m0 0l-5 5m5-5H6" />
  </svg>
);

export const CheckIcon = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
  </svg>
);

const DETAIL_LABELS = {
  missing_months: '누락된 월',
  duplicate_months: '중복된 월',
  errors: '오류 내용',
};

// API 오류 표시 (error.message + error.details)
export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  const details = error.details && typeof error.details === 'object' ? error.details : null;

  return (
    <div className="border-l-2 border-orange-700 bg-orange-50 px-4 py-3 text-[13px] text-orange-900">
      <p className="font-medium">{error.message}</p>
      {details &&
        Object.entries(details).map(([key, val]) => (
          <div key={key} className="mt-2">
            <p className="text-[12px] text-orange-800/80 mb-1">{DETAIL_LABELS[key] || key}</p>
            {Array.isArray(val) ? (
              key.endsWith('months') ? (
                <div className="flex flex-wrap gap-1">
                  {val.map((v) => (
                    <span key={v} className="num text-[11.5px] bg-white border border-orange-200 rounded px-1.5 py-0.5">{v}</span>
                  ))}
                </div>
              ) : (
                <ul className="list-disc pl-4 space-y-0.5">
                  {val.map((v, i) => <li key={i}>{typeof v === 'string' ? v : JSON.stringify(v)}</li>)}
                </ul>
              )
            ) : (
              <p>{typeof val === 'string' ? val : JSON.stringify(val)}</p>
            )}
          </div>
        ))}
      {error.code && error.code !== 'UNKNOWN' && (
        <p className="num text-[11px] text-orange-800/60 mt-2">{error.status ? `${error.status} · ` : ''}{error.code}</p>
      )}
      {onRetry && (
        <button onClick={onRetry} className="mt-3 text-[12.5px] font-medium underline underline-offset-2">
          다시 시도
        </button>
      )}
    </div>
  );
}

export const EmptyState = ({ label, title, desc, action }) => (
  <div className="panel py-20 px-6 text-center animate-fade-in">
    {label && <p className="eyebrow mb-3">{label}</p>}
    <p className="text-[17px] font-semibold text-stone-800">{title}</p>
    {desc && <p className="text-[14px] text-stone-500 mt-2">{desc}</p>}
    {action && <div className="mt-6">{action}</div>}
  </div>
);

export const MockBadge = () => (
  <span className="num text-[10.5px] font-medium uppercase tracking-wider text-orange-700 border border-orange-300 bg-orange-50 rounded px-1.5 py-0.5">
    예시 데이터
  </span>
);
