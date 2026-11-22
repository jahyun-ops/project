// ==================================================
// 에너지 사용량 CSV 읽기 + 서버로 보내기 전 사전 검사
// (서버도 같은 내용을 검사하지만, 사용자가 바로 고칠 수 있게 미리 알려줌)
// ==================================================
import { ENERGY_SOURCES, HISTORY_MONTHS, makeYm, ymToIndex, indexToYm } from './constants';

export const REQUIRED_HEADERS = ['년', '월', ...ENERGY_SOURCES.map((e) => e.csv), '총 온실가스 배출량'];
const MAX_LISTED_ERRORS = 15;

// 파일을 글자로 읽기. 엑셀(한글 윈도우)에서 저장한 CP949 파일도 읽을 수 있게 처리
export async function readCsvFile(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  let encoding = 'UTF-8';

  if (text.includes('�')) {
    try {
      text = new TextDecoder('euc-kr').decode(buf);
      encoding = 'CP949';
    } catch (e) {
      // 브라우저가 euc-kr을 지원하지 않으면 UTF-8 결과 그대로 사용
    }
  }

  return { text: text.replace(/^﻿/, ''), encoding };
}

// 따옴표를 고려한 CSV 한 줄 나누기
function splitLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const toNumber = (raw) => {
  const s = String(raw ?? '').replace(/,/g, '').trim();
  if (s === '') return { empty: true };
  const n = Number(s);
  return { value: n, valid: Number.isFinite(n) };
};

// 검사 결과: { rows, errors, warnings, firstMonth, lastMonth, missingMonths, recentStreak }
export function parseUsageCsv(text) {
  const errors = [];
  const warnings = [];
  const result = { rows: [], errors, warnings, firstMonth: null, lastMonth: null, missingMonths: [], recentStreak: 0 };

  const lines = String(text).split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) {
    errors.push('파일이 비어 있습니다.');
    return result;
  }

  const headers = splitLine(lines[0]).map(h => h.replace(/^\uFEFF/, '').trim());
  const names = {
    year: ['년', 'year', 'target_year'], monthNum: ['월', 'month_num', 'target_month'],
    month: ['month', '기준월', 'date', '날짜'],
    emission: ['총 온실가스 배출량', '온실가스배출량', 'emission_value', 'total_emission'],
  };
  const colAny = choices => choices.map(h => headers.indexOf(h)).find(i => i >= 0) ?? -1;
  const yearCol = colAny(names.year);
  const monthNumCol = colAny(names.monthNum);
  const monthCol = colAny(names.month);
  const emissionCol = colAny(names.emission);
  const energyCols = Object.fromEntries(ENERGY_SOURCES.map(src => [src.key, colAny([src.csv, src.key])]));
  const missing = [];
  if ((yearCol < 0 || monthNumCol < 0) && monthCol < 0) missing.push('년·월 또는 month');
  ENERGY_SOURCES.forEach(src => { if (energyCols[src.key] < 0) missing.push(src.csv); });
  if (emissionCol < 0) missing.push('총 온실가스 배출량 (emission_value)');
  if (missing.length) {
    errors.push(`필수 열이 없습니다: ${missing.join(', ')}`);
    errors.push('월별 에너지 사용량 외에 실제 온실가스 배출량 열도 필요합니다.');
    return result;
  }

  if (lines.length === 1) {
    errors.push('데이터 행이 없습니다.');
    return result;
  }

  const seen = new Map();
  let errorCount = 0;
  const addError = (msg) => {
    errorCount++;
    if (errorCount <= MAX_LISTED_ERRORS) errors.push(msg);
  };

  for (let i = 1; i < lines.length; i++) {
    const lineNo = i + 1;
    const cells = splitLine(lines[i]);
    let y, m;
    if (yearCol >= 0 && monthNumCol >= 0) {
      y = toNumber(cells[yearCol]);
      m = toNumber(cells[monthNumCol]);
    } else {
      const monthText = String(cells[monthCol] || '').trim();
      const parts = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/.exec(monthText);
      y = parts ? toNumber(parts[1]) : { valid: false };
      m = parts ? toNumber(parts[2]) : { valid: false };
    }
    if (y.empty || !y.valid || !Number.isInteger(y.value) || y.value < 1900 || y.value > 2100) {
      addError(`${lineNo}행: 연도가 올바르지 않습니다.`);
      continue;
    }
    if (m.empty || !m.valid || !Number.isInteger(m.value) || m.value < 1 || m.value > 12) {
      addError(`${lineNo}행: 월은 1~12 사이의 정수여야 합니다.`);
      continue;
    }
    const ym = makeYm(y.value, m.value);
    if (seen.has(ym)) {
      addError(`${lineNo}행: ${ym}이(가) ${seen.get(ym)}행과 중복됩니다`);
      continue;
    }

    const energy = {};
    let rowOk = true;
    ENERGY_SOURCES.forEach((src) => {
      const raw = cells[energyCols[src.key]];
      const n = toNumber(raw);
      if (n.empty) {
        addError(`${lineNo}행: '${src.csv}' 값이 비어 있습니다 (사용하지 않았으면 0 입력)`);
        rowOk = false;
      } else if (!n.valid) {
        addError(`${lineNo}행: '${src.csv}' 값이 숫자가 아닙니다 (${raw})`);
        rowOk = false;
      } else if (n.value < 0) {
        addError(`${lineNo}행: '${src.csv}' 값이 음수입니다 (${raw})`);
        rowOk = false;
      } else {
        energy[src.key] = n.value;
      }
    });

    const emissionRaw = cells[emissionCol];
    const emission = toNumber(emissionRaw);
    if (emission.empty || !emission.valid || emission.value < 0) {
      addError(`${lineNo}행: 실제 온실가스 배출량은 0 이상의 숫자여야 합니다.`);
      rowOk = false;
    }
    seen.set(ym, lineNo);
    if (rowOk) result.rows.push({ ym, year: y.value, month: m.value,
      energy, emission_value: emission.value, line: lineNo });
  }

  if (errorCount > MAX_LISTED_ERRORS) {
    errors.push(`그 밖에 오류 ${errorCount - MAX_LISTED_ERRORS}건이 더 있습니다.`);
  }

  result.rows.sort((a, b) => ymToIndex(a.ym) - ymToIndex(b.ym));
  if (!result.rows.length) return result;

  result.firstMonth = result.rows[0].ym;
  result.lastMonth = result.rows[result.rows.length - 1].ym;

  // 중간에 빠진 월
  const have = new Set(result.rows.map((r) => r.ym));
  for (let i = ymToIndex(result.firstMonth); i <= ymToIndex(result.lastMonth); i++) {
    if (!have.has(indexToYm(i))) result.missingMonths.push(indexToYm(i));
  }
  if (result.missingMonths.length) {
    warnings.push(`중간에 빠진 월이 있습니다: ${result.missingMonths.join(', ')}`);
  }

  // 마지막 월부터 거꾸로 연속된 개월 수
  let streak = 0;
  for (let i = ymToIndex(result.lastMonth); have.has(indexToYm(i)); i--) streak++;
  result.recentStreak = streak;
  if (streak < HISTORY_MONTHS) {
    warnings.push(
      `예측하려면 기준월을 포함해 최근 ${HISTORY_MONTHS}개월이 연속으로 필요합니다. ` +
      `이 파일은 ${result.lastMonth} 기준 ${streak}개월만 연속입니다. (이미 저장된 데이터와 합쳐서 충족되면 괜찮습니다)`
    );
  }

  return result;
}

// 서버에는 항상 UTF-8로 다시 만든 파일을 보냄 (CP949 파일 문제 방지)
export function toUtf8File(text, fileName) {
  const name = /\.csv$/i.test(fileName) ? fileName : `${fileName}.csv`;
  return new File([text], name, { type: 'text/csv;charset=utf-8' });
}

// 양식 파일 내려받기
export function downloadTemplate() {
  // 빈 양식: 사용자가 실측값을 직접 채워 넣어야 하므로 가상 수치는 넣지 않습니다.
  const body = REQUIRED_HEADERS.join(',') + '\r\n';
  // 엑셀에서 한글이 깨지지 않게 BOM 포함
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '월별_에너지사용량_입력양식.csv';
  a.click();
  URL.revokeObjectURL(url);
}
