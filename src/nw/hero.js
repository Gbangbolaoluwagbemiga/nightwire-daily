// The title screen's live battle: searchlights sweep a night sky, the base's turrets hammer a war machine with
// tracers, shells and missiles, flak bursts overhead, jets streak through and the machine fires back at the dome.
// Pure canvas, no game state. Runs only while the title is on screen; a single still frame for reduced motion.
// zone(): [top, bottom] of the free sky between the logo and the menu, in canvas CSS pixels
export function startHero(cv, isShown, zone = null) {
  const g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = 1, t = 0, last = 0, raf = 0, Z0 = 0, Z1 = 0, ZH = 1;
  const stars = [], shots = [], booms = [], sparks = [], trails = [];
  let jet = null, nextJet = 2.5, nextShot = 0, nextEnemy = 3, flash = 0, domeHit = 0, hp = 1;

  function size() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
    stars.length = 0;
    for (let i = 0; i < 90; i++) stars.push({ x: Math.random(), y: Math.random() * 0.55, s: Math.random() * 1.3 + 0.3, p: Math.random() * 6 });
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function measure() { // fit the battle into whatever space the layout leaves
    const z = zone ? zone() : null;
    Z0 = z ? Math.max(0, z[0]) : H * 0.3; Z1 = z ? Math.min(H, z[1]) : H * 0.6;
    if (Z1 - Z0 < 120) Z0 = Math.max(0, Z1 - 120);
    ZH = Z1 - Z0;
  }
  // the stage: base at the bottom middle, the war machine high on the right
  const baseX = () => W * 0.5, baseY = () => Z1 - ZH * 0.1;
  const boss = () => ({ x: W * 0.66 + Math.sin(t * 0.6) * W * 0.06, y: Z0 + ZH * 0.34 + Math.sin(t * 1.3) * ZH * 0.03, s: Math.min(W / 460, ZH / 300) });
  const turrets = () => [[-0.16, 0], [0, -0.02], [0.16, 0]].map(([dx, dy]) => ({ x: baseX() + dx * W, y: baseY() + dy * ZH - ZH * 0.03 }));

  function boom(x, y, r, color = '#ffb347', n = 14) {
    booms.push({ x, y, r, t: 0, d: 0.55, color });
    for (let i = 0; i < n; i++) { const a = rnd(0, Math.PI * 2), v = rnd(40, 160) * (r / 30); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, t: 0, d: rnd(0.4, 0.9), color }); }
  }
  function fire() {
    const b = boss(), tu = turrets();
    const k = Math.floor(rnd(0, 3)), from = tu[k];
    const tx = b.x + rnd(-30, 30) * b.s, ty = b.y + rnd(-12, 18) * b.s;
    if (k === 0) for (let i = 0; i < 4; i++) shots.push({ kind: 'tracer', sx: from.x, sy: from.y, tx: tx + rnd(-10, 10), ty: ty + rnd(-8, 8), t: -i * 0.06, d: 0.32 });
    else if (k === 1) shots.push({ kind: 'shell', sx: from.x, sy: from.y, tx, ty, cy: Math.min(from.y, ty) - ZH * 0.35, t: 0, d: 0.85 });
    else for (let i = 0; i < 2; i++) shots.push({ kind: 'missile', sx: from.x, sy: from.y, tx, ty, cx: from.x + rnd(-W * 0.3, W * 0.1), cy: from.y - rnd(ZH * 0.3, ZH * 0.55), t: -i * 0.12, d: 1.0 });
  }
  function enemyFire() {
    const b = boss();
    shots.push({ kind: 'enemy', sx: b.x - 20 * b.s, sy: b.y + 10 * b.s, tx: baseX() + rnd(-W * 0.1, W * 0.1), ty: baseY() - ZH * 0.16, t: 0, d: 0.9 });
  }
  const bez = (p, u) => {
    if (p.kind === 'tracer' || p.kind === 'enemy') return [p.sx + (p.tx - p.sx) * u, p.sy + (p.ty - p.sy) * u];
    const cx = p.cx ?? (p.sx + p.tx) / 2, cy = p.cy, a = 1 - u;
    return [a * a * p.sx + 2 * a * u * cx + u * u * p.tx, a * a * p.sy + 2 * a * u * cy + u * u * p.ty];
  };

  function step(dt) {
    t += dt;
    if ((nextShot -= dt) <= 0) { fire(); nextShot = rnd(0.25, 0.7); }
    if ((nextEnemy -= dt) <= 0) { enemyFire(); nextEnemy = rnd(2.2, 3.6); }
    if ((nextJet -= dt) <= 0 && !jet) { jet = { x: -60, y: Z0 + ZH * rnd(0.06, 0.16), v: W * 0.8, dropped: false, x0: -60 }; nextJet = rnd(5, 8); }
    if (jet) {
      jet.x += jet.v * dt;
      const b = boss();
      if (!jet.dropped && jet.x > b.x - 40 * b.s) { jet.dropped = true; for (let i = 0; i < 3; i++) shots.push({ kind: 'bomb', sx: jet.x + i * 14, sy: jet.y, tx: b.x + (i - 1) * 22 * b.s, ty: b.y, cy: jet.y, cx: jet.x + 40, t: -i * 0.1, d: 0.6 }); }
      if (jet.x > W + 80) jet = null;
    }
    for (let i = shots.length - 1; i >= 0; i--) {
      const p = shots[i];
      p.t += dt / p.d;
      if (p.kind === 'missile' && p.t > 0 && Math.random() < 0.5) { const [x, y] = bez(p, Math.min(1, p.t)); trails.push({ x, y, t: 0, d: 0.45, smoke: true }); }
      if (p.t >= 1) {
        shots.splice(i, 1);
        if (p.kind === 'enemy') { domeHit = 1; boom(p.tx, p.ty, 22, '#7fd8ff', 10); }
        else { flash = 1; hp -= 0.012; boom(p.tx, p.ty, p.kind === 'tracer' ? 8 : p.kind === 'bomb' ? 34 : 24, p.kind === 'missile' ? '#c39bff' : '#ffb347', p.kind === 'tracer' ? 4 : 16); }
      }
    }
    if (hp < 0.18) { const b = boss(); boom(b.x, b.y, 70, '#ffd27a', 40); hp = 1; }
    if (Math.random() < dt * 1.6) boom(rnd(W * 0.12, W * 0.92), rnd(Z0 + ZH * 0.05, Z0 + ZH * 0.6), rnd(6, 12), '#ffcf7a', 5); // flak
    for (const a of [booms, sparks, trails]) for (let i = a.length - 1; i >= 0; i--) { const o = a[i]; o.t += dt / o.d; if (o.vx !== undefined) { o.x += o.vx * dt; o.y += o.vy * dt; o.vy += 120 * dt; } if (o.t >= 1) a.splice(i, 1); }
    flash = Math.max(0, flash - dt * 6); domeHit = Math.max(0, domeHit - dt * 2.5);
  }

  function mountains(y0, amp, seed, color) {
    g.fillStyle = color;
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) g.lineTo(x, y0 - amp * (0.55 + 0.45 * Math.sin(x * 0.011 + seed) * Math.cos(x * 0.004 + seed * 2)));
    g.lineTo(W, H); g.closePath(); g.fill();
  }
  function drawBoss() {
    const b = boss();
    g.save(); g.translate(b.x, b.y); g.scale(b.s, b.s);
    // engine glow
    const eg = g.createRadialGradient(0, 26, 0, 0, 26, 60); eg.addColorStop(0, 'rgba(255,120,60,.45)'); eg.addColorStop(1, 'rgba(255,120,60,0)');
    g.fillStyle = eg; g.fillRect(-70, -10, 140, 90);
    // hull: an armoured gunship
    g.fillStyle = flash > 0.3 ? '#56617a' : '#2b3446';
    g.beginPath(); g.moveTo(-62, 0); g.lineTo(-40, -16); g.lineTo(40, -16); g.lineTo(64, -2); g.lineTo(46, 14); g.lineTo(-46, 14); g.closePath(); g.fill();
    g.fillStyle = '#1b2231'; g.fillRect(-34, -26, 68, 12); g.fillRect(-80, -6, 22, 8); g.fillRect(58, -6, 22, 8);
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-40, -4); g.lineTo(40, -4); g.stroke();
    // rotors
    g.strokeStyle = 'rgba(200,215,235,.35)'; g.lineWidth = 2;
    for (const rx of [-70, 70]) { const w = 26 * Math.abs(Math.cos(t * 30 + rx)); g.beginPath(); g.moveTo(rx - w, -12); g.lineTo(rx + w, -12); g.stroke(); }
    // the eye
    const blink = 0.6 + 0.4 * Math.sin(t * 5);
    g.fillStyle = `rgba(255,60,60,${blink})`; g.beginPath(); g.arc(-8, 2, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,60,60,.25)'; g.beginPath(); g.arc(-8, 2, 14, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  function drawBase() {
    const x = baseX(), y = baseY();
    // dome shield
    g.strokeStyle = `rgba(90,200,255,${0.25 + domeHit * 0.6})`; g.lineWidth = 2 + domeHit * 3;
    g.beginPath(); g.ellipse(x, y + ZH * 0.05, W * 0.3, ZH * 0.24, 0, Math.PI, 0); g.stroke();
    const dg = g.createLinearGradient(0, y - ZH * 0.2, 0, y + ZH * 0.05); dg.addColorStop(0, `rgba(90,200,255,${0.05 + domeHit * 0.2})`); dg.addColorStop(1, 'rgba(90,200,255,0)');
    g.fillStyle = dg; g.beginPath(); g.ellipse(x, y + ZH * 0.05, W * 0.3, ZH * 0.24, 0, Math.PI, 0); g.fill();
    // sandbag wall
    g.fillStyle = '#5b5444';
    for (let i = -9; i <= 9; i++) { g.beginPath(); g.ellipse(x + i * W * 0.034, y + ZH * 0.055, W * 0.02, Math.max(3, ZH * 0.025), 0, 0, Math.PI * 2); g.fill(); }
    // turrets, barrels tracking the boss
    const b = boss();
    turrets().forEach((tu, k) => {
      const a = Math.atan2(b.y - tu.y, b.x - tu.x);
      g.save(); g.translate(tu.x, tu.y);
      g.fillStyle = ['#c9a43b', '#d0703a', '#8f6ad8'][k];
      g.beginPath(); g.arc(0, 6, 13, Math.PI, 0); g.fill();
      g.rotate(a); g.fillStyle = '#9aa6b8'; g.fillRect(0, -2.5, 20, 5); g.restore();
    });
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = g.createLinearGradient(0, 0, 0, H);
    const zf = (y) => Math.max(0, Math.min(1, y / H));
    sky.addColorStop(0, '#04070f'); sky.addColorStop(zf(Z0 + ZH * 0.3), '#0b1426'); sky.addColorStop(zf(Z1 - ZH * 0.15), '#2a1a24'); sky.addColorStop(zf(Z1 + ZH * 0.02), '#5a2a1c'); sky.addColorStop(1, '#05080f');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    for (const s of stars) { g.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.5 + s.p); g.fillStyle = '#cfe0ff'; g.fillRect(s.x * W, s.y * H, s.s, s.s); }
    g.globalAlpha = 1;
    // searchlights
    g.globalCompositeOperation = 'lighter';
    for (const [ox, ph] of [[0.22, 0], [0.8, 2.1]]) {
      const a = -Math.PI / 2 + Math.sin(t * 0.45 + ph) * 0.55, len = ZH * 1.6, sx = W * ox, sy = Z1;
      const gr = g.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
      gr.addColorStop(0, 'rgba(180,210,255,.16)'); gr.addColorStop(1, 'rgba(180,210,255,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(sx, sy);
      g.lineTo(sx + Math.cos(a - 0.07) * len, sy + Math.sin(a - 0.07) * len); g.lineTo(sx + Math.cos(a + 0.07) * len, sy + Math.sin(a + 0.07) * len); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    mountains(Z1 - ZH * 0.12, ZH * 0.28, 1.7, '#0d1322');
    mountains(Z1 - ZH * 0.02, ZH * 0.16, 4.2, '#080c17');
    drawBoss();
    // contrails and missile smoke
    for (const o of trails) { g.fillStyle = `rgba(190,190,210,${0.18 * (1 - o.t)})`; g.beginPath(); g.arc(o.x, o.y, 1.5 + o.t * 5, 0, Math.PI * 2); g.fill(); }
    if (jet) { // a clean contrail behind the jet
      const tail = Math.min(jet.x - jet.x0, W * 0.6), cg = g.createLinearGradient(jet.x - tail, 0, jet.x - 14, 0);
      cg.addColorStop(0, 'rgba(230,240,255,0)'); cg.addColorStop(1, 'rgba(230,240,255,.55)');
      g.strokeStyle = cg; g.lineWidth = 2; g.beginPath(); g.moveTo(jet.x - tail, jet.y); g.lineTo(jet.x - 14, jet.y); g.stroke();
    }
    if (jet) {
      g.save(); g.translate(jet.x, jet.y); g.fillStyle = '#dfe7f2';
      g.beginPath(); g.moveTo(16, 0); g.lineTo(-10, -3); g.lineTo(-14, -9); g.lineTo(-17, -9); g.lineTo(-15, -2); g.lineTo(-18, 0); g.lineTo(-15, 2); g.lineTo(-17, 9); g.lineTo(-14, 9); g.lineTo(-10, 3); g.closePath(); g.fill();
      g.restore();
    }
    // projectiles
    g.globalCompositeOperation = 'lighter';
    for (const p of shots) {
      if (p.t <= 0) continue;
      const [x, y] = bez(p, Math.min(1, p.t)), [px, py] = bez(p, Math.max(0, p.t - 0.06));
      g.strokeStyle = p.kind === 'enemy' ? '#ff4a4a' : p.kind === 'missile' ? '#c9a8ff' : p.kind === 'bomb' ? '#ffb347' : '#ffe27a';
      g.lineWidth = p.kind === 'tracer' ? 2 : 3;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
      if (p.kind !== 'tracer') { g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill(); }
    }
    for (const o of booms) {
      const r = o.r * (0.3 + o.t * 1.2), a = 1 - o.t;
      const gr = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, r);
      gr.addColorStop(0, `rgba(255,245,210,${a})`); gr.addColorStop(0.4, hexA(o.color, a * 0.8)); gr.addColorStop(1, hexA(o.color, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(o.x, o.y, r, 0, Math.PI * 2); g.fill();
    }
    for (const s of sparks) { g.fillStyle = hexA(s.color, 1 - s.t); g.fillRect(s.x, s.y, 2, 2); }
    g.globalCompositeOperation = 'source-over';
    drawBase();
    // ground fade into the menu
    const fade = g.createLinearGradient(0, Z1 - ZH * 0.02, 0, H);
    fade.addColorStop(0, 'rgba(5,8,15,0)'); fade.addColorStop(0.45, 'rgba(5,8,15,.86)'); fade.addColorStop(1, 'rgba(5,8,15,1)');
    g.fillStyle = fade; g.fillRect(0, Z1 - ZH * 0.02, W, H - Z1 + ZH * 0.02);
  }
  function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, a).toFixed(3)})`; }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!isShown() || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (cv.clientWidth !== Math.round(W) || cv.clientHeight !== Math.round(H)) size();
    measure();
    step(dt);
    draw();
  }
  size(); measure();
  if (still) { for (let i = 0; i < 90; i++) step(1 / 30); draw(); addEventListener('resize', () => { size(); draw(); }); return; }
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
