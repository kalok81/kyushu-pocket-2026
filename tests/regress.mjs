// Regression tests for data that must not be lost or misplaced: 復原 and AI answers with several 方案, two companions
// (or one offline) changing the same day, open forms, note and receipt photos, signing out, links and photos saved by others.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root = new URL('../dist/', import.meta.url).pathname, fake = new URL('./fake/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = createServer(async (req, res) => {
 const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, ''), file = join(root, path.endsWith('/') ? path + 'index.html' : path);
 try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`, browser = await chromium.launch();
const st = (time, title, transport = '') => ({ time, area: '', title, detail: '', transport, ref: '', target: title, placeId: '', lat: 33.5 + Number(time.slice(0, 2)) / 100, lng: 130.4 });
const job = (id, at) => ({ images: ['QUJD'], photos: [`trips/test-trip/receipts/u1/${id}.jpg`], hashes: [id], status: 'done', kind: 'receipt', file: `${id}.jpg`, by: 'u1', byName: 'Amy', at, result: { merchant: '店', total: 100, currency: 'JPY', date: null, items: [], category: 'food', confidence: 'high', part: 'whole', source: 'receipt' } });
const seed = () => ({
 planDays: { 1: { label: '', stops: [st('10:00', '主1'), st('11:00', '主2', '主1→主2'), st('12:00', '主3', '主2→主3')], mainName: '方案 1', variants: [{ id: 'vb', name: '乙', stops: [st('10:00', '乙1'), st('11:00', '乙2'), st('12:00', '乙3')] }] } },
 notes: { n1: { text: '舊筆記', day: null, placeId: null, placeName: null, photos: ['QUJD'], by: 'u1', byName: 'Amy', at: 1 } },
 receiptJobs: { r1: job('r1', Date.now() - 2), r2: job('r2', Date.now() - 1) },
 places: { bad: { base: null, fields: ['博多', '壞地點', '', '', '', '', '', '', '', '', '', ''], cats: ['景點'], points: [], mapsUrl: 'javascript:window.__hacked=1', photo: 'x" onerror="window.__hacked=1', deleted: false, by: 'u2', at: 1 } },
});
async function open(data = seed()) {
 const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
 page.errors = []; page.on('pageerror', (e) => page.errors.push(String(e)));
 page.data = data;
 await page.route('**/vendor/firebase/*.js', async (r) => {
  const name = r.request().url().split('/').pop().split('?')[0];
  let body = await readFile(fake + name, 'utf8');
  if (name === 'firebase-firestore.js') body = body.replace('const store={}', `const store=${JSON.stringify(page.data)}`);
  r.fulfill({ body, contentType: 'text/javascript' });
 });
 await page.route(/^https:/, (r) => r.abort());
 await page.goto(base + '/#home'); await signIn(page);
 return page;
}
async function signIn(page) {
 await page.fill('[name=id]', 'amy'); await page.fill('[name=password]', 'pw12345678'); await page.click('[data-tg-form=login] button');
 await page.waitForFunction(() => !document.body.classList.contains('locked')); await page.waitForTimeout(300);
}
const day1 = async (page) => { await page.goto(base + '/#plan?day=1'); await page.waitForSelector('.plan-variants'); };
const stored = (page, day = 1) => page.evaluate((day) => { const d = __fakeStore.planDays[day]; return d && [d.stops, ...(d.variants || []).map((v) => v.stops)].map((l) => l.map((s) => s.title).join(' ')); }, day);
const names = (page) => page.evaluate(() => __fakeStore.planDays[1].variants.map((v) => v.name));
const until = async (page, want, day) => { let got; for (let k = 0; k < 40; k++) { got = await stored(page, day); if (JSON.stringify(got) === JSON.stringify(want)) return; await page.waitForTimeout(100); } assert.deepEqual(got, want); };
const del = async (page, n) => { await page.locator('[data-stop-more]').nth(n).click(); await page.click('[data-stop-delete]:visible'); };
const undo = (page) => page.getByRole('button', { name: '復原' }).click();
// What a companion does just before our change reaches the server
const companion = (page, stops) => page.evaluate((stops) => { globalThis.__beforeTransaction = () => { globalThis.__beforeTransaction = null; __fakeStore.planDays[1] = { ...__fakeStore.planDays[1], stops }; }; }, stops);
const step = async (name, fn, data) => {
 const page = await open(data);
 try { await fn(page); assert.deepEqual(page.errors, [], 'page errors'); console.log('✓', name); } catch (e) { console.error('✗', name); throw e; } finally { await page.context().close(); }
};
const M = '主1 主2 主3', B = '乙1 乙2 乙3';

try {
 await step('復原 puts a stop back in its own 方案, whatever is on screen', async (page) => {
  await day1(page); await page.click('[data-plan-variant="vb"]'); await del(page, 2); await until(page, [M, '乙1 乙2']);
  await page.click('[data-plan-variant="main"]'); await undo(page); await until(page, [M, B]);
  await page.click('[data-plan-variant="vb"]'); await del(page, 0); await until(page, [M, '乙2 乙3']); await page.goto(base + '/#home'); await undo(page); await until(page, [M, B]);
 });
 await step('復原 does not take back what a companion changed since', async (page) => {
  await day1(page); await del(page, 2); await until(page, ['主1 主2', B]);
  await page.evaluate((s) => { __fakeStore.planDays[1] = { ...__fakeStore.planDays[1], stops: s }; __emit('planDays'); }, [st('09:00', '旅伴加的')]);
  await page.waitForFunction(() => /旅伴加的/.test(document.querySelector('.timeline').innerText)); await undo(page); await page.waitForTimeout(300); await until(page, ['旅伴加的', B]);
 });
 await step('deleting or moving a stop clears the transport that no longer fits', async (page) => {
  const legs = () => page.evaluate(() => __fakeStore.planDays[1].stops.map((s) => [s.title, s.transport]));
  await day1(page); await del(page, 1); await until(page, ['主1 主3', B]); assert.deepEqual(await legs(), [['主1', ''], ['主3', '']]);
  await undo(page); await until(page, [M, B]); assert.deepEqual((await legs())[2], ['主3', '主2→主3']);
  await page.locator('[data-stop-more]').nth(2).click(); await page.click('[data-stop-move="2:-1"]:visible'); await until(page, ['主1 主3 主2', B]); assert.deepEqual((await legs()).map((x) => x[1]), ['', '', '']);
 });
 await step('查全日交通 fills the 方案 it was asked for, and nothing when the day changed meanwhile', async (page) => {
  await day1(page); await page.click('[data-plan-variant="vb"]');
  await page.evaluate(() => { globalThis.__fnWait = new Promise((ok) => { globalThis.__answer = ok; }); });
  await page.click('[data-plan-routes]'); await page.click('[data-plan-variant="main"]'); await page.evaluate(() => globalThis.__answer());
  await page.waitForFunction(() => __fakeStore.planDays[1].variants[0].stops[1].transport);
  assert.deepEqual(await page.evaluate(() => __fakeStore.planDays[1].stops.map((s) => s.transport)), ['', '主1→主2', '主2→主3'], 'the main 方案 keeps its transport');
  await undo(page); await page.waitForFunction(() => !__fakeStore.planDays[1].variants[0].stops[1].transport);
  await page.click('[data-plan-variant="vb"]'); await page.evaluate(() => { globalThis.__fnWait = new Promise((ok) => { globalThis.__answer = ok; }); });
  await page.click('[data-plan-routes]'); await del(page, 0); await until(page, [M, '乙2 乙3']); await page.evaluate(() => globalThis.__answer()); await page.waitForTimeout(400);
  assert(await page.evaluate(() => __fakeStore.planDays[1].variants[0].stops.every((s) => !s.transport)));
 });
 await step('two companions change the same 方案: both versions are kept', async (page) => {
  await day1(page); await companion(page, [st('09:00', '旅伴加的'), st('10:00', '主1')]); await del(page, 2);
  await until(page, ['旅伴加的 主1', B, '主1 主2']); assert.deepEqual(await names(page), ['乙', '方案 1（Amy的改動）']);
  await page.waitForFunction(() => document.querySelectorAll('.plan-variants .chip').length === 4);
 });
 await step('two companions change different 方案: both stay as they are', async (page) => {
  await day1(page); await page.click('[data-plan-variant="vb"]'); await companion(page, [st('09:00', '旅伴加的')]); await del(page, 2); await until(page, ['旅伴加的', '乙1 乙2']);
 });
 await step('offline changes survive closing the page and are merged when back online', async (page) => {
  await day1(page); await page.context().setOffline(true); await del(page, 2);
  await page.waitForFunction(() => document.querySelectorAll('.timeline h3').length === 2); await page.waitForTimeout(300); await until(page, [M, B]);
  await page.click('#menuBtn'); assert.match(await page.locator('.menu-account').innerText(), /離線/); await page.click('#detail .dialog-close');
  // signing out would lose it: asks, and 先不登出 keeps it
  await page.click('#menuBtn'); await page.click('[data-tg=logout]'); await page.click('.ui-pop .btn-primary'); await page.waitForFunction(() => /1 項修改未同步/.test(document.querySelector('.swal2-title')?.textContent || ''));
  await page.click('.ui-pop .btn-outline'); assert(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('pocket-plan:'))));
  page.data.planDays[1].stops = [st('09:00', '旅伴加的'), ...page.data.planDays[1].stops];
  await page.evaluate(() => { globalThis.__beforeTransaction = () => new Promise(() => {}); }); // closed before anything is sent
  await page.context().setOffline(false); await page.reload(); await signIn(page);
  await until(page, ['旅伴加的 主1 主2 主3', B, '主1 主2']); assert(await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('pocket-plan:'))));
 });
 await step('back online without reloading: sent by itself', async (page) => {
  await day1(page); await page.context().setOffline(true); await del(page, 2); await page.waitForTimeout(200); await page.context().setOffline(false); await until(page, ['主1 主2', B]);
 });
 await step('editing a stop that moved meanwhile changes that stop, not the one in its place', async (page) => {
  await day1(page); await page.locator('[data-stop-more]').nth(0).click(); await page.click('[data-stop-edit]:visible'); await page.fill('#stopForm [name=note]', '要預約');
  await page.evaluate((s) => { const d = __fakeStore.planDays[1]; __fakeStore.planDays[1] = { ...d, stops: [s, ...d.stops] }; __emit('planDays'); }, st('09:00', '旅伴加的')); await page.waitForTimeout(200);
  await page.click('#stopForm button[type=submit]'); await page.waitForFunction(() => __fakeStore.planDays[1].stops.some((s) => s.note));
  assert.deepEqual(await page.evaluate(() => __fakeStore.planDays[1].stops.map((s) => [s.title, s.note || ''])), [['旅伴加的', ''], ['主1', '要預約'], ['主2', ''], ['主3', '']]);
 });
 await step('總覽: a form stays open when a companion changes a place', async (page) => {
  await page.evaluate(() => Kit.open('<form><input id="typed"></form>')); await page.fill('#typed', '未儲存');
  await page.evaluate(() => { __fakeStore.places.z = { ...__fakeStore.places.bad, mapsUrl: '', photo: null }; __emit('places'); }); await page.waitForTimeout(300);
  assert.equal(await page.inputValue('#detail[open] #typed'), '未儲存');
 });
 await step('photos of a note that was being edited do not get into the next note', async (page) => {
  await page.goto(base + '/#together?tab=notes'); await page.locator('[data-note-edit]').first().evaluate((e) => e.click()); await page.waitForSelector('#detail[open] .note-photo-thumb'); await page.click('#detail .dialog-close');
  await day1(page); await page.click('[data-tg=dayNote]:visible'); await page.fill('#detail textarea[name=text]', '全新筆記'); assert.equal(await page.locator('#detail .note-photo-thumb').count(), 0);
  await page.click('#detail [data-tg-form=note] button[type=submit]'); await page.waitForFunction(() => Object.values(__fakeStore.notes).length === 2);
  assert.equal(await page.evaluate(() => Object.values(__fakeStore.notes).find((n) => n.text === '全新筆記').photos), undefined);
  assert.equal(await page.evaluate(() => __fakeStore.notes.n1.photos.length), 1);
 });
 await step('merged receipts keep their full-size photos', async (page) => {
  await page.goto(base + '/#together?tab=expenses'); await page.waitForSelector('[data-draft-pick]');
  for (const n of [0, 1]) await page.locator('[data-draft-pick]').nth(n).check();
  await page.click('.tg-merge button:has-text("合併所選")'); await page.waitForFunction(() => Object.values(__fakeStore.receiptJobs).length === 1 && Object.values(__fakeStore.receiptJobs)[0].photos);
  assert.equal(await page.evaluate(() => Object.values(__fakeStore.receiptJobs)[0].photos.length), 2);
 });
 await step('links and photos saved by others cannot run code', async (page) => {
  await page.goto(base + '/#explore'); await page.waitForSelector('#results .card.place'); await page.click('[data-place="u_bad"]'); await page.waitForSelector('#detail[open] .detailtitle'); await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => [window.__hacked, document.querySelectorAll('[href^="javascript:"],[onerror]').length]), [undefined, 0]);
 });
 await step('AI 助手 stops waiting when no answer ever comes', async (page) => {
  await page.clock.install(); await page.goto(base + '/#ask'); await page.evaluate(() => { window.__r = ''; window.Together.aiJob({ kind: 'ask', question: 'x', context: '' }).catch((e) => { window.__r = e.message; }); });
  await page.waitForTimeout(100); await page.clock.fastForward(201000); await page.waitForFunction(() => /太久/.test(window.__r));
 });
 console.log('Regression tests passed.');
} finally { await browser.close(); server.close(); }
