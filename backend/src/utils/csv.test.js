const { test } = require('node:test');
const assert = require('node:assert/strict');

const { escapeCsvCell, buildCsv, toCsvText } = require('./csv');

// --- escapeCsvCell: plain values ----------------------------------------------

test('plain strings pass through unquoted', () => {
  assert.equal(escapeCsvCell('hello'), 'hello');
  assert.equal(escapeCsvCell(''), '');
});

test('null/undefined -> empty cell', () => {
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(undefined), '');
});

test('numbers and booleans are plain text, never formula-prefixed', () => {
  assert.equal(escapeCsvCell(42), '42');
  assert.equal(escapeCsvCell(-5), '-5');
  assert.equal(escapeCsvCell(0), '0');
  assert.equal(escapeCsvCell(12.5), '12.5');
  assert.equal(escapeCsvCell(true), 'true');
  assert.equal(escapeCsvCell(false), 'false');
});

test('Date -> ISO string', () => {
  assert.equal(
    escapeCsvCell(new Date('2026-12-11T00:00:00.000Z')),
    '2026-12-11T00:00:00.000Z',
  );
  assert.equal(toCsvText(new Date('2026-12-11T00:00:00.000Z')), '2026-12-11T00:00:00.000Z');
  assert.equal(toCsvText(null), '');
});

// --- escapeCsvCell: quoting ----------------------------------------------------

test('comma in cell -> wrapped in double quotes', () => {
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
});

test('double quotes are doubled and the cell is wrapped', () => {
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell('"'), '""""');
});

test('embedded LF -> wrapped, newline preserved inside quotes', () => {
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');
});

test('embedded CR and CRLF -> wrapped', () => {
  assert.equal(escapeCsvCell('a\rb'), '"a\rb"');
  assert.equal(escapeCsvCell('a\r\nb'), '"a\r\nb"');
});

// --- escapeCsvCell: formula injection ------------------------------------------

test('formula prefixes = + - @ | are single-quote prefixed', () => {
  assert.equal(escapeCsvCell('=2+5'), "'=2+5");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('-cmd'), "'-cmd");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('|calc'), "'|calc");
});

test('leading spaces/tabs before a formula prefix are still neutralised', () => {
  assert.equal(escapeCsvCell('  =2+5'), "'  =2+5");
  assert.equal(escapeCsvCell('\t=2+5'), "'\t=2+5");
  assert.equal(escapeCsvCell(' \t @x'), "' \t @x");
});

test('CR/LF before a formula prefix are neutralised too (all leading whitespace)', () => {
  assert.equal(escapeCsvCell('\n=2+5'), `"'\n=2+5"`);
  assert.equal(escapeCsvCell('\r@x'), `"'\r@x"`);
  assert.equal(escapeCsvCell('\r\n+cmd'), `"'\r\n+cmd"`);
});

test('formula cell that also needs quoting gets prefix AND quotes', () => {
  assert.equal(escapeCsvCell('=a,b'), `"'=a,b"`);
  assert.equal(escapeCsvCell('="x"'), `"'=""x"""`);
});

// --- buildCsv --------------------------------------------------------------------

test('buildCsv joins header + rows with CRLF and ends with CRLF', () => {
  const csv = buildCsv(['A', 'B'], [[1, 2], [3, 4]]);
  assert.equal(csv, 'A,B\r\n1,2\r\n3,4\r\n');
});

test('buildCsv escapes every cell', () => {
  const csv = buildCsv(['Name', 'Note'], [['a,b', '=evil'], ['x', null]]);
  assert.equal(csv, 'Name,Note\r\n"a,b",\'=evil\r\nx,\r\n');
});

test('empty row array -> headers only (still CRLF-terminated)', () => {
  assert.equal(buildCsv(['A', 'B'], []), 'A,B\r\n');
  assert.equal(buildCsv(['A', 'B']), 'A,B\r\n');
});

test('buildCsv handles dates, booleans, and undefined cells', () => {
  const csv = buildCsv(
    ['When', 'On', 'Missing'],
    [[new Date('2026-01-01T00:00:00.000Z'), true, undefined]],
  );
  assert.equal(csv, 'When,On,Missing\r\n2026-01-01T00:00:00.000Z,true,\r\n');
});
