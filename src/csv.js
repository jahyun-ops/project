// ==================================================
// 에너지 사용량 CSV 읽기 + 서버로 보내기 전 사전 검사
// (서버도 같은 내용을 검사하지만, 사용자가 바로 고칠 수 있게 미리 알려줌)
// ==================================================
import { ENERGY_SOURCES, HISTORY_MONTHS, makeYm, ymToIndex, indexToYm } from './constants';

export const REQUIRED_HEADERS = ['년', '월', ...ENERGY_SOURCES.map((e) => e.csv)];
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

  const headers = splitLine(lines[0]);
  const missingHeaders = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  if (missingHeaders.length) {
    errors.push(`필수 열이 없습니다: ${missingHeaders.join(', ')}`);
    errors.push(`첫 줄은 "${REQUIRED_HEADERS.join(',')}" 형식이어야 합니다.`);
    return result;
  }
  const extra = headers.filter((h) => h && !REQUIRED_HEADERS.includes(h));
  if (extra.length) warnings.push(`사용하지 않는 열은 무시됩니다: ${extra.join(', ')}`);

  if (lines.length === 1) {
    errors.push('데이터 행이 없습니다.');
    return result;
  }

  const col = (name) => headers.indexOf(name);
  const seen = new Map();
  let errorCount = 0;
  const addError = (msg) => {
    errorCount++;
    if (errorCount <= MAX_LISTED_ERRORS) errors.push(msg);
  };

  for (let i = 1; i < lines.length; i++) {
    const lineNo = i + 1;
    const cells = splitLine(lines[i]);
    const y = toNumber(cells[col('년')]);
    const m = toNumber(cells[col('월')]);

    if (y.empty || !y.valid || !Number.isInteger(y.value) || y.value < 1900 || y.value > 2100) {
      addError(`${lineNo}행: '년' 값이 올바르지 않습니다 (${cells[col('년')] || '빈 값'})`);
      continue;
    }
    if (m.empty || !m.valid || !Number.isInteger(m.value) || m.value < 1 || m.value > 12) {
      addError(`${lineNo}행: '월'은 1~12 사이의 정수여야 합니다 (${cells[col('월')] || '빈 값'})`);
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
      const raw = cells[col(src.csv)];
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

    seen.set(ym, lineNo);
    if (rowOk) result.rows.push({ ym, year: y.value, month: m.value, energy, line: lineNo });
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
  const body = [
    REQUIRED_HEADERS.join(','),
    '2024,1,1000,50000,0,100,0',
    '2024,2,1100,48000,0,120,0',
  ].join('\r\n');
  // 엑셀에서 한글이 깨지지 않게 BOM 포함
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '에너지사용량_양식.csv';
  a.click();
  URL.revokeObjectURL(url);
}
