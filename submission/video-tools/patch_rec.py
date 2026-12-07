import sys
D=sys.argv[1]
p=D+'/record.cjs'; s=open(p).read()
def rep(a,b):
    global s
    assert a in s, a[:80]; s=s.replace(a,b,1)
rep("const marks = {};","const marks = {};\nconst flashes = { A: [], B: [] };")
rep("const mark = (id) => { marks[id] = { v: 'A', t: (Date.now() - t0) / 1000 }; FLASH(page); };",
    "const mark = (id) => { marks[id] = { v: 'A', name: id, back: 0 }; flashes.A.push(id); FLASH(page); };")
rep("const mark = (id, back = 0) => { marks[id] = { v: 'B', t: (Date.now() - t0) / 1000 - back, back }; FLASH(page); console.log('mark', id, marks[id].t.toFixed(1)); };",
    "const mark = (id, back = 0, name = id) => { if (id) marks[id] = { v: 'B', name, back }; flashes.B.push(name); FLASH(page); console.log('flash', name, ((Date.now() - t0) / 1000).toFixed(1)); };")
old=s[s.index("  // finish the day, then 07"):s.index("  // then play on, carelessly")]
new='''  // finish the day; film nights. 07 is the first night where both an airstrike and a rocket go off, 08 the drop after it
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
  let lastNight = null;
  for (let guard = 0; guard < 2000 && !filmed; guard++) {
    s = await waitIdle(page, 30000);
    if (s.phase === 'over') break;
    if (s.offer) {
      offers++;
      const name = `offer${offers}`;
      if (lastNight && lastNight.both) filmed = { night: lastNight.name, offer: name };
      else if (!fallback && lastNight) fallback = { night: lastNight.name, offer: name };
      await takeDrop(name, !filmed);
      if (offers >= 6 && !filmed) break;
      continue;
    }
    if (s.phase === 'day') { await dragMove(page, 'good', 240); await sleep(260); continue; }
    if (s.phase === 'night') {
      nights++;
      const name = `night${nights}`;
      mark(null, 0.3, name);
      let strike = false, rocket = false;
      await sleep(1500);
      if ((await state(page)).strikes > 0 && await page.locator('#strikeBtn').isVisible()) { await tap(page, '#strikeBtn', { ms: 500 }).catch(() => {}); strike = true; }
      await sleep(800);
      if ((await state(page)).bz > 0 && await page.locator('#bzBtn').isVisible()) { await tap(page, '#bzBtn', { ms: 450 }).catch(() => {}); rocket = true; }
      await sleep(700);
      if ((await state(page)).strikes > 0 && await page.locator('#strikeBtn').isVisible()) { await tap(page, '#strikeBtn', { ms: 400 }).catch(() => {}); strike = true; }
      lastNight = { name, both: strike && rocket };
      for (let k = 0; k < 500; k++) { const x = await state(page); if (x.phase !== 'night' || x.offer) break; await sleep(100); }
      continue;
    }
    await sleep(200);
  }
  const pick = filmed || fallback;
  console.log('nights', nights, 'offers', offers, 'filmed', JSON.stringify(filmed), 'fallback', JSON.stringify(fallback));
  if (pick) { marks['07'] = { v: 'B', name: pick.night, back: 0.3 }; marks['08'] = { v: 'B', name: pick.offer, back: 0 }; }

'''
s=s.replace(old,new)
old=s[s.index("  // 13: the leaderboard (fresh open)"):s.index("  const v = page.video(); await ctx.close(); fs.renameSync(await v.path(), path.join(DIR, 'raw/B.webm'));")]
new='''  // 13: live duel against kestrel_9, who plays from a second browser that isn't filmed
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

'''
s=s.replace(old,new)
rep("fs.writeFileSync(path.join(DIR, 'marks.json'), JSON.stringify(marks, null, 1));","fs.writeFileSync(path.join(DIR, 'marks.json'), JSON.stringify({ marks, flashes }, null, 1));")
open(p,'w').write(s)
print('patched')
