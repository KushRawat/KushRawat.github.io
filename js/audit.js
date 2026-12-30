// Audit your site: runs Google PageSpeed Insights (Lighthouse on a simulated
// phone) for any public URL, then turns the report into plain advice.
// Everything happens in the visitor's browser; nothing is stored or sent to me.

// Browser API key for the PageSpeed Insights API. Create it in Google Cloud and
// restrict it to this site's HTTP referrer and to the PageSpeed Insights API.
// Without a key Google's shared quota is used, which is almost always exhausted.
const PSI_KEY = '';
const ENDPOINT = 'https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed';
const CATEGORIES = ['performance', 'seo', 'accessibility', 'best-practices'];
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const TIMEOUT_MS = 90000;

const section = document.getElementById('audit');
const form = document.getElementById('auditForm');
const input = document.getElementById('auditUrl');
const goBtn = document.getElementById('auditGo');
const sampleBtn = document.getElementById('auditSample');
const statusEl = document.getElementById('auditStatus');
const resultEl = document.getElementById('auditResult');

/* ---------- what each failing check means, in plain words ----------
   Lighthouse audits that describe the same problem are grouped, so a visitor
   sees one finding per problem. `weight` ranks checks that have no time
   estimate; speed checks are ranked by the time Lighthouse says they cost. */
const FINDINGS = [
  { ids: ['is-on-https'], weight: 5000,
    title: 'The page is not served over HTTPS',
    fix: 'Browsers mark it as not secure and Google ranks it lower. Install a certificate and redirect every HTTP address to HTTPS.' },
  { ids: ['is-crawlable', 'http-status-code'], weight: 5000,
    title: 'Search engines are blocked from this page',
    fix: 'A noindex tag, a robots rule or an error status is keeping it out of Google. Remove the block unless it is there on purpose.' },
  { ids: ['document-title'], weight: 1500,
    title: 'The page has no title tag',
    fix: 'The title is the headline people see in Google. Write one that names what the page offers, in under 60 characters.' },
  { ids: ['meta-description'], weight: 800,
    title: 'There is no meta description',
    fix: 'Google then writes its own snippet from random page text. Add one or two sentences that say what the page is and why to click.' },
  { ids: ['server-response-time', 'document-latency-insight', 'redirects'], base: 200,
    title: 'The server is slow to answer',
    fix: 'Everything else waits on this first response. Add page caching or a CDN in front of the server, and remove redirect hops.' },
  { ids: ['render-blocking-insight', 'render-blocking-resources'], base: 150,
    title: 'CSS or scripts hold up the first paint',
    fix: 'The browser cannot draw anything until these files arrive. Inline the small critical styles and load the rest without blocking.' },
  { ids: ['image-delivery-insight', 'uses-responsive-images', 'modern-image-formats', 'uses-optimized-images', 'offscreen-images', 'efficient-animated-content'], base: 150,
    title: 'Images are heavier than they need to be',
    fix: 'Serve each image at the size it is shown, in WebP or AVIF, and lazy-load the ones below the first screen.' },
  { ids: ['largest-contentful-paint-element', 'lcp-discovery-insight', 'prioritize-lcp-image', 'lcp-lazy-loaded'], base: 150,
    title: 'The main image or headline shows up late',
    fix: 'This is the moment the page feels loaded. Preload that image, never lazy-load it, and keep it out of sliders and scripts.' },
  { ids: ['unused-javascript', 'duplicated-javascript', 'duplicated-javascript-insight', 'legacy-javascript', 'legacy-javascript-insight', 'unminified-javascript'], base: 100,
    title: 'The page ships JavaScript it does not use',
    fix: 'Phones have to download and parse all of it. Remove unused plugins and libraries, and load the rest only on pages that need it.' },
  { ids: ['third-parties-insight', 'third-party-summary', 'bootup-time', 'mainthread-work-breakdown', 'total-blocking-time'], base: 100,
    title: 'Scripts keep the page busy after it appears',
    fix: 'Taps and scrolling feel stuck while they run. Delay chat widgets, pixels and trackers until the page is idle or the visitor interacts.' },
  { ids: ['unused-css-rules', 'unminified-css'], base: 60,
    title: 'Most of the CSS on this page is never used',
    fix: 'Ship only the styles this page needs and minify them.' },
  { ids: ['cls-culprits-insight', 'layout-shifts', 'unsized-images', 'cumulative-layout-shift'], base: 250,
    title: 'The layout jumps while the page loads',
    fix: 'People tap the wrong thing when content moves. Give images and embeds fixed dimensions and reserve space for banners and fonts.' },
  { ids: ['uses-text-compression'], base: 120,
    title: 'Text files are sent uncompressed',
    fix: 'Turn on Brotli or gzip on the server. It is a one-line setting and cuts HTML, CSS and JavaScript size by around two thirds.' },
  { ids: ['cache-insight', 'uses-long-cache-ttl'], base: 60,
    title: 'Returning visitors re-download everything',
    fix: 'Set long cache lifetimes on images, fonts, CSS and JavaScript so a second visit loads from the device.' },
  { ids: ['font-display', 'font-display-insight'], base: 60,
    title: 'Text stays invisible while fonts load',
    fix: 'Add font-display: swap so the text shows straight away in a fallback font.' },
  { ids: ['robots-txt'], weight: 120,
    title: 'robots.txt has a line crawlers do not recognise',
    fix: 'Google skips lines it does not know, so this is harmless if the line is deliberate (some newer AI-agent directives are). Check it is not a typo hiding a real rule.' },
  { ids: ['canonical'], weight: 500,
    title: 'The canonical tag points somewhere wrong',
    fix: 'It tells Google which address is the real one. Point it at this page\'s own final URL.' },
  { ids: ['crawlable-anchors', 'link-text'], weight: 350,
    title: 'Some links cannot be followed or say nothing',
    fix: 'Use real links with an address, and link text that names the destination instead of "click here".' },
  { ids: ['image-alt'], weight: 400,
    title: 'Images are missing alt text',
    fix: 'Screen readers and Google Images rely on it. Describe what each meaningful image shows.' },
  { ids: ['color-contrast'], weight: 350,
    title: 'Some text is hard to read against its background',
    fix: 'Low contrast fails on phones in daylight and for many visitors. Darken the text or lighten the background until it passes.' },
  { ids: ['button-name', 'link-name', 'label', 'html-has-lang', 'heading-order', 'target-size'], weight: 300,
    title: 'Parts of the page are hard to use with assistive tools',
    fix: 'Name every button and link, label every form field, and keep tap targets large enough for a thumb.' },
  { ids: ['errors-in-console', 'deprecations'], weight: 250,
    title: 'The page throws errors in the browser',
    fix: 'Errors usually mean a feature is silently broken for some visitors. Open the console, fix them, and remove dead scripts.' },
];

const failing = (audit) =>
  audit && typeof audit.score === 'number' && audit.score < 0.9 &&
  !['informative', 'notApplicable', 'manual'].includes(audit.scoreDisplayMode);

function costOf(audit) {
  const s = audit.metricSavings || {};
  return (s.LCP || 0) + (s.FCP || 0) + (s.TBT || 0) * 2 + (s.CLS || 0) * 2000;
}

function pickFindings(lhr) {
  const audits = lhr.audits || {};
  const out = [];
  for (const f of FINDINGS) {
    const hits = f.ids.map((id) => audits[id]).filter(failing);
    if (!hits.length) continue;
    const cost = Math.max(...hits.map(costOf));
    out.push({ ...f, rank: f.weight != null ? f.weight : Math.max(cost, f.base || 0) });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, 3);
}

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function normalizeUrl(raw) {
  let v = (raw || '').trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  let u;
  try { u = new URL(v); } catch { return null; }
  const host = u.hostname;
  if (!host.includes('.') || /\s/.test(host)) return null;
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return null;
  return u.href;
}

const tone = (score) => (score >= 90 ? 'good' : score >= 50 ? 'mid' : 'poor');

function ring(label, score01) {
  const score = Math.round((score01 || 0) * 100);
  const r = 26, c = 2 * Math.PI * r;
  return `
    <li class="audit__score audit__score--${tone(score)}">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="${r}" class="audit__track" />
        <circle cx="32" cy="32" r="${r}" class="audit__arc" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - score / 100)).toFixed(1)}" />
      </svg>
      <b>${score}</b>
      <span>${label}</span>
    </li>`;
}

function metric(label, value, hint) {
  return value ? `<li><span>${label}</span><b>${esc(value)}</b>${hint ? `<i>${hint}</i>` : ''}</li>` : '';
}

/* ---------- render ---------- */
function render(lhr, { sample = false } = {}) {
  const cats = lhr.categories || {};
  const a = lhr.audits || {};
  const url = lhr.finalUrl || lhr.finalDisplayedUrl || lhr.requestedUrl || '';
  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {}
  const perf = Math.round((cats.performance?.score || 0) * 100);
  const verdict = perf >= 90 ? 'This page is already fast on a phone.'
    : perf >= 50 ? 'This page works on a phone, with clear room to get faster.'
    : 'This page is slow on a phone.';
  const when = lhr.fetchTime ? new Date(lhr.fetchTime).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const weight = a['total-byte-weight']?.numericValue;
  const requests = a['network-requests']?.details?.items?.length;
  const findings = pickFindings(lhr);

  const scores = { performance: perf, seo: Math.round((cats.seo?.score || 0) * 100),
    accessibility: Math.round((cats.accessibility?.score || 0) * 100), best: Math.round((cats['best-practices']?.score || 0) * 100) };
  const mailBody = [
    `Page: ${url}`,
    `Scores on a simulated phone: performance ${scores.performance}, SEO ${scores.seo}, accessibility ${scores.accessibility}, best practices ${scores.best}.`,
    findings.length ? 'Top fixes:' : '',
    ...findings.map((f, i) => `${i + 1}. ${f.title}`),
    '', 'I would like to talk about fixing these.',
  ].filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
  const mailto = `mailto:rawatkush0704@gmail.com?subject=${encodeURIComponent('Site audit: ' + host)}&body=${encodeURIComponent(mailBody)}`;

  resultEl.innerHTML = `
    <header class="audit__head">
      <h3 tabindex="-1" id="auditHeading">Report for ${esc(host)}</h3>
      <p class="mono">${sample ? 'sample report · ' : ''}simulated phone on slow 4G${when ? ' · ' + esc(when) : ''} · Lighthouse ${esc((lhr.lighthouseVersion || '').split('.')[0])}</p>
      <p class="audit__verdict">${verdict}</p>
    </header>
    <ul class="audit__scores">
      ${ring('Performance', cats.performance?.score)}
      ${ring('SEO', cats.seo?.score)}
      ${ring('Accessibility', cats.accessibility?.score)}
      ${ring('Best practices', cats['best-practices']?.score)}
    </ul>
    <ul class="audit__metrics mono">
      ${metric('Main content visible', a['largest-contentful-paint']?.displayValue, 'good is under 2.5 s')}
      ${metric('Layout shift', a['cumulative-layout-shift']?.displayValue, 'good is under 0.1')}
      ${metric('Blocked time', a['total-blocking-time']?.displayValue, 'good is under 200 ms')}
      ${metric('Page weight', weight ? (weight / 1048576).toFixed(1) + ' MB' : '')}
      ${metric('Requests', requests ? String(requests) : '')}
    </ul>
    <div class="audit__fixes">
      <h4>What I'd fix first</h4>
      ${findings.length ? `<ol>${findings.map((f) => `<li><b>${esc(f.title)}</b><span>${esc(f.fix)}</span></li>`).join('')}</ol>`
        : '<p>Nothing major shows up in this lab test. The next step would be real-visitor data from Search Console and analytics, which a lab test cannot see.</p>'}
    </div>
    <p class="audit__cta">
      <a class="btn btn--primary" href="${mailto}">Email me this report</a>
      <button class="btn btn--ghost" type="button" id="auditAgain">Check another page</button>
    </p>
    <p class="audit__small">One lab run on a simulated mid-range phone. Scores move a few points between runs, and real visitors on fast connections will see better numbers.</p>`;
  resultEl.hidden = false;
  document.getElementById('auditAgain').addEventListener('click', () => {
    resultEl.hidden = true; statusEl.textContent = ''; input.value = ''; input.focus();
  });
  document.getElementById('auditHeading').focus({ preventScroll: true });
  resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ---------- run ---------- */
let running = false;
let ticker = null;

function setBusy(on, host) {
  running = on;
  goBtn.disabled = on;
  sampleBtn.disabled = on;
  goBtn.textContent = on ? 'Running…' : 'Run audit';
  clearInterval(ticker);
  if (on) {
    const t0 = Date.now();
    const tick = () => { statusEl.textContent = `Loading ${host} on a simulated phone. ${Math.round((Date.now() - t0) / 1000)}s`; };
    tick();
    ticker = setInterval(tick, 1000);
  }
}

function fail(message) {
  statusEl.innerHTML = `${esc(message)} <a href="mailto:rawatkush0704@gmail.com?subject=${encodeURIComponent('Site audit request')}">Email me the URL</a> and I'll send the audit by hand.`;
}

async function run(url) {
  if (running) return;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const cacheKey = 'audit:' + url;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) { statusEl.textContent = ''; render(JSON.parse(cached)); return; }
  } catch {}
  resultEl.hidden = true;
  setBusy(true, host);
  const params = new URLSearchParams({ url, strategy: 'mobile' });
  CATEGORIES.forEach((c) => params.append('category', c));
  if (PSI_KEY) params.set('key', PSI_KEY);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ENDPOINT}?${params}`, { signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data.error?.code || res.status;
      setBusy(false);
      if (code === 429) return fail("Google's speed checker has hit its limit for today.");
      if (code === 400) return fail("Google couldn't load that page. Check the address is public and spelled correctly.");
      return fail('The speed checker returned an error.');
    }
    const lhr = data.lighthouseResult;
    if (!lhr || !lhr.categories?.performance || (lhr.runtimeError && lhr.runtimeError.code && lhr.runtimeError.code !== 'NO_ERROR')) {
      setBusy(false);
      return fail("Google couldn't finish loading that page.");
    }
    // keep only what the report needs, so it fits in session storage
    const slim = { finalUrl: lhr.finalUrl || data.id || url, fetchTime: lhr.fetchTime, lighthouseVersion: lhr.lighthouseVersion,
      categories: lhr.categories, audits: {} };
    for (const [id, v] of Object.entries(lhr.audits || {})) {
      slim.audits[id] = { score: v.score, scoreDisplayMode: v.scoreDisplayMode, displayValue: v.displayValue, numericValue: v.numericValue, metricSavings: v.metricSavings };
    }
    const reqItems = lhr.audits?.['network-requests']?.details?.items;
    if (reqItems) slim.audits['network-requests'].details = { items: new Array(reqItems.length).fill(0) };
    try { sessionStorage.setItem(cacheKey, JSON.stringify(slim)); } catch {}
    setBusy(false);
    statusEl.textContent = '';
    render(slim);
  } catch (err) {
    setBusy(false);
    fail(err.name === 'AbortError' ? 'The check took too long and was stopped.' : "The speed checker couldn't be reached.");
  } finally {
    clearTimeout(timer);
  }
}

async function showSample() {
  if (running) return;
  try {
    const res = await fetch('assets/data/sample-audit.json');
    const data = await res.json();
    statusEl.textContent = '';
    render(data.lighthouseResult, { sample: true });
  } catch {
    statusEl.textContent = "The sample report couldn't be loaded.";
  }
}

/* ---------- wire up ---------- */
// The tool only appears once a key is set (or when previewing locally), so
// visitors never meet a checker that is out of quota.
if (section && (PSI_KEY || LOCAL)) {
  section.hidden = false;
  document.querySelectorAll('[data-audit-link]').forEach((el) => { el.hidden = false; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = normalizeUrl(input.value);
    if (!url) {
      statusEl.textContent = 'Enter a public web address, like yourwebsite.com.';
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    run(url);
  });
  sampleBtn.addEventListener('click', showSample);
}

// exposed for tests
window.__audit = { pickFindings, normalizeUrl, render };
