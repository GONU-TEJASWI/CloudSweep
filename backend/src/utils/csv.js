/**
 * CSV building with spreadsheet formula-injection safety.
 *
 * Canonical rules (mirrored by frontend/src/utils/csvExport.js, which has
 * its own direct tests):
 * - null/undefined -> empty cell
 * - numbers/booleans -> plain text, never formula-prefixed
 * - Date -> ISO string
 * - string cells beginning (after any leading whitespace: spaces, tabs,
 *   CR, LF) with =, +, -, @, | are prefixed with a single quote so
 *   spreadsheets treat them as text
 * - cells containing comma, double-quote, CR, or LF are wrapped in double
 *   quotes; embedded double quotes are doubled
 * - rows joined with CRLF; output ends with CRLF; empty rows -> headers only
 */

const FORMULA_PREFIX = /^[=+\-@|]/;

function toCsvText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }
  return String(value);
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';

  // Numbers and booleans are never formula-prefixed: a numeric -5 is data,
  // only string cells can smuggle a spreadsheet formula.
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  let text = toCsvText(value);

  // Formula-risk detection strips leading whitespace (spaces, tabs, CR,
  // LF) for the check only; the cell content is otherwise preserved.
  const withoutLeadingWhitespace = text.replace(/^\s+/, '');
  if (FORMULA_PREFIX.test(withoutLeadingWhitespace)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsv(headers, rows) {
  const lines = [];
  lines.push((headers || []).map(escapeCsvCell).join(','));
  for (const row of rows || []) {
    lines.push((row || []).map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = { escapeCsvCell, buildCsv, toCsvText };
