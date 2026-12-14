// The day-plan merge (src/together/39-plan-sync.js): nobody's change may be lost. Run by scripts/validate.mjs.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync('src/together/39-plan-sync.js', 'utf8').split('// day → { base, mine }')[0];
const { mergeDay, dayCore } = new Function(`${src}\nreturn { mergeDay, dayCore };`)();
const st = (title, o = {}) => ({ title, time: '', transport: '', ...o }), titles = (l) => l.map((s) => s.title).join('');
const day = (main, variants = [], o = {}) => ({ stops: [...main].map((t) => st(t)), variants: variants.map(([id, t]) => ({ id, name: id, stops: [...t].map((x) => st(x)) })), mainName: '方案 1', ...o });
const merge = (b, m, s) => mergeDay(b, m, s, 'Amy', 'n');
const show = (r) => [titles(r.doc.stops), ...r.doc.variants.map((v) => `${v.name}:${titles(v.stops)}`)].join(' ');

const base = day('AB', [['v1', 'X']]);
assert.equal(merge(base, day('ABC', [['v1', 'X']]), base).doc.stops.length, 3, 'alone: ours as it is');
// different 方案 changed: both stay
assert.equal(show(merge(base, day('AB', [['v1', 'XY']]), day('ABC', [['v1', 'X']]))), 'ABC v1:XY');
assert.equal(show(merge(base, day('ABC', [['v1', 'X']]), day('AB', [['v1', 'XY']]))), 'ABC v1:XY');
// the same 方案 changed: theirs stays, ours is a new one
{ const r = merge(base, day('ABC', [['v1', 'X']]), day('ABD', [['v1', 'X']]));
  assert.equal(show(r), 'ABD v1:X 方案 1（Amy的改動）:ABC'); assert.deepEqual(r.kept, ['方案 1（Amy的改動）']); }
{ const r = merge(base, day('AB', [['v1', 'XY']]), day('AB', [['v1', 'XZ']])); assert.equal(show(r), 'AB v1:XZ v1（Amy的改動）:XY'); }
// both made the same change: no extra 方案
assert.equal(show(merge(base, day('ABC', [['v1', 'X']]), day('ABC', [['v1', 'X']], { label: '博多' }))), 'ABC v1:X');
// each added a 方案; deleted ones stay deleted, unless changed by the other
assert.equal(show(merge(base, day('AB', [['v1', 'X'], ['v2', 'M']]), day('AB', [['v1', 'X'], ['v3', 'S']]))), 'AB v1:X v3:S v2:M');
assert.equal(show(merge(base, day('AB'), day('ABC', [['v1', 'X']]))), 'ABC');
assert.equal(show(merge(base, day('AB'), day('AB', [['v1', 'XY']]))), 'AB v1:XY');
assert.equal(show(merge(base, day('ABC', [['v1', 'X']]), day('AB'))), 'ABC');
// titles and clearing
assert.equal(merge(base, { ...base, label: '由布院' }, day('ABC', [['v1', 'X']])).doc.label, '由布院');
assert.equal(merge(base, null, base).doc, null);
{ const r = merge(base, null, day('ABC')); assert(r.cleared); assert.equal(titles(r.doc.stops), 'ABC'); }
assert.equal(titles(merge(base, day('ABC'), null).doc.stops), 'ABC');
// a fresh copy of a linked place's name, or empty fields an old day lacks, are no changes
{ const linked = (title, o) => ({ stops: [{ placeId: 'u_1', title, time: '10:00', ...o }], variants: [] });
  const r = merge(linked('舊名'), linked('新名', { note: '', transport: '' }), linked('舊名', { time: '11:00' }));
  assert.equal(r.doc.stops[0].time, '11:00'); assert.deepEqual(r.kept, []); }
// key order does not matter; 設為主要 while the main one changed loses nothing
assert.deepEqual(merge({ label: 'a', stops: [] }, { stops: [], label: 'b' }, { stops: [], label: 'a' }).doc, { stops: [], label: 'b' });
{ const r = merge(base, { ...day('X', [['v1', 'AB']]), mainName: 'v1' }, day('ABC', [['v1', 'X']])); for (const t of ['ABC', 'AB', 'X']) assert(show(r).split(/[ :]/).includes(t), t); }
// at most 8 other 方案: what does not fit is reported
{ const many = [...'12345678'].map((k) => ['v' + k, k]), r = merge(day('AB', many), day('ABC', many), day('ABD', many)); assert.equal(r.doc.variants.length, 8); assert.equal(r.lost.length, 1); }
assert.deepEqual(dayCore({ stops: [], by: 'x', at: 1, label: undefined }), { stops: [] });
console.log('Day plan merge checks passed.');
