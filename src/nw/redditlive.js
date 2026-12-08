// Live duel on Reddit: the same calls the original game made to Nightwire's own server, answered by the Devvit
// server instead (src/server/server.ts, api/live/*). Moves arrive over Reddit realtime on channel duel_<code>.
// liveEvents() returns a small EventSource look-alike so game.js keeps its lobby code unchanged.
import { connectRealtime } from '@devvit/web/client';

async function post(path, body) {
  const r = await fetch(`/api/live/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
const slots = new Map(); // code -> my slot, so I can ignore my own moves on the channel

export const enabled = () => true;
export async function quickLive() { const r = await post('quick'); slots.set(r.code, r.slot); return r; }
export async function createLive() { const r = await post('create'); slots.set(r.code, r.slot); return r; }
export async function joinLive(code) { const r = await post('join', { code }); slots.set(r.code, r.slot); return r; }
export const liveAct = (code, tok, from, acts) => post('act', { code, tok, from, acts });
export const leaveLive = (code, tok) => post('leave', { code, tok });
export async function openRooms() { const r = await fetch('/api/live/open'); const j = await r.json().catch(() => ({})); return r.ok ? j.rooms || [] : []; }
export const liveResult = (code, tok, score, them, theirScore) => post('result', { code, tok, score, them, theirScore }).catch(() => {});

export function liveEvents(code, tok) {
  const fns = { start: [], act: [] };
  const es = { onerror: null, addEventListener: (t, f) => (fns[t] || (fns[t] = [])).push(f), close: () => { closed = true; try { conn && conn.disconnect(); } catch { /* ignore */ } } };
  let closed = false, conn = null, started = false, got = 0;
  const emit = (t, d) => { if (!closed) for (const f of fns[t] || []) f({ data: JSON.stringify(d) }); };
  const onStart = (d) => { if (started) return; started = true; emit('start', d); };
  const onActs = (from, acts) => {
    if (from > got) { catchUp(); return; } // missed something: fetch the whole list again
    const fresh = acts.slice(got - from);
    if (!fresh.length) return;
    emit('act', { from: got, acts: fresh });
    got += fresh.length;
  };
  async function catchUp() {
    try {
      const s = await post('state', { code, tok });
      if (s.started) onStart({ names: s.names, startAt: s.startAt, now: s.now });
      if (s.acts.length > got) onActs(0, s.acts);
    } catch { if (es.onerror) es.onerror(); }
  }
  conn = connectRealtime({
    channel: `duel_${code}`,
    onMessage: (m) => {
      if (m.kind === 'start') onStart(m);
      else if (m.kind === 'act' && m.slot !== slots.get(code)) onActs(m.from, m.acts);
    },
    onConnect: () => catchUp(),
  });
  catchUp();
  // belt and braces: if a realtime message is dropped, polling the state fills the gap
  const poll = setInterval(() => { if (closed) clearInterval(poll); else catchUp(); }, 4000);
  return es;
}
