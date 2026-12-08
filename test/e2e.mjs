// End-to-end against the local harness (node tools/local.mjs 8790): AI soldiers play ranked runs through the API.
import * as E from '../src/nw/engine.js';
import { makeRival } from '../src/nw/rival.js';
import assert from 'node:assert/strict';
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
await fetch(`${B}/internal/on/app/install`, { method: 'POST' });
const init = (await call('alice', 'init')).j;
console.log('op', init.op, 'drop', E.UPGRADES[init.drop].name, 'pool', init.siege.pool);
// 1. can't submit ranked without starting
let r = await call('alice', 'run', { actions: [], ranked: true });
assert.equal(r.status, 409, 'ranked without start');
// 2. alice: full ranked run
assert.equal((await call('alice', 'start', {})).status, 200);
const aliceLog = aiRun(init.seed, init.drop, 'hard');
r = await call('alice', 'run', { actions: aliceLog, ranked: true });
assert.equal(r.status, 200, JSON.stringify(r.j));
console.log('alice', r.j.run.score, 'stage', r.j.run.stage, 'rank', r.j.rank, r.j.run.nights);
// local replay must agree with the server
const chk = E.replay(init.seed, aliceLog, { drop: init.drop });
assert.equal(chk.st.score, r.j.run.score);
// 3. second ranked submit refused, start refused
assert.equal((await call('alice', 'run', { actions: aliceLog, ranked: true })).status, 409);
assert.equal((await call('alice', 'start', {})).status, 409);
// 4. a forged run (score from a different drop) is rejected or differs
const forged = aiRun(init.seed, (init.drop + 1) % 9, 'hard');
assert.equal((await call('bob', 'start', {})).status, 200);
r = await call('bob', 'run', { actions: forged.concat(['9999']), ranked: true });
assert.equal(r.status, 422, 'forged run must fail replay');
// 5. bob: interrupted after 2 nights -> checkpoint -> finalize banks it
const bobLog = aiRun(init.seed, init.drop, 'normal');
const nights = bobLog.map((a, i) => (a[0] === 'N' ? i : -1)).filter((i) => i >= 0);
const cut = bobLog.slice(0, nights[1] + 1);
await call('bob', 'checkpoint', { actions: cut });
let bi = (await call('bob', 'init')).j;
assert.equal(bi.interrupted, true);
r = await call('bob', 'finalize', {});
assert.equal(r.status, 200, JSON.stringify(r.j));
console.log('bob banked', r.j.run.score, 'stage', r.j.run.stage);
// 6. carol: interrupted before any night -> restart allowed
await call('carol', 'start', {});
r = await call('carol', 'finalize', {});
assert.equal(r.j.restart, true);
assert.equal((await call('carol', 'start', {})).status, 200);
r = await call('carol', 'run', { actions: aiRun(init.seed, init.drop, 'easy'), ranked: true });
assert.equal(r.status, 200);
// 7. ghosts: dave (not played) can't see alice's ghost; bob can
assert.equal((await call('dave', `ghost?user=alice`)).status, 403);
const g = await call('bob', `ghost?user=alice`);
assert.equal(g.status, 200);
assert.equal(E.replay(g.j.seed, g.j.actions, { drop: g.j.drop }).st.score, g.j.score);
// 8. votes: majority wins tomorrow's drop
const b = init.ballot.map((x) => x.id);
await call('alice', 'vote', { id: b[2] });
await call('bob', 'vote', { id: b[2] });
await call('carol', 'vote', { id: b[0] });
await call('carol', 'vote', { id: b[2] }); // changed mind
r = await call('dave', 'vote', { id: 99 });
assert.equal(r.status, 400);
const tally = (await call('alice', 'init')).j.ballot;
assert.deepEqual(tally.map((x) => x.n), [0, 0, 3]);
// 9. war room comment + board
r = await call('alice', 'share', {});
assert.equal(r.status, 200);
const board = (await call('alice', 'board?which=today')).j;
console.log('board', board.rows.map((x) => `${x.user}:${x.score}`).join(' '));
assert.equal(board.rows[0].user, 'alice');
// 9b. bob says no to "comment as me": HQ posts it with his name
r = await call('bob', 'share', { asUser: false });
assert.equal(r.j.asApp, true);
// 9c. erin starts, fights 2 nights, closes the app and never comes back: midnight banks her checkpoint
assert.equal((await call('erin', 'start', {})).status, 200);
await call('erin', 'checkpoint', { actions: cut });
const siege = (await call('alice', 'board?which=siege')).j;
console.log('siege', siege.rows.map((x) => `${x.user}:${Math.round(x.score / 10)}`).join(' '));
// 9d. live duel: quick match pairs two soldiers, moves relay, a reconnect catches up, the result is tallied
let q1 = (await call('alice', 'live/quick', {})).j;
assert.equal(q1.matched, false);
let q2 = (await call('carol', 'live/quick', {})).j;
assert.equal(q2.matched, true); assert.equal(q2.code, q1.code); assert.equal(q2.seed, q1.seed); assert.equal(q2.host, 'alice');
assert.equal((await call('dave', 'live/quick', {})).j.matched, false, 'a full room is not offered again');
// open rooms: dave's waiting room is listed for others (not for dave), and a 4-letter code joins it
let open = (await call('erin', 'live/open')).j.rooms;
assert.equal(open.length, 1); assert.equal(open[0].host, 'dave');
assert.equal((await call('dave', 'live/open')).j.rooms.length, 0, 'you do not see your own room');
const dq = (await call('dave', 'live/open')).j;
const droom = open[0].code;
assert.equal((await call('erin', 'live/join', { code: droom })).j.host, 'dave');
assert.equal((await call('frank', 'live/open')).j.rooms.length, 0, 'a filled room leaves the list');
assert.equal((await call('frank', 'live/join', { code: droom })).status, 409, 'a third soldier cannot take a full room');
assert.equal((await call('frank', 'live/join', { code: 'ZZZZ' })).status, 404);
let ar = (await call('alice', 'live/act', { code: q1.code, tok: q1.tok, from: 0, acts: ['S0,0,0,1', 'S1,1,1,2'] })).j;
assert.equal(ar.n, 2);
assert.equal((await call('alice', 'live/act', { code: q1.code, tok: q1.tok, from: 1, acts: ['S1,1,1,2', 'S2,2,2,3'] })).j.n, 3, 'overlapping resend appends only new moves');
let cs = (await call('carol', 'live/state', { code: q1.code, tok: q2.tok })).j;
assert.equal(cs.started, true); assert.deepEqual(cs.names, ['alice', 'carol']); assert.equal(cs.acts.length, 3);
assert.equal((await call('dave', 'live/act', { code: q1.code, tok: 'nope', from: 0, acts: ['x'] })).status, 403);
await call('alice', 'live/result', { code: q1.code, tok: q1.tok, score: 5000, them: 'carol', theirScore: 3000 });
await call('carol', 'live/result', { code: q1.code, tok: q2.tok, score: 3000, them: 'alice', theirScore: 5000 });
const di = (await call('alice', 'init')).j.duels;
assert.equal(di.played, 1); assert.equal(di.top[0].user, 'alice');
console.log('live duel ok', q1.code, di);
// 10. next day: cron posts op #2 with the voted drop, recaps yesterday; streak continues
await fetch(`${B}/__day?shift=1`);
r = await fetch(`${B}/internal/cron/daily`, { method: 'POST' });
assert.equal(r.status, 200);
const d2 = (await call('alice', 'init')).j;
const y = (await call('alice', 'board?which=yesterday')).j;
assert.ok(y.rows.some((x) => x.user === 'erin'), 'cron banked erin\'s checkpoint');
console.log('yesterday', y.rows.map((x) => `${x.user}:${x.score}`).join(' '));
assert.equal(d2.op, init.op + 1);
assert.equal(d2.drop, b[2], 'voted drop applies');
assert.equal(d2.profile.streak, 1);
assert.equal(d2.champ.user, 'alice');
await call('alice', 'start', {});
r = await call('alice', 'run', { actions: aiRun(d2.seed, d2.drop, 'easy'), ranked: true });
assert.equal(r.j.profile.streak, 2, 'streak 2');
// 11. skip a day: streak resets
await fetch(`${B}/__day?shift=3`);
const d4 = (await call('alice', 'init')).j;
assert.equal(d4.profile.streak, 0);
await fetch(`${B}/__day?shift=0`);
const log = await (await fetch(`${B}/__log`)).json();
console.log('reddit calls:', log.map((x) => x[0]).join(','));
console.log(log.find((x) => x[0] === 'comment' && x[1].runAs === 'APP' && x[1].text.includes('is over'))[1].text);
console.log('---');
console.log(log.find((x) => x[0] === 'comment' && x[1].text.includes('reports in'))[1].text);
console.log('---');
console.log(log.find((x) => x[0] === 'comment' && x[1].runAs === 'USER')[1].text);
console.log('ALL E2E CHECKS PASSED');
