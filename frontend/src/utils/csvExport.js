/**
 * Browser CSV building with spreadsheet formula-injection safety.
 *
 * This mirrors the canonical backend rules in backend/src/utils/csv.js
 * (the project has no shared full-stack package, so the rules live in both
 * places). Both copies have direct automated tests:
 * - backend/src/utils/csv.test.js
 * - frontend/src/utils/csvExport.test.js (this file's vectors)
 * Keep the two implementations in sync when changing the rules.
 *
 * Rules:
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

const FORMULA_PREFIX = /^[=+\-@|]/

export function toCsvText(value) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString()
  }
  return String(value)
}

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return ''

  // Numbers and booleans are never formula-prefixed: a numeric -5 is data,
  // only string cells can smuggle a spreadsheet formula.
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }

  let text = toCsvText(value)

  // Formula-risk detection strips leading whitespace (spaces, tabs, CR,
  // LF) for the check only; the cell content is otherwise preserved.
  const withoutLeadingWhitespace = text.replace(/^\s+/, '')
  if (FORMULA_PREFIX.test(withoutLeadingWhitespace)) {
    text = `'${text}`
  }

  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function buildCsv(headers, rows) {
  const lines = []
  lines.push((headers || []).map(escapeCsvCell).join(','))
  for (const row of rows || []) {
    lines.push((row || []).map(escapeCsvCell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

/**
 * Download a CSV in the browser: Blob + temporary object URL + anchor
 * click + URL revocation. Uses text/csv with a UTF-8 BOM so spreadsheet
 * apps detect the encoding correctly.
 */
export function downloadCsv(filename, headers, rows) {
  const csv = buildCsv(headers, rows)
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
