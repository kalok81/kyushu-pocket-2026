// Import test: paste a pocket-trip JSON on 我的旅程 and check the new trip opens with its plan, hotel and flight.
// Run: cd tests && node import.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root = new URL('../dist/', import.meta.url).pathname, fake = new URL('./fake/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = createServer(async (req, res) => {
 const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
 const file = join(root, path.endsWith('/') ? path + 'index.html' : path);
 try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }); res.end(body); }
 catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const fixture = {
 format: 'pocket-trip', version: 1,
 trip: { name: '匯入測試旅程', destination: '日本札幌', startDate: '2030-02-01', endDate: '2030-02-02', currency: 'JPY', homeCurrency: 'HKD' },
 places: [{ key: 'park', region: '札幌', name: '大通公園', type: '公園', address: '札幌市中央區', feature: '雪祭', hours: '', cats: ['景點'], lat: 43.06, lng: 141.35 }],
 hotels: [{ key: 'h1', name: '測試酒店', address: '札幌站前', checkIn: '2030-02-01', checkOut: '2030-02-02', lat: 43.07, lng: 141.35, note: '' }],
 flights: [{ flightNo: 'XX001', airline: '測試航空', from: '香港', to: '新千歲', depart: '2030-02-01 09:00', arrive: '2030-02-01 14:00', note: '' }],
 planDays: [
  { day: 1, label: '札幌', stops: [{ time: '15:00', title: '大通公園', area: '札幌', detail: '睇雪像', place: 'park' }, { time: '18:00', title: '返酒店', hotel: 'h1' }] },
  { day: 2, label: '札幌', stops: [{ time: '10:00', title: '自由活動' }] },
 ],
 notes: [{ text: '記得訂JR票', day: 1 }],
 checklist: [{ text: '護照', group: 'pack' }],
 shopping: [{ name: '白色戀人', detail: '', place: '機場', cat: 'food', currency: 'JPY' }],
};
const browser = await chromium.launch(), errors = [];
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
page.on('pageerror', e => errors.push(String(e)));
await page.route('**/vendor/firebase/*.js', r => r.fulfill({ path: fake + r.request().url().split('/').pop().split('?')[0], contentType: 'text/javascript' }));
const weather = { daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_probability_max: [] } };
await page.route('https://api.open-meteo.com/**', r => r.fulfill({ json: weather, headers: { 'Access-Control-Allow-Origin': '*' } }));
await page.route('https://open.er-api.com/**', r => r.fulfill({ json: { result: 'success', rates: { HKD: 1, JPY: 20 } }, headers: { 'Access-Control-Allow-Origin': '*' } }));
await page.route(/^https:\/\/(tile\.openstreetmap|tile\.googleapis|www\.google)/, r => r.abort());
try {
 await page.goto(base + '/#home');
 await page.fill('[name=id]', 'amy'); await page.fill('[name=password]', 'pw12345678'); await page.click('[data-tg-form=login] button');
 await page.waitForSelector('.trip-bar h1');
 await page.goto(base + '/#trips'); await page.waitForSelector('[data-trip-import]', { state: 'attached' });
 await page.click('summary:has-text("匯入旅程")');
 await page.fill('[data-trip-import] [name=json]', JSON.stringify(fixture));
 await page.click('[data-trip-import] button[type=submit]');
 // switching trips reloads the page; the fake auth does not persist, so sign in again if asked
 await page.waitForTimeout(1500);
 if (await page.locator('[name=id]').isVisible().catch(() => false)) {
  await page.fill('[name=id]', 'amy'); await page.fill('[name=password]', 'pw12345678'); await page.click('[data-tg-form=login] button');
 }
 await page.waitForFunction(() => document.title.includes('匯入測試旅程'), null, { timeout: 15000 });
 console.log('✓ import creates and opens the new trip');
 await page.goto(base + '/#plan?day=1'); await page.waitForTimeout(600);
 const plan = await page.locator('#app').innerText();
 assert(plan.includes('大通公園') && plan.includes('測試酒店'), 'day 1 stops missing: ' + plan.slice(0, 300));
 console.log('✓ imported day plan shows linked place and hotel stops');
 await page.goto(base + '/#hotels'); await page.waitForTimeout(500);
 assert((await page.locator('#app').innerText()).includes('測試酒店'), 'hotel missing');
 await page.goto(base + '/#flights'); await page.waitForTimeout(500);
 assert((await page.locator('#app').innerText()).includes('XX001'), 'flight missing');
 await page.goto(base + '/#explore'); await page.waitForTimeout(500);
 assert((await page.locator('#app').innerText()).includes('大通公園'), 'place missing');
 console.log('✓ imported hotel, flight and place show on their pages');
 // Merge into the current trip: a new place is added and day 1 is replaced, existing hotel/flight stay
 await page.goto(base + '/#trips'); await page.waitForSelector('[data-trip-import]', { state: 'attached' });
 await page.click('summary:has-text("匯入旅程")');
 const merge = { ...fixture, places: [{ key: 'market', region: '札幌', name: '二條市場', type: '市場', address: '', feature: '海鮮丼', hours: '', cats: ['餐廳'], lat: 43.058, lng: 141.357 }], hotels: [], flights: [], notes: [], checklist: [], shopping: [], planDays: [{ day: 1, label: '札幌', stops: [{ time: '08:00', title: '二條市場', place: 'market' }] }] };
 await page.fill('[data-trip-import] [name=json]', JSON.stringify(merge));
 await page.check('[data-trip-import] [name=mode][value=merge]');
 await page.click('[data-trip-import] button[type=submit]');
 await page.waitForTimeout(2000);
 if (await page.locator('[name=id]').isVisible().catch(() => false)) {
  await page.fill('[name=id]', 'amy'); await page.fill('[name=password]', 'pw12345678'); await page.click('[data-tg-form=login] button'); await page.waitForTimeout(1000);
 }
 await page.goto(base + '/#explore'); await page.waitForTimeout(600);
 const explore = await page.locator('#app').innerText();
 assert(explore.includes('二條市場') && explore.includes('大通公園'), 'merged place missing or old place lost');
 await page.goto(base + '/#plan?day=1'); await page.waitForTimeout(600);
 const plan1 = await page.locator('#app').innerText();
 assert(plan1.includes('二條市場') && !plan1.includes('睇雪像'), 'day 1 was not replaced by the merge');
 await page.goto(base + '/#hotels'); await page.waitForTimeout(500);
 assert((await page.locator('#app').innerText()).includes('測試酒店'), 'hotel lost in merge');
 console.log('✓ merge import adds places, replaces the day plan and keeps existing data');
 assert.deepEqual(errors, [], 'page errors: ' + errors.join('; '));
 console.log('Import checks passed.');
} finally {
 await browser.close(); server.close();
}
