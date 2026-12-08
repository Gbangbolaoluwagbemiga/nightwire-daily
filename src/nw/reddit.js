// Nightwire Daily: everything Reddit on the client. The Daily Op deck on the title screen, the subreddit Siege,
// the supply-drop ballot, ghosts, the war-room comment, streaks and the live feed. The game itself is game.js.
import { connectRealtime, showShareSheet, getShareData, navigateTo, showLoginPrompt, context, canRunAsUser } from '@devvit/web/client';
import * as E from './engine.js';
import { openRooms } from './redditlive.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const hp = (tenths) => fmt(tenths / 10);
let G = null; // hooks into the game: newGame, toast, goMenu, openRanks, phase, sfx
export let INIT = null;

async function api(path, body) {
  const r = await fetch(`/api/${path}`, body !== undefined ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// ---------------------------------------------------------------- the deck
function clock() {
  if (!INIT) return;
  const left = Math.max(0, INIT.endsAt - Date.now());
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000);
  $('rdClock').textContent = INIT.live ? `ends in ${h}h ${String(m).padStart(2, '0')}m` : 'OVER';
}
function siege(s) {
  const left = Math.max(0, s.pool - s.dealt);
  $('rdSgName').textContent = s.name;
  $('rdSgName').style.color = s.color;
  $('rdSgFill').style.width = `${(left / s.pool) * 100}%`;
  $('rdSgLeft').textContent = s.down ? 'BROKEN' : `${hp(left)} HP`;
  $('rdSiege').classList.toggle('down', s.down);
  $('rdSgSub').innerHTML = s.down
    ? `💥 r/${esc(context.subredditName || 'this sub')} broke the Siege. Keep fighting for the board.`
    : s.top.length ? `Top guns: ${s.top.map((t) => `u/${esc(t.user)} <b>${hp(t.dmg)}</b>`).join(' · ')}` : 'Every ranked run\'s damage comes off one shared pool. Break it together.';
}
function ballot() {
  const total = INIT.ballot.reduce((a, b) => a + b.n, 0) || 1;
  $('rdBallot').innerHTML = INIT.ballot.map((b) => {
    const u = E.UPGRADES[b.id];
    const pct = Math.round((b.n / total) * 100);
    return `<button class="rd-card ${INIT.myVote === b.id ? 'mine' : ''}" data-id="${b.id}" ${INIT.live ? '' : 'disabled'}><i style="width:${pct}%"></i><span class="ic">${u.icon}</span><b>${u.name}</b><small>${esc(u.desc)}</small><em>${b.n} vote${b.n === 1 ? '' : 's'}</em></button>`;
  }).join('');
  $('rdBallot').querySelectorAll('button').forEach((el) => el.addEventListener('click', () => vote(+el.dataset.id)));
  $('rdVoteH').textContent = INIT.live ? 'VOTE TOMORROW\'S SUPPLY DROP' : 'THE VOTE IS CLOSED';
}
function render() {
  const I = INIT;
  $('rdOpNo').textContent = `DAILY OP #${I.op}`;
  $('rdUser').textContent = I.user ? `u/${I.user}` : 'Not logged in';
  if (I.snoo) { $('rdSnoo').src = I.snoo; $('rdSnoo').hidden = false; } else $('rdSnoo').hidden = true;
  const p = I.profile;
  $('rdStreak').innerHTML = p ? `🔥 <b>${p.streak}</b>${p.bestStreak > p.streak ? ` <small>best ${p.bestStreak}</small>` : ''}` : '';
  const d = E.UPGRADES[I.drop];
  $('rdDrop').innerHTML = `<span class="ic">${d.icon}</span><span>HQ drop today <b>${d.name}</b><small>Voted yesterday · everyone starts with it</small></span>`;
  siege(I.siege);
  ballot();
  clock();
  const res = $('rdResult'), play = $('rdPlay');
  res.className = 'rd-result';
  if (I.played) {
    const r = I.played;
    res.classList.add('on');
    res.innerHTML = `<div class="rr-top"><span>YOUR RANKED RUN</span><b>${I.rank ? `#${I.rank} of ${I.players}` : ''}</b></div><div class="rr-score">${fmt(r.score)}</div><div class="rr-sub">stage ${r.stage} · ${r.kills} war machine${r.kills === 1 ? '' : 's'} down · ${hp(r.damage)} Siege damage</div><div class="rr-nights">${r.nights || '☠️'}</div>`;
    play.textContent = 'Post to the war room';
    play.dataset.act = 'share';
  } else if (!I.live) {
    res.classList.add('on');
    res.innerHTML = `<div class="rr-top"><span>THIS OP IS OVER</span><b>${I.players} fought</b></div><div class="rr-sub">A new battlefield goes up every day at 00:00 UTC.</div>`;
    play.textContent = I.todayPost ? 'Go to today\'s op' : 'Practice this battlefield';
    play.dataset.act = I.todayPost ? 'today' : 'replay';
  } else if (!I.user) {
    play.textContent = 'Log in to fight the ranked op';
    play.dataset.act = 'login';
  } else if (I.interrupted) {
    res.classList.add('on', 'warn');
    res.innerHTML = '<div class="rr-top"><span>RANKED RUN INTERRUPTED</span></div><div class="rr-sub">Your app closed mid-fight. Your last night counts as it stood.</div>';
    play.textContent = 'Bank my run';
    play.dataset.act = 'finalize';
  } else {
    play.innerHTML = 'Fight today\'s op <small>ranked · one shot</small>';
    play.dataset.act = 'ranked';
  }
  $('rdPractice').textContent = I.played || !I.live ? 'Replay today' : 'Practice';
  $('rdPlayers').textContent = `${I.players} soldier${I.players === 1 ? '' : 's'} fought today${I.champ ? ` · yesterday's champ u/${I.champ.user}` : ''}`;
}

// ---------------------------------------------------------------- actions
function dailyMode(ranked) {
  return { kind: 'daily', level: null, seed: INIT.seed, day: INIT.day, drop: INIT.drop, ranked, op: INIT.op };
}
async function primary(ev) {
  const act = $('rdPlay').dataset.act;
  G.unlock();
  if (act === 'login') { showLoginPrompt(); return; }
  if (act === 'today') { navigateTo(`https://www.reddit.com/comments/${INIT.todayPost.slice(3)}`); return; }
  if (act === 'replay') { G.newGame(dailyMode(false)); return; }
  if (act === 'solo') { G.newGame({ kind: 'solo', level: null, seed: 0 }); return; }
  if (act === 'share') { shareComment(ev); return; }
  if (act === 'finalize') {
    try {
      const r = await api('finalize', {});
      if (r.restart) { INIT.interrupted = false; INIT.started = false; G.toast('No night was fought yet: your ranked shot is back.', false, 2600); render(); return; }
      applyResult(r);
      G.toast(`Banked: <b>${fmt(r.run.score)}</b> · #${r.rank} of ${r.players}`, false, 3000);
    } catch (e) { G.toast(esc(e.message), true, 3000); }
    return;
  }
  if (act === 'ranked') {
    if (!confirmOnce()) return;
    try { await api('start', {}); } catch (e) { G.toast(esc(e.message), true, 3000); return; }
    INIT.started = true;
    G.newGame(dailyMode(true));
  }
}
let warned = false;
function confirmOnce() {
  if (warned) return true;
  warned = true;
  G.toast('<b>One shot.</b> Your first ranked run of the day is the one that counts. Leaving mid-fight banks it as it stands. Tap again to deploy.', false, 4200);
  $('rdPlay').classList.add('armed');
  return false;
}
function practice() {
  G.unlock();
  if (!INIT) { G.newGame({ kind: 'solo', level: null, seed: 0 }); return; }
  // before your ranked shot, practice is on a random battlefield (same supply drop) so nobody rehearses the real one
  if (INIT.played || !INIT.live) G.newGame(dailyMode(false));
  else G.newGame({ kind: 'solo', level: null, seed: 0, drop: INIT.drop, practice: true });
}
async function vote(id) {
  if (!INIT.live) return;
  if (!INIT.user) { showLoginPrompt(); return; }
  G.sfx.select();
  INIT.myVote = id;
  ballot();
  try { const r = await api('vote', { id }); INIT.ballot = r.ballot; INIT.myVote = r.myVote; ballot(); G.toast(`Vote in: tomorrow HQ drops <b>${E.UPGRADES[id].name}</b> if your squad agrees.`, false, 2200); } catch (e) { G.toast(esc(e.message), true, 2600); }
}
// Reddit asks the player once whether the app may comment as them. If they say no, the app posts the result
// itself and names them, so the war room still gets the report.
async function shareComment(ev) {
  let asUser = true;
  try { asUser = ev && ev.isTrusted ? await canRunAsUser(ev) : true; } catch { asUser = true; }
  try {
    const r = await api('share', { asUser });
    G.toast(r.asApp ? 'Posted to the war room by Nightwire HQ, with your name on it ✓' : 'Posted to the war room ✓', false, 2400);
  } catch (e) { G.toast(`Couldn't post: ${esc(e.message)}`, true, 3000); }
}
async function shareChallenge() {
  const r = INIT.played;
  if (!r) return;
  try { await showShareSheet({ title: `Beat my Nightwire Daily Op #${INIT.op}`, text: `I scored ${fmt(r.score)} at stage ${r.stage}. Fight my ghost on the same battlefield.`, data: `g:${INIT.day}:${INIT.user}` }); } catch { /* cancelled */ }
}
async function remind() {
  try { const r = await api('remind', {}); G.toast(r.ok ? '🔔 You\'ll get a ping when each new op goes up.' : 'Couldn\'t turn on reminders.', !r.ok, 2600); } catch (e) { G.toast(esc(e.message), true, 2600); }
}
export async function fightGhost(user, day = INIT.day) {
  try {
    const g = await api(`ghost?user=${encodeURIComponent(user)}&day=${day}`);
    G.closeRanks();
    G.newGame({ kind: 'duel', level: null, seed: g.seed, drop: g.drop, ghost: { actions: g.actions, score: g.score, stage: g.stage, hard: false, name: `u/${g.user}` } });
  } catch (e) { G.toast(esc(e.message), true, 3000); }
}

// ---------------------------------------------------------------- leaderboard (the game's ranks screen)
let tab = 'today';
// Ghosts: pick a soldier and fight their exact ranked run on the same battlefield, racing their score live
export async function showGhosts(which = 'today') {
  G.openRanks();
  $('ranksTitle').textContent = 'Fight a ghost';
  const seg = $('rankSeg');
  seg.innerHTML = [['today', 'Today'], ['yesterday', 'Yesterday']].map(([k, l]) => `<button data-m="${k}" class="${k === which ? 'on' : ''}">${l}</button>`).join('');
  seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => showGhosts(b.dataset.m)));
  $('callRow').classList.remove('on');
  const locked = which === 'today' && INIT.live && !INIT.played;
  $('rankNote').innerHTML = locked
    ? "🔒 Today's ghosts open after your own ranked shot, so nobody can copy the leader's moves. Yesterday's are open now."
    : 'Same board, same boss, same drop. Their run plays beside yours and you race their score, move for move.';
  const list = $('rankList');
  list.innerHTML = '<li class="empty">Loading…</li>';
  try {
    const r = await api(`board?which=${which}`);
    const me = INIT.user;
    const rows = r.rows.filter((x) => x.user !== me);
    if (!rows.length) { list.innerHTML = `<li class="empty">${which === 'today' ? 'No other soldier has fought today yet.' : 'Nobody fought yesterday.'}</li>`; return; }
    list.innerHTML = rows.map((x, i) => `<li class="${locked ? 'locked' : 'tap'}" data-u="${esc(x.user)}"><span class="rk">${i + 1}</span><span class="rs">${fmt(x.score)}</span><span class="rm">u/${esc(x.user)}<br>stage ${x.stage} · ${x.kills} down</span><span class="rv">${locked ? '🔒' : '<span class="fight">⚔ FIGHT</span>'}</span></li>`).join('');
    list.querySelectorAll('li.tap').forEach((li) => li.addEventListener('click', () => fightGhost(li.dataset.u, which === 'yesterday' ? INIT.day - 1 : INIT.day)));
    list.querySelectorAll('li.locked').forEach((li) => li.addEventListener('click', () => G.toast('Fight your ranked shot first, then this ghost opens.', false, 2200)));
  } catch (e) { list.innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
}

export async function showBoard(which = tab) {
  tab = which;
  G.openRanks();
  $('ranksTitle').textContent = 'Leaderboard';
  const seg = $('rankSeg');
  seg.innerHTML = [['today', 'Today'], ['yesterday', 'Yesterday'], ['siege', 'Siege'], ['streaks', 'Streaks']].map(([k, l]) => `<button data-m="${k}" class="${k === which ? 'on' : ''}">${l}</button>`).join('');
  seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => showBoard(b.dataset.m)));
  $('callRow').classList.remove('on');
  const list = $('rankList');
  list.innerHTML = '<li class="empty">Loading…</li>';
  $('rankNote').textContent = which === 'siege' ? 'Damage each soldier took off today\'s shared Siege pool.'
    : which === 'streaks' ? 'Daily streaks of today\'s soldiers. Miss a day and it starts again.'
      : 'Every ranked run is replayed move by move on the server before it counts. Tap a soldier to fight their ghost.';
  try {
    const r = await api(`board?which=${which}`);
    const me = INIT.user;
    if (!r.rows.length) { list.innerHTML = '<li class="empty">Nobody yet. Be the first on the board.</li>'; return; }
    list.innerHTML = r.rows.map((x, i) => {
      const val = which === 'siege' ? hp(x.score) : which === 'streaks' ? `🔥 ${x.streak}` : fmt(x.score);
      const sub = which === 'siege' ? 'Siege damage' : `stage ${x.stage} · ${x.kills} war machine${x.kills === 1 ? '' : 's'} down`;
      const canGhost = which !== 'siege' && (INIT.played || !INIT.live || which === 'yesterday') && x.user !== me;
      return `<li class="${x.user === me ? 'me' : ''} ${canGhost ? 'tap' : ''}" data-u="${esc(x.user)}"><span class="rk">${i + 1}</span><span class="rs">${val}</span><span class="rm">u/${esc(x.user)}${x.user === me ? '<span class="you">YOU</span>' : ''}<br>${sub}</span><span class="rv ok">${canGhost ? '⚔' : '✓'}</span></li>`;
    }).join('');
    list.querySelectorAll('li.tap').forEach((li) => li.addEventListener('click', () => fightGhost(li.dataset.u, which === 'yesterday' ? INIT.day - 1 : INIT.day)));
  } catch (e) { list.innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
}

// ---------------------------------------------------------------- the game tells us about runs
function applyResult(r) {
  INIT.played = r.run;
  INIT.rank = r.rank;
  INIT.players = r.players;
  INIT.profile = r.profile;
  INIT.siege = r.siege;
  INIT.interrupted = false;
  render();
}
// game over: returns the line shown under the score
export async function onGameOver(mode, log, el) {
  if (mode.kind === 'daily' && mode.ranked) {
    el.textContent = 'Sending your run to the server for replay…';
    try {
      const r = await api('run', { actions: log, ranked: true });
      applyResult(r);
      el.innerHTML = `<span class="ok">✓</span> Replayed by the server · <b>#${r.rank}</b> of ${r.players} today · ${hp(r.run.damage)} off the Siege · 🔥 ${r.profile.streak}-day streak${r.broke ? ' · <b>💥 YOU BROKE THE SIEGE</b>' : ''}`;
    } catch (e) { el.textContent = `Ranked: ${String(e.message).slice(0, 90)}`; }
    return;
  }
  if (mode.kind === 'daily' && INIT && INIT.user) {
    api('run', { actions: log, ranked: false }).catch(() => {});
    el.textContent = 'Replay of today\'s battlefield (unranked).';
    return;
  }
  if (mode.practice) el.textContent = 'Practice battlefield (unranked). Today\'s real one is waiting.';
  if (mode.kind === 'live') el.textContent = `Live duel vs u/${mode.live.them} · random battlefield · both runs replayed move by move`;
}
// after every night of a ranked run: save the run so far
export function checkpoint(mode, log) {
  if (mode.kind === 'daily' && mode.ranked) api('checkpoint', { actions: log }).catch(() => {});
}
// leaving a ranked run mid-fight banks it as it stands
export async function forfeit(mode, log) {
  if (!(mode.kind === 'daily' && mode.ranked)) return;
  try { const r = await api('run', { actions: log, ranked: true }); applyResult(r); G.toast(`Run banked: <b>${fmt(r.run.score)}</b> · #${r.rank} of ${r.players}`, false, 3000); } catch (e) { G.toast(esc(e.message), true, 3000); }
}
// the over screen's Reddit buttons
export function overButtons(mode) {
  const ranked = mode.kind === 'daily' && mode.ranked;
  $('rdOver').classList.add('on');
  $('rdShare').hidden = !ranked;
  $('rdChallenge').hidden = !ranked;
  $('menuBtn').textContent = mode.kind === 'daily' || mode.practice ? "Back to today's op" : 'Back to the op';
  if (mode.kind === 'live') { $('againBtn').textContent = 'Find another duel'; return; }
  $('againBtn').textContent = ranked || (mode.kind === 'daily') ? 'Replay today (unranked)' : mode.kind === 'duel' ? 'Fight again' : 'Play again';
}
export const again = (mode) => (mode.kind === 'daily' ? dailyMode(false) : { ...mode, seed: mode.kind === 'solo' || mode.kind === 'ai' ? 0 : mode.seed });
export const startToast = (mode) => (mode.kind === 'daily' && mode.ranked
  ? `<b>Daily Op #${mode.op}</b>, ranked. Same battlefield for all of r/${esc(context.subredditName || 'reddit')} today. HQ dropped <b>${E.UPGRADES[mode.drop].name}</b>.`
  : mode.kind === 'daily' ? `Today's battlefield, unranked. Learn it for tomorrow.`
    : mode.practice ? `Practice battlefield with today's drop, <b>${E.UPGRADES[mode.drop].name}</b>.` : null);

// ---------------------------------------------------------------- live feed
function live() {
  connectRealtime({
    channel: `op_${INIT.day}`,
    onMessage: (m) => {
      if (m.kind === 'hit') {
        INIT.siege.dealt = m.dealt;
        INIT.siege.down = m.dealt >= m.pool;
        INIT.players = Math.max(INIT.players, (INIT.players || 0) + (m.user === INIT.user ? 0 : 1));
        siege(INIT.siege);
        if (m.user !== INIT.user && G.phase() !== 'night') G.toast(m.broke ? `💥 <b>u/${esc(m.user)}</b> broke the Siege!` : `u/${esc(m.user)} hit ${esc(INIT.siege.name)} for <b>${hp(m.dmg)}</b> · stage ${m.stage}`, false, 2400);
      } else if (m.kind === 'vote') { INIT.ballot = m.ballot; ballot(); }
      else if (m.kind === 'lobby') { clearTimeout(lobbyT); lobbyT = setTimeout(refreshLobby, 300); }
      else if (m.kind === 'duel') {
        const d = (INIT.duels = INIT.duels || { played: 0, top: [] });
        d.played += 1;
        const row = d.top.find((r) => r.user === m.winner);
        if (row) row.n += 1; else d.top.push({ user: m.winner, n: 1 });
        d.top.sort((a, b) => b.n - a.n);
        duelTally();
        if (G.phase() === 'title' || G.phase() === 'over') G.toast(`⚔ <b>u/${esc(m.winner)}</b> beat u/${esc(m.loser)} in a live duel · ${fmt(m.score)} to ${fmt(m.theirScore)}`, false, 2600);
      }
    },
  });
}


// ---------------------------------------------------------------- live duel
function duelTally() {
  const d = INIT && INIT.duels;
  $('rdDuelTally').innerHTML = d && d.played ? `⚔ ${d.played} live duel${d.played === 1 ? '' : 's'} today${d.top[0] ? ` · top dueller <b>u/${esc(d.top[0].user)}</b> (${d.top[0].n} win${d.top[0].n === 1 ? '' : 's'})` : ''}` : '';
}
function duelWaiting(on) { $('rdDuelBtns').hidden = on; $('rdDuelWait').hidden = !on; $('rdDuelJoin').hidden = on; $('rdOpen').hidden = on || !$('rdOpen').children.length; }
// rooms waiting for an opponent: anyone on the post can jump in
let lobbyT = 0;
async function refreshLobby() {
  clearTimeout(lobbyT);
  const rooms = INIT && INIT.user ? await openRooms().catch(() => []) : [];
  const el = $('rdOpen');
  el.innerHTML = rooms.length ? `<div class="rd-open-h">OPEN DUELS · tap to fight</div>` + rooms.map((r) => `<button class="rd-open-row" data-code="${esc(r.code)}"><span class="dot"></span><b>u/${esc(r.host)}</b><small>waiting ${Math.max(1, Math.round(r.age / 1000))}s · room ${esc(r.code)}</small><em>JOIN</em></button>`).join('') : '';
  el.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => joinDuel(b.dataset.code)));
  el.hidden = !rooms.length || !$('rdDuelWait').hidden;
  if (rooms.length) lobbyT = setTimeout(refreshLobby, 10000); // keep the waiting times fresh
}
async function joinDuel(code) {
  if (needLogin()) return;
  code = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { G.toast('Duel codes are 4 letters.', true, 2000); return; }
  G.unlock();
  duelWaiting(true);
  $('rdDuelSt').textContent = `Joining room ${code}…`;
  await G.duel.join(code);
  if (!G.duel.room()) { duelWaiting(false); refreshLobby(); }
}
function needLogin() { if (INIT && INIT.user) return false; showLoginPrompt(); return true; }
export async function quickDuel() {
  if (needLogin()) return;
  G.unlock();
  $('rdDuelSub').textContent = 'Someone on this post, right now · same battlefield · best score wins';
  duelWaiting(true);
  $('rdDuelSt').textContent = 'Opening a duel…';
  $('rdDuelMeter').style.width = '100%';
  await G.duel.quick();
  if (!G.duel.room()) duelWaiting(false);
}
async function challengeDuel() {
  if (needLogin()) return;
  G.unlock();
  duelWaiting(true);
  $('rdDuelSt').textContent = 'Opening a duel…';
  await G.duel.create();
  const L = G.duel.room();
  if (!L) { duelWaiting(false); return; }
  $('rdDuelSt').innerHTML = `Room <b class="code">${L.code}</b> · waiting for your friend (or anyone on the post)…`;
  $('rdDuelMeter').style.width = '100%';
  try { await showShareSheet({ title: 'Nightwire live duel', text: `Duel me live in Nightwire, right now. Same battlefield, best score wins.`, data: `l:${L.code}` }); } catch { /* cancelled */ }
}
// the game reports lobby progress here
export function lobby(text, go, L, flag) {
  if (flag === 'nomatch') {
    duelWaiting(false);
    $('rdDuelSub').innerHTML = '<b style="color:#ffb37a">Nobody answered in 60 seconds.</b> Try again, or challenge a friend.';
    refreshLobby();
    return;
  }
  if (!L) { duelWaiting(false); return; }
  duelWaiting(true);
  const st = $('rdDuelSt');
  st.innerHTML = esc(text.replace('Waiting for your friend… send them the code.', 'Waiting for your friend (or anyone on the post)…')) + (go ? '' : ` · room <b class="code">${esc(L.code)}</b>`);
  st.classList.toggle('go', !!go);
  if (go) $('rdDuelMeter').style.width = '100%';
  if (text === 'Fight!') setTimeout(() => duelWaiting(false), 800);
}
export function meter(f) { $('rdDuelMeter').style.width = `${Math.max(0, Math.min(1, f)) * 100}%`; }

// ---------------------------------------------------------------- boot
export async function boot(hooks) {
  G = hooks;
  document.body.classList.add('reddit');
  $('rdPlay').addEventListener('click', primary);
  $('rdPractice').addEventListener('click', practice);
  $('rdQuick').addEventListener('click', quickDuel);
  $('rdChal').addEventListener('click', challengeDuel);
  $('rdDuelX').addEventListener('click', () => { G.duel.leave(); duelWaiting(false); refreshLobby(); });
  $('rdCodeGo').addEventListener('click', () => joinDuel($('rdCode').value));
  $('rdCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinDuel($('rdCode').value); });
  $('rdCode').addEventListener('input', () => { $('rdCode').value = $('rdCode').value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
  // VS AI: the row turns into a level picker, so you choose how hard the rival plays
  const levels = (on) => { $('rdModes').hidden = on; $('rdLevels').hidden = !on; };
  $('rdAI').addEventListener('click', () => levels(true));
  $('rdLvX').addEventListener('click', () => levels(false));
  $('rdLevels').querySelectorAll('[data-lv]').forEach((b) => b.addEventListener('click', () => {
    levels(false); G.unlock();
    G.newGame({ kind: 'ai', level: b.dataset.lv, seed: 0, drop: INIT ? INIT.drop : -1 });
  }));
  $('rdGhosts').addEventListener('click', () => showGhosts('today'));
  $('rdBoard').addEventListener('click', () => showBoard('today'));
  $('rdHow').addEventListener('click', () => $('howBtn').click());
  $('rdChips').addEventListener('click', () => $('chipsBtn').click());
  $('rdRemind').addEventListener('click', remind);
  $('rdShare').addEventListener('click', shareComment);
  $('rdChallenge').addEventListener('click', shareChallenge);
  $('rdOverBoard').addEventListener('click', () => showBoard('today'));
  try {
    INIT = await api('init');
    INIT.endsAt = Date.now() + INIT.msLeft;
    render();
    setInterval(clock, 30000);
    live();
    duelTally();
    refreshLobby();
    const share = getShareData();
    const lm = share && share.match(/^l:([A-Z]{4})$/);
    if (lm && !needLogin()) { duelWaiting(true); $('rdDuelSt').textContent = `Joining room ${lm[1]}…`; G.duel.join(lm[1]).then(() => { if (!G.duel.room()) duelWaiting(false); }); }
    const m = share && share.match(/^g:(\d+):(.+)$/);
    if (m) {
      if (INIT.played || +m[1] < INIT.day || m[2] === INIT.user) fightGhost(m[2], +m[1]);
      else G.toast(`u/${esc(m[2])} challenged you. Fight today's op first, then their ghost unlocks.`, false, 4200);
    }
  } catch (e) {
    $('rdResult').className = 'rd-result on warn';
    $('rdResult').innerHTML = `<div class="rr-sub">Couldn't reach the Daily Op server (${esc(e.message)}). Practice is still open.</div>`;
    $('rdPlay').textContent = 'Practice';
    $('rdPlay').dataset.act = 'solo';
  }
}
