import { test } from 'node:test'
import assert from 'node:assert/strict'

import { escapeCsvCell, buildCsv, toCsvText, downloadCsv } from './csvExport.js'

// Direct tests for the ACTUAL frontend CSV utility (the code that runs in
// the browser to build downloads) — not the backend mirror. Run with:
//   npm.cmd --prefix frontend test

test('plain strings pass through unquoted', () => {
  assert.equal(escapeCsvCell('hello'), 'hello')
  assert.equal(escapeCsvCell(''), '')
})

test('null/undefined -> empty cell', () => {
  assert.equal(escapeCsvCell(null), '')
  assert.equal(escapeCsvCell(undefined), '')
})

test('numbers and booleans are plain text, never formula-prefixed', () => {
  assert.equal(escapeCsvCell(42), '42')
  assert.equal(escapeCsvCell(-5), '-5')
  assert.equal(escapeCsvCell(0), '0')
  assert.equal(escapeCsvCell(12.5), '12.5')
  assert.equal(escapeCsvCell(true), 'true')
  assert.equal(escapeCsvCell(false), 'false')
})

test('Date -> ISO string', () => {
  assert.equal(
    escapeCsvCell(new Date('2026-12-11T00:00:00.000Z')),
    '2026-12-11T00:00:00.000Z',
  )
  assert.equal(toCsvText(new Date('2026-12-11T00:00:00.000Z')), '2026-12-11T00:00:00.000Z')
  assert.equal(toCsvText(null), '')
  assert.equal(toCsvText(7), '7')
})

test('comma in cell -> wrapped in double quotes', () => {
  assert.equal(escapeCsvCell('a,b'), '"a,b"')
})

test('double quotes are doubled and the cell is wrapped', () => {
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""')
  assert.equal(escapeCsvCell('"'), '""""')
})

test('embedded LF (newline) -> wrapped, newline preserved inside quotes', () => {
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"')
})

test('embedded CR (carriage return) -> wrapped', () => {
  assert.equal(escapeCsvCell('a\rb'), '"a\rb"')
})

test('embedded CRLF -> wrapped as a single cell', () => {
  assert.equal(escapeCsvCell('a\r\nb'), '"a\r\nb"')
})

test('cells that are only a tab/only newlines are quoted, not stripped', () => {
  assert.equal(escapeCsvCell('\t'), '\t') // no special chars -> untouched
  assert.equal(escapeCsvCell('\n'), '"\n"')
  assert.equal(escapeCsvCell('\r\n'), '"\r\n"')
  assert.equal(escapeCsvCell(' \n '), '" \n "')
})

test('formula injection: = + - @ | prefixes are single-quote prefixed', () => {
  assert.equal(escapeCsvCell('=2+5'), "'=2+5")
  assert.equal(escapeCsvCell('+cmd'), "'+cmd")
  assert.equal(escapeCsvCell('-cmd'), "'-cmd")
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)")
  assert.equal(escapeCsvCell('|calc'), "'|calc")
  assert.equal(escapeCsvCell('=HYPERLINK("http://evil","click")'), `"'=HYPERLINK(""http://evil"",""click"")"`)
})

test('formula injection after leading spaces/tabs is still neutralised', () => {
  assert.equal(escapeCsvCell('  =2+5'), "'  =2+5")
  assert.equal(escapeCsvCell('\t=2+5'), "'\t=2+5")
  assert.equal(escapeCsvCell('\t\t+1+1'), "'\t\t+1+1")
  assert.equal(escapeCsvCell(' \t @x'), "' \t @x")
  assert.equal(escapeCsvCell('  -2+3'), "'  -2+3")
})

test('formula injection after leading CR/LF is still neutralised', () => {
  assert.equal(escapeCsvCell('\n=2+5'), `"'\n=2+5"`)
  assert.equal(escapeCsvCell('\r@x'), `"'\r@x"`)
  assert.equal(escapeCsvCell('\r\n+cmd'), `"'\r\n+cmd"`)
  assert.equal(escapeCsvCell(' \t\r\n|pipe'), `"' \t\r\n|pipe"`)
})

test('formula cell that also needs quoting gets prefix AND quotes', () => {
  assert.equal(escapeCsvCell('=a,b'), `"'=a,b"`)
  assert.equal(escapeCsvCell('="x"'), `"'=""x"""`)
  assert.equal(escapeCsvCell('\t=a\nb'), `"'\t=a\nb"`)
})

test('non-formula leading whitespace is preserved, not prefixed', () => {
  assert.equal(escapeCsvCell('  hello'), '  hello')
  assert.equal(escapeCsvCell('\thello'), '\thello')
})

test('buildCsv joins header + rows with CRLF and ends with CRLF', () => {
  assert.equal(buildCsv(['A', 'B'], [[1, 2], [3, 4]]), 'A,B\r\n1,2\r\n3,4\r\n')
})

test('buildCsv escapes every cell, including tabs and newlines inside cells', () => {
  const csv = buildCsv(
    ['Name', 'Note', 'Formula'],
    [['a,b', 'one\ttwo', '=evil'], ['multi\nline', 'has\rcr', null]],
  )
  assert.equal(
    csv,
    'Name,Note,Formula\r\n"a,b",one\ttwo,\'=evil\r\n"multi\nline","has\rcr",\r\n',
  )
})

test('empty row array -> headers only (still CRLF-terminated)', () => {
  assert.equal(buildCsv(['A', 'B'], []), 'A,B\r\n')
  assert.equal(buildCsv(['A', 'B']), 'A,B\r\n')
})

test('buildCsv handles dates, booleans, numbers, and undefined cells', () => {
  const csv = buildCsv(
    ['When', 'On', 'Cost', 'Missing'],
    [[new Date('2026-01-01T00:00:00.000Z'), true, -12.5, undefined]],
  )
  assert.equal(csv, 'When,On,Cost,Missing\r\n2026-01-01T00:00:00.000Z,true,-12.5,\r\n')
})

test('realistic inventory export: resource rows with hostile names stay safe', () => {
  const csv = buildCsv(
    ['Resource Name', 'Owner', 'Monthly Cost (USD)'],
    [
      ['Normal API', 'team-a', 120],
      ['=cmd|evil', 'team-b', 0],
      ['  @attacker', 'team-c', 55.5],
      ['Has, Comma "Quote"\nNewline', 'team-d', 10],
    ],
  )
  const lines = csv.split('\r\n')
  assert.equal(lines[0], 'Resource Name,Owner,Monthly Cost (USD)')
  assert.equal(lines[1], 'Normal API,team-a,120')
  assert.equal(lines[2], "'=cmd|evil,team-b,0")
  assert.equal(lines[3], "'  @attacker,team-c,55.5")
  // The hostile multiline cell is one quoted logical row spanning two
  // physical lines; the file still ends with CRLF.
  assert.ok(csv.endsWith('\r\n'))
  assert.ok(csv.includes('"Has, Comma ""Quote""\nNewline",team-d,10'))
})

test('downloadCsv builds a BOM-prefixed CSV Blob, clicks a download anchor, and revokes the URL', async () => {
  const originals = {
    Blob: globalThis.Blob,
    URL: globalThis.URL,
    document: globalThis.document,
  }
  let blobParts = null
  let blobOptions = null
  let createdUrl = null
  let revokedUrl = null
  let anchor = null
  let appended = null
  let clicked = false
  let removed = false

  globalThis.Blob = class {
    constructor(parts, options) {
      blobParts = parts
      blobOptions = options
    }
  }
  // Patch methods on the real URL object (assigning globalThis.URL can be
  // shadowed by Node's built-in), then restore by deleting the own props.
  const urlHadCreate = Object.prototype.hasOwnProperty.call(URL, 'createObjectURL')
  const urlHadRevoke = Object.prototype.hasOwnProperty.call(URL, 'revokeObjectURL')
  URL.createObjectURL = () => {
    createdUrl = 'blob:test-url'
    return createdUrl
  }
  URL.revokeObjectURL = (url) => {
    revokedUrl = url
  }
  globalThis.document = {
    createElement: () => {
      anchor = {
        href: '',
        download: '',
        click: () => { clicked = true },
        remove: () => { removed = true },
      }
      return anchor
    },
    body: {
      appendChild: (node) => { appended = node },
    },
  }

  try {
    downloadCsv('test.csv', ['A', 'B'], [[1, '=x']])
  } finally {
    globalThis.Blob = originals.Blob
    globalThis.document = originals.document
    if (urlHadCreate) URL.createObjectURL = originals.URL.createObjectURL
    else delete URL.createObjectURL
    if (urlHadRevoke) URL.revokeObjectURL = originals.URL.revokeObjectURL
    else delete URL.revokeObjectURL
  }

  // Inspect the recorded parts directly (the stub captured what the browser
  // would have received: BOM string + CSV text).
  assert.deepEqual(blobParts, ['\ufeff', 'A,B\r\n1,\'=x\r\n'])
  assert.equal(blobOptions.type, 'text/csv;charset=utf-8')
  assert.equal(createdUrl, 'blob:test-url')
  assert.equal(revokedUrl, 'blob:test-url')
  assert.equal(anchor.href, 'blob:test-url')
  assert.equal(anchor.download, 'test.csv')
  assert.equal(appended, anchor)
  assert.equal(clicked, true)
  assert.equal(removed, true)
})
