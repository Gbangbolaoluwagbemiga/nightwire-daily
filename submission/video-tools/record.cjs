// Drives the real Nightwire Daily client (local harness) like a person would, and records it.
// Session A: the feed card full screen (1920x1080). Session B: the game on a phone (824x1784).
// Writes raw/A.webm, raw/B.webm and marks.json (scene start times in seconds from each video's start).
const { chromium } = require('/Users/mac/.npm/_npx/8922b7802a35a3dc/node_modules/playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const DIR = __dirname;
const L = JSON.parse(fs.readFileSync(path.join(DIR, 'lines.json'), 'utf8'));
const LIVE = JSON.parse(fs.readFileSync(path.join(DIR, 'live.json'), 'utf8'));
const dur = (id) => L.find((l) => l.id === id).dur + 0.9;
const B = 'http://localhost:8790';
const ME = 'Oluwagbemiga17';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const marks = {};
const flashes = { A: [], B: [] };
const FLASH = (page) => page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:14px;height:14px;background:#ff00ff;z-index:2147483647;pointer-events:none'; document.documentElement.appendChild(d); setTimeout(() => d.remove(), 170); }).catch(() => {});


async function api(u, p, body) {
  const r = await fetch(`${B}/api/${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `u=${u}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
async function liveHit(u) { await api(u, 'start', {}); await api(u, 'run', { actions: LIVE[u], ranked: true }); }

// a visible fingertip that follows the pointer, and pulses on press
const FINGER = () => {
  const css = `#__f{position:fixed;left:0;top:0;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.28);border:3px solid rgba(255,255,255,.85);box-shadow:0 0 12px rgba(0,0,0,.5);pointer-events:none;z-index:2147483647;transition:transform .12s, background .12s;opacity:0}
  #__f.on{opacity:1}#__f.down{transform:scale(.72);background:rgba(255,210,94,.55)}`;
  const add = () => {
    if (document.getElementById('__f')) return;
    const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
    const f = document.createElement('div'); f.id = '__f'; document.body.appendChild(f);
    addEventListener('pointermove', (e) => { f.classList.add('on'); f.style.left = e.clientX + 'px'; f.style.top = e.clientY + 'px'; }, true);
    addEventListener('pointerdown', (e) => { f.classList.add('on', 'down'); f.style.left = e.clientX + 'px'; f.style.top = e.clientY + 'px'; }, true);
    addEventListener('pointerup', () => f.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
  try { localStorage.setItem('nw-howto', '1'); } catch {}
};

let pos = { x: 400, y: 1200 };
let TAPLOG = null; // set in session B: (name) => flash + log
async function moveTo(page, x, y, ms = 450) {
  const steps = Math.max(6, Math.min(14, Math.round(ms / 40)));
  // a slight curve, like a thumb
  const sx = pos.x, sy = pos.y, cx = (sx + x) / 2 + (Math.random() - 0.5) * 80, cy = (sy + y) / 2 - 40;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    const px = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * cx + e * e * x;
    const py = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * cy + e * e * y;
    await page.mouse.move(px, py);
    await sleep(ms / steps);
  }
  pos = { x, y };
}
async function tap(page, sel, { pause = 250, ms = 500 } = {}) {
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  const b = await el.boundingBox();
  if (!b) throw new Error('no box ' + sel);
  const x = b.x + b.width / 2 + (Math.random() - 0.5) * Math.min(40, b.width / 4), y = b.y + b.height / 2 + (Math.random() - 0.5) * 12;
  await moveTo(page, x, y, ms);
  await sleep(pause);
  if (TAPLOG) TAPLOG('tap:' + sel);
  await page.mouse.down(); await sleep(90); await page.mouse.up();
}
async function scrollBy(page, dy, ms = 900) {
  const n = Math.round(ms / 30);
  for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy / n); await sleep(30); }
}

// ---------------------------------------------------------------- playing the board
const PICK = (mode) => {
  const n = window.__nw, E = n.E, run = n.RUN;
  const moves = E.listMoves(run.G);
  if (!moves.length) return null;
  const clone = () => {
    const st = run.st;
    return { st: { ...st, charge: st.charge.slice(), ammo: st.ammo.slice(), wtier: st.wtier.slice(), up: st.up.slice(), boss: { ...st.boss } }, G: run.G.map((row) => row.map((g) => ({ c: g.c, sp: g.sp }))), R: E.rng(E.randomSeed()), CR: E.rng(run.CR.s) };
  };
  let best = null, bv = -Infinity;
  for (const m of moves) {
    const sim = clone();
    try { if (!E.playMove(sim, m[0], m[1])) continue; } catch { continue; }
    const d = sim.st.charge.map((v, i) => v - run.st.charge[i]);
    let v;
    if (mode === 'good') { let sp = 0; for (const row of sim.G) for (const g of row) if (g.sp || g.c === E.CORE) sp++; v = d[0] + d[1] * 1.15 + d[2] * 1.1 + d[3] * 0.6 + d[4] * 0.4 + (sim.st.strikes - run.st.strikes) * 7 + sp * 1.6; }
    else v = -(d[3] * 3 + d[4] * 3 + d[0] + d[1] + d[2]) + Math.random();
    v += Math.random() * 0.3;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
};
async function state(page) { return page.evaluate(() => { const S = window.__nw.S; return { phase: S.phase, b: S.bstate, strikes: S.strikes, bz: S.bzLeft, offer: document.getElementById('upgrade').classList.contains('show') }; }); }
async function dragMove(page, mode, ms = 380) {
  const m = await page.evaluate(PICK, mode);
  if (!m) return false;
  const pts = await page.evaluate(([a, b]) => {
    const n = window.__nw, cv = document.getElementById('game');
    const r = cv.getBoundingClientRect(), k = r.width / 390;
    return [[r.left + n.cellX(a[1]) * k, r.top + n.cellY(a[0]) * k], [r.left + n.cellX(b[1]) * k, r.top + n.cellY(b[0]) * k]];
  }, m);
  await moveTo(page, pts[0][0], pts[0][1], ms);
  await sleep(120 + Math.random() * 160);
  if (TAPLOG) TAPLOG('drag');
  await page.mouse.down();
  const steps = 6;
  for (let i = 1; i <= steps; i++) { await page.mouse.move(pts[0][0] + (pts[1][0] - pts[0][0]) * i / steps, pts[0][1] + (pts[1][1] - pts[0][1]) * i / steps); await sleep(18); }
  await page.mouse.up();
  pos = { x: pts[1][0], y: pts[1][1] };
  return true;
}
async function waitIdle(page, maxMs = 20000) {
  const t = Date.now();
  for (;;) { const s = await state(page); if ((s.phase === 'day' && s.b === 'idle') || s.phase !== 'day' || s.offer) return s; if (Date.now() - t > maxMs) return s; await sleep(80); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/Users/mac/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell' });

  // ================================================================ Session A: the feed card, full screen
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: path.join(DIR, 'raw'), size: { width: 1920, height: 1080 } } });
    await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.zoom = '2'; const s = document.createElement('style'); s.textContent = 'main{margin:0 56px 0 auto !important}'; document.head.appendChild(s); }); });
    const page = await ctx.newPage();
    const t0 = Date.now(); const mark = (id) => { marks[id] = { v: 'A', name: id, back: 0 }; flashes.A.push(id); FLASH(page); };
    await page.goto(`${B}/splash.html?u=${ME}`);
    await sleep(2500);
    mark('01'); await sleep(dur('01') * 1000);
    mark('02');
    setTimeout(() => liveHit('nightowl_ng'), 2600);
    setTimeout(() => liveHit('sgt_marmalade'), 6500);
    await sleep(dur('02') * 1000);
    mark('03'); await sleep(dur('03') * 1000 + 300);
    const v = page.video(); await ctx.close(); fs.renameSync(await v.path(), path.join(DIR, 'raw/A.webm'));
  }

  // ================================================================ Session B: the game on a phone
  const ctx = await browser.newContext({ viewport: { width: 824, height: 1784 }, recordVideo: { dir: path.join(DIR, 'raw'), size: { width: 824, height: 1784 } } });
  await ctx.addInitScript(FINGER);
  await ctx.addInitScript(() => { if (location.pathname.includes('splash')) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.zoom = '2'; }); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('ERR', e.message));
  const t0 = Date.now(); TAPLOG = (name) => { flashes.B.push(name); FLASH(page); };
  const mark = (id, back = 0, name = id) => { if (id) marks[id] = { v: 'B', name, back }; flashes.B.push(name); FLASH(page); console.log('flash', name, ((Date.now() - t0) / 1000).toFixed(1)); };
  await page.goto(`${B}/splash.html?u=${ME}`);
  await sleep(2200);
  await moveTo(page, 440, 1400, 600);

  // 04: tap play, the deck
  mark('04');
  await sleep(700);
  await tap(page, '#go', { ms: 700 });
  await page.waitForSelector('#rdPlay', { state: 'visible' });
  await sleep(2200);
  await moveTo(page, 600, 1040, 700);
  await sleep(600);
  await moveTo(page, 420, 940, 600);
  await sleep(Math.max(0, dur('04') * 1000 - 5200));

  // 05: deploy (warned once, then tap again)
  mark('05');
  await tap(page, '#rdPlay', { ms: 600 });
  await sleep(2600);
  await tap(page, '#rdPlay', { ms: 300, pause: 150 });
  await sleep(Math.max(1200, dur('05') * 1000 - 3600));

  // 06: by day, match
  await waitIdle(page);
  mark('06');
  let s;
  const end06 = Date.now() + dur('06') * 1000;
  while (Date.now() < end06) { s = await waitIdle(page); if (s.phase !== 'day') break; await dragMove(page, 'good'); await sleep(500 + Math.random() * 400); }

  // finish the day; film nights. 07 is the first night where both an airstrike and a rocket go off, 08 the drop after it
  let nights = 0, offers = 0, filmed = null, fallback = null;
  const takeDrop = async (name, pickCannon) => {
    mark(null, 0, name);
    await sleep(1800);
    let sel = (await page.locator('.up-card.rec').count()) ? '.up-card.rec' : '.up-card >> nth=0';
    if (pickCannon) { const k = await page.evaluate(() => [...document.querySelectorAll('.up-card')].findIndex((c) => /FIELD CANNON/.test(c.textContent))); if (k >= 0) sel = `.up-card >> nth=${k}`; }
    await tap(page, sel, { ms: 700 });
    await sleep(1500);
    await tap(page, '#upKeep', { ms: 600 });
    await sleep(1400);
  };
  let lastNight = null, pendingBoth = null;
  for (let guard = 0; guard < 2000 && !filmed; guard++) {
    s = await waitIdle(page, 30000);
    if (s.phase === 'over') break;
    if (s.offer) {
      offers++;
      const name = `offer${offers}`;
      if (pendingBoth) filmed = { night: pendingBoth.name, offer: name };
      else if (!fallback && lastNight) fallback = { night: lastNight.name, offer: name };
      await takeDrop(name, !filmed);
      if (offers >= 9 && !filmed) break;
      continue;
    }
    if (s.phase === 'day') { await dragMove(page, 'good', 240); await sleep(260); continue; }
    if (s.phase === 'night') {
      nights++;
      const name = `night${nights}`;
      mark(null, 0.3, name);
      let strike = false, rocket = false;
      // airstrike first, then a rocket while the war machine still stands; count them only if they really fired
      await sleep(1100);
      let st0 = await state(page);
      if (st0.strikes > 0 && await page.locator('#strikeBtn').isVisible()) {
        await tap(page, '#strikeBtn', { ms: 450 }).catch(() => {});
        await sleep(250); strike = (await state(page)).strikes < st0.strikes;
      }
      await sleep(900);
      st0 = await state(page);
      if (strike && st0.bz > 0 && await page.locator('#bzBtn').isVisible()) {
        await tap(page, '#bzBtn', { ms: 420, pause: 120 }).catch(() => {});
        await sleep(250); rocket = (await state(page)).bz < st0.bz;
      }
      console.log(name, 'strike', strike, 'rocket', rocket);
      lastNight = { name, both: strike && rocket };
      if (lastNight.both && !pendingBoth) pendingBoth = lastNight;
      for (let k = 0; k < 500; k++) { const x = await state(page); if (x.phase !== 'night' || x.offer) break; await sleep(100); }
      continue;
    }
    await sleep(200);
  }
  const pick = filmed || fallback;
  console.log('nights', nights, 'offers', offers, 'filmed', JSON.stringify(filmed), 'fallback', JSON.stringify(fallback));
  if (pick) { marks['07'] = { v: 'B', name: pick.night, back: 0.3 }; marks['08'] = { v: 'B', name: pick.offer, back: 0 }; }

  // then play on, carelessly, until the base falls (none of this is used in the video)
  for (let guard = 0; guard < 4000; guard++) {
    s = await state(page);
    if (s.phase === 'over') break;
    if (s.offer) { await page.locator('.up-card >> nth=0').click(); await sleep(300); await page.locator('#upKeep').click(); await sleep(400); continue; }
    if (s.phase === 'day' && s.b === 'idle') { await dragMove(page, 'bad', 120); await sleep(120); continue; }
    await sleep(120);
  }
  // 09: game over (start a beat before the screen lands)
  mark('09', 1.2);
  await sleep(2500);
  await moveTo(page, 400, 1120, 900);
  await sleep(Math.max(800, dur('09') * 1000 - 3400));

  // 10: back to the deck, the Siege took the hit, post to the war room
  mark('10');
  await tap(page, '#menuBtn', { ms: 600 });
  await sleep(1300);
  setTimeout(() => liveHit('vanta_blk'), 1200);
  await tap(page, '#rdPlay', { ms: 700, pause: 400 });
  await sleep(Math.max(1500, dur('10') * 1000 - 2600));

  // 11: vote tomorrow's drop
  mark('11');
  await scrollBy(page, 520, 900);
  await sleep(500);
  await tap(page, '#rdBallot button >> nth=1', { ms: 650, pause: 350 });
  await sleep(Math.max(1200, dur('11') * 1000 - 2700));

  // 12: ghosts
  mark('12');
  await scrollBy(page, -240, 600);
  await tap(page, '#rdGhosts', { ms: 600 });
  await sleep(1800);
  await tap(page, '#rankList li.tap >> nth=0', { ms: 700, pause: 300 });
  await sleep(1500);
  for (let k = 0; k < 4; k++) { const x = await waitIdle(page, 4000); if (x.phase !== 'day') break; await dragMove(page, 'good', 380); await sleep(600); }
  await sleep(600);

  // 13: live duel against kestrel_9, who plays from a second browser that isn't filmed
  await page.goto(`${B}/game.html?u=${ME}`);
  await sleep(2000);
  const octx = await browser.newContext({ viewport: { width: 412, height: 892 } });
  await octx.addInitScript(() => { try { localStorage.setItem('nw-howto', '1'); } catch {} });
  const opp = await octx.newPage();
  await opp.goto(`${B}/game.html?u=kestrel_9`);
  await sleep(1500);
  mark('13');
  await scrollBy(page, 360, 700);
  await tap(page, '#rdQuick', { ms: 650, pause: 300 });
  await sleep(1700);
  await opp.click('#rdQuick');
  const oppLoop = setInterval(() => { opp.evaluate(() => { const n = window.__nw; if (n && n.S.phase === 'day' && n.S.bstate === 'idle') { const ms = n.E.listMoves(n.RUN.G); const m = ms[Math.floor(Math.random() * ms.length)]; if (m) n.startSwap(m[0], m[1]); } }).catch(() => {}); }, 700);
  await sleep(4300);
  for (let k = 0; k < 7; k++) { const x = await waitIdle(page, 4000); if (x.phase !== 'day') break; await dragMove(page, 'good', 360); await sleep(650); }
  clearInterval(oppLoop);
  await octx.close();

  // 14: the leaderboard (fresh open)
  await page.goto(`${B}/game.html?u=${ME}`);
  await sleep(1800);
  mark('14');
  await scrollBy(page, 600, 700);
  await tap(page, '#rdBoard', { ms: 600 });
  await sleep(1500);
  await tap(page, '#rankSeg button[data-m=siege]', { ms: 500 });
  await sleep(1400);
  await tap(page, '#rankSeg button[data-m=streaks]', { ms: 500 });
  await sleep(Math.max(1200, dur('14') * 1000 - 4800));

  const v = page.video(); await ctx.close(); fs.renameSync(await v.path(), path.join(DIR, 'raw/B.webm'));
  await browser.close();
  fs.writeFileSync(path.join(DIR, 'marks.json'), JSON.stringify({ marks, flashes }, null, 1));
  console.log(marks);
})().catch((e) => { console.error(e); process.exit(1); });
