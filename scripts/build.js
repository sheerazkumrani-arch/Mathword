// MathToWord build script (no extra packages needed).
// Vercel runs this on every deploy: node scripts/build.js
// It copies the site to dist/, adds SEO extras automatically, and checks for SEO problems.
// Your source .html files are NOT changed by this script.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'seo.config.json'), 'utf8'));
const SITE = cfg.site.url.replace(/\/$/, '');
const TODAY = new Date().toISOString().slice(0, 10);

const problems = []; // {level:'ERROR'|'WARNING', page, msg}
const err = (page, msg) => problems.push({ level: 'ERROR', page, msg });
const warn = (page, msg) => problems.push({ level: 'WARNING', page, msg });

// ---------- helpers ----------
function rmrf(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const text = h => h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
const get = (h, re) => { const m = h.match(re); return m ? m[1] : ''; };
const slugOf = f => f === 'index.html' ? '' : f.replace(/\.html$/, '');
const urlOf = f => SITE + '/' + slugOf(f);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const niceDate = d => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]} ${y}`; };
const ld = obj => '<script type="application/ld+json">' + JSON.stringify(obj) + '</script>';

// ---------- 1. copy static files ----------
rmrf(DIST);
fs.mkdirSync(DIST);
const SKIP = new Set(['dist', 'scripts', 'node_modules', 'seo-proposals', 'backups', '.git', '.github', '.vercel',
  'package.json', 'package-lock.json', 'vercel.json', 'seo.config.json', 'README.md', '.gitignore']);
for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
  if (e.name.endsWith('.md')) continue;
  const s = path.join(ROOT, e.name);
  if (e.isDirectory()) copyDir(s, path.join(DIST, e.name));
  else if (!e.name.endsWith('.html')) fs.copyFileSync(s, path.join(DIST, e.name));
}

// ---------- 2. process HTML pages ----------
const htmlFiles = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const isVerification = f => /^google[0-9a-f]+\.html$/i.test(f) || /^yandex_/i.test(f);
const pages = []; // indexable pages

const org = { '@type': 'Organization', '@id': SITE + '/#org', name: cfg.site.name, url: SITE + '/', logo: SITE + '/favicon.svg' };
const person = { '@type': 'Person', '@id': SITE + '/#author', name: cfg.site.author, url: SITE + cfg.site.authorUrl };

for (const f of htmlFiles) {
  let h = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (isVerification(f)) { fs.writeFileSync(path.join(DIST, f), h); continue; } // never touch verification files
  const noindex = /<meta[^>]+name="robots"[^>]+noindex/i.test(h);
  if (f === '404.html' || noindex) {
    if (f === '404.html' && !noindex) warn(f, 'The 404 page should have <meta name="robots" content="noindex">.');
    if (/rel="canonical"/.test(h)) warn(f, 'A noindex page should not have a canonical tag. Remove it.');
    fs.writeFileSync(path.join(DIST, f), h);
    continue;
  }
  const info = cfg.pages[f];
  if (!info) warn(f, 'This page is new and is not listed in seo.config.json. I treated it as a "guide" with today\'s date. Please add a line for it.');
  const type = (info && info.type) || 'guide';
  const updated = (info && info.updated) || TODAY;
  const url = urlOf(f) || SITE + '/';
  const canonicalUrl = f === 'index.html' ? SITE + '/' : url;

  const title = text(get(h, /<title>([\s\S]*?)<\/title>/i));
  const desc = get(h, /<meta\s+name="description"\s+content="([^"]*)"/i);
  const h1s = h.match(/<h1[\s>]/gi) || [];
  const h1 = text(get(h, /<h1[^>]*>([\s\S]*?)<\/h1>/i));

  // canonical: add if missing, fix if wrong
  const canon = get(h, /<link\s+rel="canonical"\s+href="([^"]*)"/i);
  if (!canon) { h = h.replace('</head>', `<link rel="canonical" href="${canonicalUrl}"></head>`); warn(f, 'No canonical tag was found, so the build added one.'); }
  else if (canon !== canonicalUrl) { h = h.replace(canon, canonicalUrl); warn(f, `The canonical tag pointed to ${canon}. The build changed it to ${canonicalUrl}. Please fix it in the source file too.`); }

  // schema (only add, never remove the page's own schema)
  const add = [];
  if (f === 'index.html') {
    add.push({ '@context': 'https://schema.org', '@graph': [
      org,
      { '@type': 'WebSite', '@id': SITE + '/#website', name: cfg.site.name, url: SITE + '/', inLanguage: 'en', publisher: { '@id': SITE + '/#org' } }
    ] });
  } else {
    add.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: h1 || title, item: url }
    ] });
  }
  if (type === 'guide') {
    add.push({ '@context': 'https://schema.org', '@type': 'Article', headline: (h1 || title).slice(0, 110), description: desc,
      url, mainEntityOfPage: url, inLanguage: 'en', datePublished: (info && info.published) || cfg.site.published,
      dateModified: updated, author: person, publisher: org });
    // visible breadcrumb + author line + updated date (only if not already there)
    if (!/class="crumbs"/.test(h)) h = h.replace(/(<main[^>]*>)\s*(<h1)/i, `$1<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <span>${esc(h1 || title)}</span></nav>$2`);
    if (!/class="byline"/.test(h)) h = h.replace(/(<\/h1>)/i, `$1<p class="byline">By <a href="${cfg.site.authorUrl}">${esc(cfg.site.author)}</a> &middot; Updated <time datetime="${updated}">${niceDate(updated)}</time></p>`);
  }
  h = h.replace('</head>', add.map(ld).join('') + '</head>');

  // ---- checks for this page ----
  if (!title) err(f, 'The page has no <title>.');
  else if (title.length > 60) warn(f, `The title is ${title.length} characters. Google may cut it after about 60.`);
  else if (title.length < 25) warn(f, `The title is only ${title.length} characters. A slightly longer, clearer title helps.`);
  if (!desc) err(f, 'The page has no meta description.');
  else if (desc.length > 160) warn(f, `The meta description is ${desc.length} characters. Keep it under 160.`);
  else if (desc.length < 70) warn(f, `The meta description is short (${desc.length} characters). Aim for 70 to 160.`);
  if (h1s.length !== 1) err(f, `The page should have exactly one H1 heading. It has ${h1s.length}.`);
  const main = get(h, /<main[^>]*>([\s\S]*?)<\/main>/i);
  const words = text(main).split(' ').filter(Boolean).length;
  if (words < 300 && type === 'guide') warn(f, `This guide has only about ${words} words. It may look "thin" to Google. See seo-proposals/.`);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(h)) err(f, 'The page contains a hidden broken character (for example from "\\f" in text). Find it and fix it.');
  for (const img of h.match(/<img\b[^>]*>/gi) || []) {
    if (!/\balt="/.test(img)) warn(f, 'An image has no alt text: ' + img.slice(0, 80));
    if (!/\bwidth="/.test(img) || !/\bheight="/.test(img)) warn(f, 'An image has no width/height (can make the page jump while loading): ' + img.slice(0, 80));
  }
  for (const m of h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || []) {
    try { JSON.parse(m.replace(/^<script[^>]*>|<\/script>$/g, '')); } catch (e) { err(f, 'A schema (JSON-LD) block is broken and cannot be read.'); }
  }
  fs.writeFileSync(path.join(DIST, f), h);
  pages.push({ f, url: canonicalUrl, title, desc, updated, type, h });
}

// ---------- 3. robots.txt, sitemap.xml, llms.txt ----------
let robots = fs.existsSync(path.join(ROOT, 'robots.txt')) ? fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8') : 'User-agent: *\nAllow: /\n';
if (/Disallow:\s*\/\s*$/m.test(robots)) err('robots.txt', 'robots.txt blocks the whole site (Disallow: /). Google cannot crawl anything.');
if (!/Sitemap:/i.test(robots)) robots = robots.trim() + `\n\nSitemap: ${SITE}/sitemap.xml\n`;
fs.writeFileSync(path.join(DIST, 'robots.txt'), robots);

const order = p => (p.f === 'index.html' ? 0 : p.type === 'guide' ? 1 : 2);
pages.sort((a, b) => order(a) - order(b) || a.f.localeCompare(b.f));
const sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  pages.map(p => `  <url><loc>${p.url}</loc><lastmod>${p.updated}</lastmod></url>`).join('\n') + '\n</urlset>\n';
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sm);

const home = pages.find(p => p.f === 'index.html');
const llms = `# ${cfg.site.name}\n\n> ${home ? home.desc : ''}\n\n` +
  `Made by ${cfg.site.author}. The tool runs in the browser; pasted text is not uploaded.\n\n## Guides\n\n` +
  pages.filter(p => p.type === 'guide').map(p => `- [${p.title}](${p.url}): ${p.desc}`).join('\n') +
  `\n\n## Site\n\n` + pages.filter(p => p.type !== 'guide').map(p => `- [${p.title}](${p.url}): ${p.desc}`).join('\n') + '\n';
fs.writeFileSync(path.join(DIST, 'llms.txt'), llms);

// ---------- 4. whole-site checks ----------
const exists = href => {
  const clean = decodeURI(href.split('#')[0].split('?')[0]);
  if (clean === '/' ) return fs.existsSync(path.join(DIST, 'index.html'));
  if (clean.startsWith('/_vercel/')) return true; // Vercel Analytics, added by Vercel
  const p = path.join(DIST, clean);
  return fs.existsSync(p) && fs.statSync(p).isFile() || fs.existsSync(p + '.html') || fs.existsSync(path.join(p, 'index.html'));
};
const linkedTo = new Set();
for (const f of fs.readdirSync(DIST).filter(x => x.endsWith('.html'))) {
  const h = fs.readFileSync(path.join(DIST, f), 'utf8');
  for (const m of h.matchAll(/(?:href|src)="([^"]+)"/g)) {
    let u = m[1];
    if (u.startsWith(SITE)) u = u.slice(SITE.length) || '/';
    if (!u.startsWith('/') || u.startsWith('//')) continue;
    if (!exists(u)) err(f, `Broken internal link: ${u} (this file does not exist).`);
    if (/\.html($|#)/.test(u) && !u.startsWith('/google')) warn(f, `Link ${u} uses ".html". Use the short address without .html.`);
    if (f !== slugOf(u.replace(/^\//, '')) + '.html') linkedTo.add(u.split('#')[0].replace(/\/$/, '') || '/');
  }
}
for (const p of pages) {
  const u = '/' + slugOf(p.f);
  if (p.f !== 'index.html' && !linkedTo.has(u)) warn(p.f, 'Orphan page: no other page links to it. Add a link from the menu, footer or a related guide.');
}
const seen = (key, label) => { const m = {}; for (const p of pages) { if (!p[key]) continue; (m[p[key]] = m[p[key]] || []).push(p.f); }
  for (const k in m) if (m[k].length > 1) warn(m[k].join(', '), `These pages share the same ${label}. Each page needs its own.`); };
seen('title', 'title'); seen('desc', 'meta description');
if (!fs.readdirSync(DIST).some(isVerification)) warn('site', 'No Google verification file found. Did it get deleted?');

// ---------- 5. report ----------
const errors = problems.filter(p => p.level === 'ERROR'), warnings = problems.filter(p => p.level === 'WARNING');
console.log('\n===== MathToWord SEO check =====');
console.log(`Pages in sitemap: ${pages.length}  |  Errors: ${errors.length}  |  Warnings: ${warnings.length}`);
for (const p of [...errors, ...warnings]) console.log(`${p.level === 'ERROR' ? '[ERROR]  ' : '[WARNING]'} ${p.page}: ${p.msg}`);
if (!problems.length) console.log('Everything looks good.');
console.log('Files made: dist/sitemap.xml, dist/robots.txt, dist/llms.txt\n');
// Errors stop the deploy only if you set SEO_STRICT=1 in Vercel. Otherwise you only get warnings.
if (errors.length && process.env.SEO_STRICT === '1') { console.log('Stopping the build because SEO_STRICT=1 and there are errors.'); process.exit(1); }
