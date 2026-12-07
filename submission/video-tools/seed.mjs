// Seed the local harness with a lived-in subreddit: yesterday's op (recapped), today's soldiers, votes.
import * as E from '/Users/mac/Projects/nightwire-daily/src/nw/engine.js';
import { makeRival } from '/Users/mac/Projects/nightwire-daily/src/nw/rival.js';
import fs from 'node:fs';
const B = 'http://localhost:8790';
const call = async (u, path, body) => {
  const r = await fetch(`${B}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { cookie: `u=${u}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json() };
};
function aiRun(seed, drop, level, cut = Infinity) {
  const R = makeRival(seed, level, null, { drop });
  let n = 0;
  while (!R.st.over && R.log.length < cut && n++ < 400000) R.update(0.25);
  return R.log.slice(0, cut);
}
async function play(u, level, cutNights = 0) {
  const init = (await call(u, 'init')).j;
  await call(u, 'start', {});
  let log = aiRun(init.seed, init.drop, level);
  if (cutNights) { const n = log.map((a, i) => (a[0] === 'N' ? i : -1)).filter((i) => i >= 0); if (n[cutNights - 1]) log = log.slice(0, n[cutNights - 1] + 1); await call(u, 'checkpoint', { actions: log }); return (await call(u, 'finalize', {})).j; }
  return (await call(u, 'run', { actions: log, ranked: true })).j;
}
const day = (s) => fetch(`${B}/__day?shift=${s}`);
// yesterday
await day(-1);
await fetch(`${B}/internal/on/app/install`, { method: 'POST' });
const yInit = (await call('kestrel_9', 'init')).j;
const yb = yInit.ballot.map((x) => x.id);
for (const [u, lv] of [['kestrel_9', 'hard'], ['ironhide_ops', 'normal'], ['Oluwagbemiga17', 'normal'], ['nightowl_ng', 'normal'], ['sgt_marmalade', 'easy'], ['lagos_lancer', 'hard'], ['pixel_medic', 'easy']]) {
  const r = await play(u, lv); console.log('y', u, r.run && r.run.score);
}
for (const [u, k] of [['kestrel_9', 1], ['ironhide_ops', 1], ['Oluwagbemiga17', 1], ['nightowl_ng', 0], ['sgt_marmalade', 1], ['lagos_lancer', 2], ['pixel_medic', 1]]) await call(u, 'vote', { id: yb[k] });
// today
await day(0);
await fetch(`${B}/internal/cron/daily`, { method: 'POST' });
const t = (await call('kestrel_9', 'init')).j;
const tb = t.ballot.map((x) => x.id);
for (const [u, lv, cut] of [['kestrel_9', 'normal', 0], ['ironhide_ops', 'easy', 0], ['lagos_lancer', 'normal', 4], ['pixel_medic', 'easy', 0], ['dune_runner', 'easy', 0]]) {
  const r = await play(u, lv, cut); console.log('t', u, r.run && r.run.score, r.siege && Math.round((r.siege.pool - r.siege.dealt) / 10));
}
for (const [u, k] of [['kestrel_9', 0], ['ironhide_ops', 2], ['lagos_lancer', 0], ['pixel_medic', 1], ['dune_runner', 0]]) await call(u, 'vote', { id: tb[k] });
// soldiers who will "hit" live while the camera rolls
const live = {};
for (const [u, lv] of [['nightowl_ng', 'easy'], ['sgt_marmalade', 'easy'], ['vanta_blk', 'normal'], ['quiet_storm', 'normal']]) live[u] = aiRun(t.seed, t.drop, lv);
fs.writeFileSync(new URL('./live.json', import.meta.url), JSON.stringify(live));
console.log('today op', t.op, 'pool', t.siege.pool);
