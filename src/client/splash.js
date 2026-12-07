// The post as it sits in the feed: today's op, the subreddit Siege (live), your streak, the top 3, one button.
import { requestExpandedMode, connectRealtime } from '@devvit/web/client';
import { UPGRADES } from '../nw/engine.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
let I = null;

$('go').addEventListener('click', (ev) => requestExpandedMode(ev, 'game'));

function siege(s) {
  const left = Math.max(0, s.pool - s.dealt);
  $('sgName').textContent = s.name;
  $('sgName').style.color = s.color;
  $('sgFill').style.width = `${(left / s.pool) * 100}%`;
  $('sgLeft').textContent = s.down ? 'BROKEN' : `${fmt(left / 10)} HP`;
  $('siege').classList.toggle('down', s.down);
  $('sgSub').innerHTML = s.down ? '💥 <b>The Siege is broken.</b> The board is still open.' : `<b>${I.players}</b> soldier${I.players === 1 ? '' : 's'} hit it today. Every ranked run takes a bite.`;
}
function clock() {
  const left = Math.max(0, I.endsAt - Date.now());
  $('clock').textContent = I.live ? `${Math.floor(left / 3600000)}h ${String(Math.floor((left % 3600000) / 60000)).padStart(2, '0')}m left` : 'OVER';
}
function render() {
  $('opNo').textContent = `DAILY OP #${I.op}`;
  siege(I.siege);
  clock();
  $('streak').textContent = I.profile ? `🔥 ${I.profile.streak}` : '–';
  const d = UPGRADES[I.drop];
  $('drop').textContent = `${d.icon} ${d.name.split(' ')[0]}`;
  if (I.played) { $('meL').textContent = I.rank ? `TODAY · #${I.rank}` : 'TODAY'; $('me').textContent = fmt(I.played.score); $('go').firstChild.textContent = 'Open '; $('goSub').textContent = 'duel ghosts · vote · war room'; }
  else if (!I.live) { $('me').textContent = '–'; $('go').firstChild.textContent = 'View '; $('goSub').textContent = 'this op is over'; }
  else if (I.interrupted) { $('me').textContent = 'Interrupted'; }
  const medal = ['🥇', '🥈', '🥉', '4', '5', '6', '7'];
  $('top').innerHTML = I.board.length
    ? I.board.slice(0, 7).map((r, i) => `<li><em>${medal[i]}</em><span>u/${esc(r.user)} <small class="sub">stage ${r.stage}</small></span><b>${fmt(r.score)}</b></li>`).join('')
    : `<li><span class="sub">Nobody has fought yet. Be the first on the board.</span></li>`;
  wire();
}
// the strip under the board: yesterday's champion, what tomorrow's drop is looking like, the latest hit
let lastHit = '';
function wire() {
  const lead = [...I.ballot].sort((a, b) => b.n - a.n)[0];
  const u = lead && UPGRADES[lead.id];
  $('wire').innerHTML = [
    lastHit,
    I.champ ? `<div>👑 Yesterday's champ <b>u/${esc(I.champ.user)}</b> · ${fmt(I.champ.score)}</div>` : '',
    u ? `<div>📦 Next drop: ${lead.n ? `<b>${u.icon} ${esc(u.name)}</b> · ${lead.n} vote${lead.n === 1 ? '' : 's'}` : 'vote inside'}</div>` : '',
  ].join('');
}

// a quiet night sky with tracer fire behind the card
function sky() {
  const cv = $('sky'), ctx = cv.getContext('2d');
  const stars = Array.from({ length: 70 }, () => [Math.random(), Math.random() * 0.7, Math.random() * 1.4 + 0.3]);
  const tr = [];
  let w = 0, h = 0;
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); w = cv.width = cv.clientWidth * d; h = cv.height = cv.clientHeight * d; };
  size(); addEventListener('resize', size);
  const loop = (t) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#05080f'); g.addColorStop(0.7, '#0b1322'); g.addColorStop(1, '#1a1208');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (const [x, y, r] of stars) { ctx.globalAlpha = 0.4 + 0.4 * Math.sin(t / 900 + x * 40); ctx.fillStyle = '#cfe0ff'; ctx.fillRect(x * w, y * h, r, r); }
    ctx.globalAlpha = 1;
    if (Math.random() < 0.06) tr.push({ x: Math.random() * w, y: h, vx: (Math.random() - 0.5) * 3, vy: -(6 + Math.random() * 5), l: 1 });
    for (const p of tr) { p.x += p.vx; p.y += p.vy; p.l -= 0.012; ctx.strokeStyle = `rgba(255,${180 + Math.random() * 60},90,${p.l})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 4, p.y - p.vy * 4); ctx.stroke(); }
    while (tr.length && tr[0].l <= 0) tr.shift();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
sky();

(async () => {
  try {
    const r = await fetch('/api/init', { headers: { accept: 'application/json' } });
    I = await r.json();
    if (!r.ok) throw new Error(I.error);
    I.endsAt = Date.now() + I.msLeft;
    render();
    setInterval(clock, 30000);
    connectRealtime({
      channel: `op_${I.day}`,
      onMessage: (m) => {
        if (m.kind === 'vote') { I.ballot = m.ballot; wire(); return; }
        if (m.kind !== 'hit') return;
        lastHit = `<div class="hit">⚡ <b>u/${esc(m.user)}</b> just hit for ${fmt(m.dmg / 10)}${m.broke ? ' and <b>BROKE THE SIEGE</b>' : ''}</div>`;
        wire();
        I.siege.dealt = m.dealt; I.siege.down = m.dealt >= m.pool;
        if (m.user !== I.user) I.players += 1;
        siege(I.siege);
      },
    });
  } catch { $('sgSub').textContent = 'Tap Play to fight.'; }
})();
