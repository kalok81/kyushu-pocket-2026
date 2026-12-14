// Web pages the travellers paste: fetched safely, and the facts they carry.
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { HttpsError } from 'firebase-functions/v2/https';
import { decodePath } from './base.js';

// Only public http(s) addresses on ports 80/443 are fetched (no private or local networks), at most 4 redirects,
// 3 MB, 15 s.
const privateIp = ip => {
 if (isIP(ip) === 6) {
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return privateIp(l.slice(7));
  return l === '::' || l === '::1' || /^f[cd]/.test(l) || l.startsWith('fe80');
 }
 const [a, b] = ip.split('.').map(Number);
 return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
};
export async function safeFetch(link, maxBytes = 3e6) {
 let url = new URL(link);
 for (let hop = 0; hop < 5; hop++) {
  if (!['http:', 'https:'].includes(url.protocol) || (url.port && !['80', '443'].includes(url.port))) throw new HttpsError('invalid-argument', '只支援一般 http／https 網址。');
  const addrs = await lookup(url.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new HttpsError('invalid-argument', '未能開啟這個網址。');
  const res = await fetch(url, {
   redirect: 'manual',
   headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PocketTravel/1.0)', Accept: 'text/html,image/*;q=0.9,*/*;q=0.5', 'Accept-Language': 'ja,zh-TW;q=0.9,en;q=0.7' },
   signal: AbortSignal.timeout(15_000),
  });
  const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
  if (next) { url = new URL(next, url); continue; }
  if (!res.ok)
   throw new HttpsError('not-found', [401, 403, 429].includes(res.status) || res.headers.get('server') === 'cloudflare'
    ? `這個網站不讓程式讀取（${res.status}）。請在手機截圖後直接貼上，AI 會讀截圖。`
    : `網頁未能開啟（${res.status}）。可以截圖後直接貼上。`);
  const chunks = []; let size = 0;
  for await (const c of res.body) { size += c.length; if (size > maxBytes) throw new HttpsError('invalid-argument', '網頁或圖片太大。'); chunks.push(c); }
  return { url, type: res.headers.get('content-type') || '', buf: Buffer.concat(chunks) };
 }
 throw new HttpsError('invalid-argument', '網址轉址太多次。');
}
const codePoint = n => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const webUrl = (u, base) => { try { return new URL(u, base).href; } catch { return ''; } };
export const decodeEntities = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|#39);/gi, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[e.toLowerCase()] ?? codePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
// The page's product facts: Open Graph / product meta tags, JSON-LD Product, <title>, and the start of its text.
export function pageFacts(html, base) {
 const meta = k => { const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*>`, 'i'))?.[0]; return m ? decodeEntities(m.match(/content=["']([^"']*)/i)?.[1] || '') : ''; };
 let product = null;
 for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
  try {
   const walk = v => (Array.isArray(v) ? v.flatMap(walk) : v && typeof v === 'object' ? [v, ...walk(v['@graph'] || [])] : []);
   product ??= walk(JSON.parse(m[1])).find(x => [].concat(x['@type']).includes('Product'));
  } catch {}
 }
 const offer = [].concat(product?.offers || [])[0] || {};
 const image = [].concat(product?.image || [])[0];
 // Pages without image tags: the first product-looking <img> (not logos, icons or banners).
 const imgs = [...html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi)].map(m => decodeEntities(m[1])).filter(u => !/logo|icon|sprite|banner|btn|button|common|header|footer|sns|badge|loading|blank/i.test(u));
 const firstImg = imgs.find(u => /product|item|goods|upload|img\/|images\//i.test(u)) || imgs[0] || '';
 // The product's own picture first: JSON-LD, then an <img> named after the page (…/details/cleandental_premium-cool/ →
 // cleandental_premium-cool_9B180_main.jpg), then the share image unless it is the site's own for every page
 // (…/common/ogp.jpg, a logo), which comes last.
 const slug = decodePath(base.pathname.split('/').filter(Boolean).pop() || '').replace(/\.\w+$/, '').toLowerCase();
 const named = slug.length >= 4 && !/^(index|detail|details|item|product|products|goods)$/.test(slug) ? imgs.find(u => u.toLowerCase().includes(slug)) : '';
 const share = meta('og:image') || meta('twitter:image'), siteWide = /ogp|og[-_]?image|common|default|logo|share|site[-_]?image|noimage/i.test(share);
 const picture = (typeof image === 'string' ? image : image?.url) || named || (siteWide ? '' : share) || firstImg || share;
 const text = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
 return {
  site: meta('og:site_name') || base.hostname,
  title: (product?.name || meta('og:title') || decodeEntities(html.match(/<title[^>]*>([^<]*)/i)?.[1] || '')).trim().slice(0, 200),
  description: String(product?.description || meta('og:description') || meta('description')).trim().slice(0, 600),
  brand: String(product?.brand?.name || product?.brand || '').slice(0, 80),
  price: String(offer.price || meta('product:price:amount') || '').slice(0, 30),
  currency: String(offer.priceCurrency || meta('product:price:currency') || '').slice(0, 10),
  picture: picture ? webUrl(decodeEntities(String(picture)), base) : '',
  text: decodeEntities(text).trim().slice(0, 3000),
 };
}
export const decodeHtml = ({ buf, type }) => {
 const cs = (type.match(/charset=([\w-]+)/i)?.[1] || buf.subarray(0, 4000).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || 'utf-8').toLowerCase();
 try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString('utf8'); }
};
// The one place a page is about, from its own data (JSON-LD, as on Tabelog, hotel and shop pages):
// { name, address, lat, lng } (lat and lng null when not given), or null when there is none or more than one.
export function pagePlace(html) {
 const found = new Map();
 const walk = v => (Array.isArray(v) ? v.flatMap(walk) : v && typeof v === 'object' ? [v, ...walk(v['@graph'] || [])] : []);
 for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
  let nodes = [];
  try { nodes = walk(JSON.parse(m[1])); } catch {}
  for (const x of nodes) {
   // a publisher's own address, or an event's, is not the place
   if (typeof x.name !== 'string' || !x.name.trim() || [].concat(x['@type']).some(t => /Organization|Corporation|Person|Event|Article|WebSite|WebPage|Product/.test(t))) continue;
   const geo = [].concat(x.geo || [])[0], a = [].concat(x.address || [])[0];
   const lat = parseFloat(geo?.latitude), lng = parseFloat(geo?.longitude), at = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng);
   const address = decodeEntities(typeof a === 'string' ? a : [a?.addressRegion, a?.addressLocality, a?.streetAddress].filter(s => typeof s === 'string' && s.trim().length > 1).join(' ')).trim().slice(0, 150);
   const exact = at || (typeof a === 'string' ? a.trim() : String(a?.streetAddress || '').trim());
   if (exact) found.set(decodeEntities(x.name).trim(), { name: decodeEntities(x.name).trim().slice(0, 100), address, lat: at ? lat : null, lng: at ? lng : null });
  }
 }
 return found.size === 1 ? [...found.values()][0] : null;
}
