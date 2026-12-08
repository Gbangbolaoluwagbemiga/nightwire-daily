// Nightwire Daily: the Reddit server. Every ranked run is replayed move by move with the game's own engine
// before it counts, so the board, the Siege, streaks and flair are all earned, never claimed.
import {once} from 'node:events'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {
  context,
  notifications,
  realtime,
  reddit,
  redis,
} from '@devvit/web/server'
import type {T2, T3} from '@devvit/web/shared'
// @ts-expect-error plain JS engine, shared with the client
import * as E from '../nw/engine.js'

// ---------------------------------------------------------------- the daily op
const DAY_MS = 86400000
const LAUNCH_DAY = Math.floor(Date.UTC(2026, 11, 4) / DAY_MS) // Daily Op #1
const today = (): number => Math.floor(Date.now() / DAY_MS)
const opNo = (day: number): number => day - LAUNCH_DAY + 1
const seedOf = (day: number): number => E.dailySeed(day) >>> 0
const UP: {name: string; icon: string; desc: string}[] = E.UPGRADES
const BOSSES: {name: string; role: string; color: string}[] = E.BOSSES
// the three supply drops on today's ballot (they arm tomorrow's op), drawn from the day's seed
export function ballot(day: number): number[] {
  const R = E.rng((seedOf(day) ^ 0x51ed) >>> 0)
  const ids = UP.map((_, i) => i)
  const out: number[] = []
  while (out.length < 3)
    out.push(ids.splice(Math.floor((R.next() * ids.length) / 4294967296), 1)[0]!)
  return out
}
// the war machine the whole subreddit besieges today (its name and colour on the shared pool)
const siegeBoss = (day: number) => BOSSES[(day * 7 + 3) % BOSSES.length]!
const SIEGE_PER_SOLDIER = 200_000 // tenths of HP per expected soldier; a solid human run deals 100k-500k
const MAX_ACTIONS = 1500

// ---------------------------------------------------------------- redis keys
const K = {
  live: (code: string) => `live:${code}`, // hash: seed, host, hostTok, guest, guestTok, startAt
  liveActs: (code: string, slot: number) => `live:${code}:a${slot}`,
  liveOpen: () => 'liveopen', // zset: rooms waiting for an opponent, code -> opened at (ms)
  duels: (day: number) => `duels:${day}`,
  duelWins: (day: number) => `duelwins:${day}`,
  op: (day: number) => `op:${day}`, // hash: postId, drop, pool, brokeBy, recap
  postDay: (t3: string) => `post:${t3}`,
  board: (day: number) => `board:${day}`, // zset user -> score
  run: (day: number, u: string) => `run:${day}:${u}`, // JSON of the ranked run
  started: (day: number) => `started:${day}`, // hash user -> ms
  siege: (day: number) => `siege:${day}`, // zset user -> damage
  siegeHp: (day: number) => `siegehp:${day}`, // dealt so far (tenths)
  votes: (day: number) => `votes:${day}`, // hash option -> count
  voted: (day: number) => `voted:${day}`, // hash user -> option
  user: (u: string) => `user:${u}`, // JSON profile
  practice: (day: number) => `practice:${day}`, // zset user -> best practice score (unranked)
  ckpt: (day: number, u: string) => `ckpt:${day}:${u}`, // ranked actions so far (JSON)
}

type Profile = {
  streak: number
  bestStreak: number
  lastDay: number
  bestScore: number
  bestStage: number
  ops: number
  breaker: number // sieges this soldier helped break
}
const blankProfile = (): Profile => ({
  streak: 0,
  bestStreak: 0,
  lastDay: 0,
  bestScore: 0,
  bestStage: 0,
  ops: 0,
  breaker: 0,
})
async function profile(u: string): Promise<Profile> {
  const raw = await redis.get(K.user(u))
  const p = raw ? {...blankProfile(), ...JSON.parse(raw)} : blankProfile()
  if (p.lastDay < today() - 1) p.streak = 0 // a missed day breaks the streak
  return p
}

// ---------------------------------------------------------------- op state
type Op = {day: number; drop: number; pool: number; postId?: string | undefined}
async function opFor(day: number): Promise<Op> {
  const h = await redis.hGetAll(K.op(day))
  if (h.drop !== undefined && h.pool !== undefined)
    return {day, drop: +h.drop, pool: +h.pool, postId: h.postId}
  // frozen the first time anyone touches the op: yesterday's vote picks the supply drop, yesterday's turnout sizes the Siege
  const y = day - 1
  const tally = await redis.hGetAll(K.votes(y))
  const opts = ballot(y)
  let drop = opts[0]!
  let best = -1
  for (const id of opts) {
    const n = +(tally[id] ?? 0)
    if (n > best) {
      best = n
      drop = id
    }
  }
  const soldiers = Math.max(6, Math.ceil((await redis.zCard(K.board(y))) * 1.1))
  await redis.hSetNX(K.op(day), 'drop', String(drop))
  await redis.hSetNX(K.op(day), 'pool', String(soldiers * SIEGE_PER_SOLDIER))
  const h2 = await redis.hGetAll(K.op(day))
  return {day, drop: +h2.drop!, pool: +h2.pool!, postId: h2.postId}
}
async function dayOfPost(t3: string | undefined): Promise<number> {
  const pd = context.postData as {day?: number} | undefined
  if (pd && typeof pd.day === 'number') return pd.day
  if (t3) {
    const d = await redis.get(K.postDay(t3))
    if (d) return +d
  }
  return today()
}

async function siegeState(day: number, op: Op) {
  const dealt = Number((await redis.get(K.siegeHp(day))) ?? 0)
  const top = await redis.zRange(K.siege(day), 0, 2, {by: 'rank', reverse: true})
  const b = siegeBoss(day)
  return {
    name: b.name,
    role: b.role,
    color: b.color,
    pool: op.pool,
    dealt: Math.min(dealt, op.pool),
    down: dealt >= op.pool,
    top: top.map(m => ({user: m.member, dmg: m.score})),
  }
}
async function boardTop(day: number, n = 25) {
  const rows = await redis.zRange(K.board(day), 0, n - 1, {by: 'rank', reverse: true})
  const runs = rows.length ? await redis.mGet(rows.map(r => K.run(day, r.member))) : []
  return rows.map((r, i) => {
    const run = runs[i] ? JSON.parse(runs[i]!) : {}
    return {user: r.member, score: r.score, stage: run.stage ?? 0, kills: run.kills ?? 0, streak: run.streak ?? 0, nights: run.nights ?? ''}
  })
}
async function rankOf(day: number, u: string): Promise<number | null> {
  const r = await redis.zRank(K.board(day), u)
  if (r === undefined) return null
  return (await redis.zCard(K.board(day))) - r
}

// ---------------------------------------------------------------- routes
type Json = Record<string, unknown>
const routes: Record<string, (req: IncomingMessage) => Promise<Json>> = {
  'GET api/init': async () => {
    const day = await dayOfPost(context.postId)
    const op = await opFor(day)
    const u = context.username
    const [prof, mine, started, votedK, tally, players, practice] = await Promise.all([
      u ? profile(u) : Promise.resolve(null),
      u ? redis.get(K.run(day, u)) : Promise.resolve(undefined),
      u ? redis.hGet(K.started(day), u) : Promise.resolve(undefined),
      u ? redis.hGet(K.voted(day), u) : Promise.resolve(undefined),
      redis.hGetAll(K.votes(day)),
      redis.zCard(K.board(day)),
      u ? redis.zScore(K.practice(day), u) : Promise.resolve(undefined),
    ])
    const live = day === today()
    const champ = await redis.zRange(K.board(day - 1), 0, 0, {by: 'rank', reverse: true})
    const played = mine ? JSON.parse(mine) : null
    if (played) delete played.actions
    return {
      day,
      op: opNo(day),
      live,
      seed: seedOf(day),
      drop: op.drop,
      user: u ?? null,
      snoo: context.snoovatar ?? null,
      profile: prof,
      played,
      started: !!started,
      interrupted: !!started && !mine,
      todayPost: live ? null : ((await opFor(today())).postId ?? null),
      practiceBest: practice ?? null,
      rank: u && mine ? await rankOf(day, u) : null,
      players,
      siege: await siegeState(day, op),
      ballot: ballot(day).map(id => ({id, n: +(tally[id] ?? 0)})),
      myVote: votedK === undefined ? null : +votedK,
      board: await boardTop(day, 10),
      champ: champ[0] ? {user: champ[0].member, score: champ[0].score} : null,
      duels: {played: +((await redis.hGet(K.duels(day), 'played')) ?? 0), top: (await redis.zRange(K.duelWins(day), 0, 2, {by: 'rank', reverse: true})).map(r => ({user: r.member, n: r.score}))},
      msLeft: (day + 1) * DAY_MS - Date.now(),
    }
  },

  // the ranked attempt starts: one per soldier per day (quitting or closing the app spends it, like Wordle)
  'POST api/start': async () => {
    const u = need(context.username, 'log in to play the ranked op')
    const day = await dayOfPost(context.postId)
    if (day !== today()) throw new Err(409, "this op is over: open today's post")
    if (await redis.get(K.run(day, u))) throw new Err(409, "you already fought today's op")
    const fresh = await redis.hSetNX(K.started(day), u, String(Date.now()))
    return {ok: true, resumed: !fresh}
  },

  'POST api/run': async req => {
    const u = need(context.username, 'log in to play the ranked op')
    const day = await dayOfPost(context.postId)
    const body = await readJson<{actions: string[]; ranked: boolean}>(req)
    const actions = Array.isArray(body.actions) ? body.actions.slice(0, MAX_ACTIONS).map(String) : []
    const op = await opFor(day)
    const check = E.replay(seedOf(day), actions, {drop: op.drop})
    if (!check.ok) throw new Err(422, `replay rejected the run: ${check.reason}`)
    const st = check.st
    if (!body.ranked) {
      // practice: unranked, only your best is kept
      const prev = (await redis.zScore(K.practice(day), u)) ?? -1
      if (st.score > prev) await redis.zAdd(K.practice(day), {member: u, score: st.score})
      return {ok: true, practice: true, score: st.score}
    }
    if (day !== today()) throw new Err(409, 'this op is over')
    if (!(await redis.hGet(K.started(day), u))) throw new Err(409, 'no ranked attempt was started')
    return commitRanked(u, day, actions, st, op)
  },

  // the ranked run so far, saved after every night: if the app closes mid-run, this is what counts
  'POST api/checkpoint': async req => {
    const u = need(context.username, 'log in first')
    const day = await dayOfPost(context.postId)
    if (day !== today() || !(await redis.hGet(K.started(day), u)) || (await redis.get(K.run(day, u)))) return {ok: false}
    const body = await readJson<{actions: string[]}>(req)
    const actions = Array.isArray(body.actions) ? body.actions.slice(0, MAX_ACTIONS).map(String) : []
    await redis.set(K.ckpt(day, u), JSON.stringify(actions))
    await redis.expire(K.ckpt(day, u), 3 * 86400)
    return {ok: true}
  },

  // an interrupted ranked attempt: bank the last checkpoint (or, if no night was fought yet, start over)
  'POST api/finalize': async () => {
    const u = need(context.username, 'log in first')
    const day = await dayOfPost(context.postId)
    if (day !== today()) throw new Err(409, 'this op is over')
    if (await redis.get(K.run(day, u))) throw new Err(409, "you already fought today's op")
    const raw = await redis.get(K.ckpt(day, u))
    if (!raw) {
      await redis.hDel(K.started(day), [u])
      return {ok: true, restart: true}
    }
    const actions = JSON.parse(raw) as string[]
    const op = await opFor(day)
    const check = E.replay(seedOf(day), actions, {drop: op.drop})
    if (!check.ok) throw new Err(422, `replay rejected the run: ${check.reason}`)
    return commitRanked(u, day, actions, check.st, op)
  },

  'GET api/board': async req => {
    const day = await dayOfPost(context.postId)
    const q = new URL(req.url ?? '', 'http://x').searchParams
    const which = q.get('which') ?? 'today'
    if (which === 'streaks') {
      const rows = await boardTop(day, 200)
      return {rows: rows.sort((a, b) => b.streak - a.streak || b.score - a.score).slice(0, 25)}
    }
    if (which === 'siege') {
      const rows = await redis.zRange(K.siege(day), 0, 24, {by: 'rank', reverse: true})
      return {rows: rows.map(r => ({user: r.member, score: r.score}))}
    }
    const d = which === 'yesterday' ? day - 1 : day
    return {day: d, op: opNo(d), rows: await boardTop(d, 50), me: context.username ? await rankOf(d, context.username) : null}
  },

  // a soldier's ranked run, so you can fight it as a ghost on the same battlefield
  'GET api/ghost': async req => {
    const q = new URL(req.url ?? '', 'http://x').searchParams
    const day = Number(q.get('day') ?? (await dayOfPost(context.postId)))
    const who = String(q.get('user') ?? '')
    const raw = await redis.get(K.run(day, who))
    if (!raw) throw new Err(404, 'no run to fight')
    const run = JSON.parse(raw)
    const op = await opFor(day)
    // ghosts open after your own ranked shot (or once the op is over), so nobody copies the leader's moves
    const u = context.username
    if (day === today() && u !== who && !(u && (await redis.get(K.run(day, u)))))
      throw new Err(403, "fight today's op first, then you can duel the ghosts")
    return {day, seed: seedOf(day), drop: op.drop, user: who, score: run.score, stage: run.stage, actions: run.actions}
  },

  'POST api/vote': async req => {
    const u = need(context.username, 'log in to vote')
    const day = await dayOfPost(context.postId)
    if (day !== today()) throw new Err(409, 'voting for this op is closed')
    const {id} = await readJson<{id: number}>(req)
    if (!ballot(day).includes(id)) throw new Err(400, 'not on the ballot')
    const prev = await redis.hGet(K.voted(day), u)
    if (prev !== undefined) await redis.hIncrBy(K.votes(day), prev, -1)
    await redis.hSet(K.voted(day), {[u]: String(id)})
    await redis.hIncrBy(K.votes(day), String(id), 1)
    const tally = await redis.hGetAll(K.votes(day))
    const out = ballot(day).map(b => ({id: b, n: +(tally[b] ?? 0)}))
    await realtime.send(`op_${day}`, {kind: 'vote', ballot: out}).catch(() => {})
    return {ballot: out, myVote: id}
  },

  // post your result to the war room (the post's comments), as you
  'POST api/share': async req => {
    const u = need(context.username, 'log in first')
    const {asUser = true} = await readJson<{asUser?: boolean}>(req).catch(() => ({asUser: true}))
    const t3 = need(context.postId, 'no post') as T3
    const day = await dayOfPost(t3)
    const raw = await redis.get(K.run(day, u))
    if (!raw) throw new Err(404, 'fight the op first')
    const run = JSON.parse(raw)
    const text = shareText(day, run, await rankOf(day, u), await redis.zCard(K.board(day)))
    // as the player if they allowed it; otherwise (or if Reddit refuses) the app posts it and names them
    if (asUser) {
      try {
        const c = await reddit.submitComment({id: t3, text, runAs: 'USER'})
        return {ok: true, id: c.id}
      } catch (e) {
        console.error('share as user', e)
      }
    }
    const c = await reddit.submitComment({id: t3, text: `**u/${u}** reports in:\n\n${text}`, runAs: 'APP'})
    return {ok: true, id: c.id, asApp: true}
  },

  'POST api/remind': async () => {
    need(context.userId, 'log in first')
    const r = await notifications.optInCurrentUser()
    return {ok: r.success}
  },

  // ---------------------------------------------------------------- live duel: two soldiers, one random battlefield, at the same time
  // Rooms live in Redis for 30 minutes. Moves are relayed over Reddit realtime on channel duel_<code>; each side
  // only ever appends to its own list, so a resend after a dropped request is harmless.
  'POST api/live/quick': async () => {
    const u = need(context.username, 'log in to duel')
    for (const r of await openRooms()) {
      if (r.host === u) continue
      try { return {...(await joinRoom(r.code, u)), matched: true} } catch { /* taken a moment ago: try the next */ }
    }
    for (const r of await openRooms()) if (r.host === u) await closeRoom(r.code) // one waiting room per soldier
    return {...(await openRoom(u)), matched: false, wait: LIVE_WAIT_MS}
  },
  // rooms waiting for an opponent, so anyone on the post can jump in
  'GET api/live/open': async () => {
    const u = context.username
    return {rooms: (await openRooms()).filter(r => r.host !== u).slice(0, 5).map(r => ({code: r.code, host: r.host, age: Date.now() - r.at}))}
  },
  'POST api/live/create': async () => {
    const u = need(context.username, 'log in to duel')
    for (const r of await openRooms()) if (r.host === u) await closeRoom(r.code)
    return openRoom(u)
  },
  'POST api/live/join': async req => {
    const u = need(context.username, 'log in to duel')
    const {code} = await readJson<{code: string}>(req)
    return joinRoom(String(code ?? '').toUpperCase(), u)
  },
  'POST api/live/act': async req => {
    const {code, tok, from, acts} = await readJson<{code: string; tok: string; from: number; acts: string[]}>(req)
    const room = await redis.hGetAll(K.live(code))
    const slot = room.hostTok === tok ? 0 : room.guestTok === tok ? 1 : -1
    if (slot < 0) throw new Err(403, 'not in this room')
    const key = K.liveActs(code, slot)
    const have = JSON.parse((await redis.get(key)) ?? '[]') as string[]
    const add = (Array.isArray(acts) ? acts.map(String) : []).slice(Math.max(0, have.length - Number(from || 0)))
    if (Number(from) > have.length || !add.length) return {n: have.length}
    const all = have.concat(add).slice(0, MAX_ACTIONS + 1)
    await redis.set(key, JSON.stringify(all))
    await redis.expire(key, LIVE_TTL)
    await realtime.send(`duel_${code}`, {kind: 'act', slot, from: have.length, acts: add}).catch(() => {})
    return {n: all.length}
  },
  // what a (re)connecting player missed: the start signal and the other side's moves so far
  'POST api/live/state': async req => {
    const {code, tok} = await readJson<{code: string; tok: string}>(req)
    const room = await redis.hGetAll(K.live(code))
    const slot = room.hostTok === tok ? 0 : room.guestTok === tok ? 1 : -1
    if (slot < 0) throw new Err(403, 'not in this room')
    const theirs = JSON.parse((await redis.get(K.liveActs(code, 1 - slot))) ?? '[]') as string[]
    return {started: !!room.startAt, names: [room.host, room.guest ?? ''], startAt: Number(room.startAt ?? 0), now: Date.now(), acts: theirs}
  },
  'POST api/live/leave': async req => {
    const {code, tok} = await readJson<{code: string; tok: string}>(req)
    const room = await redis.hGetAll(K.live(code))
    if (room.hostTok === tok && !room.guest) await closeRoom(code)
    return {ok: true}
  },
  // a finished duel: the winner's tally, shown on the deck and in the live feed
  'POST api/live/result': async req => {
    const u = need(context.username, 'log in first')
    const {code, tok, score, them, theirScore} = await readJson<{code: string; tok: string; score: number; them: string; theirScore: number}>(req)
    const room = await redis.hGetAll(K.live(code))
    const slot = room.hostTok === tok ? 0 : room.guestTok === tok ? 1 : -1
    if (slot < 0 || room[`done${slot}`]) return {ok: false}
    await redis.hSet(K.live(code), {[`done${slot}`]: '1'})
    const day = today()
    if (!room[`done${1 - slot}`]) await redis.hIncrBy(K.duels(day), 'played', 1) // once per duel, whoever reports first
    if (score > theirScore) {
      await redis.zIncrBy(K.duelWins(day), u, 1)
      await realtime.send(`op_${day}`, {kind: 'duel', winner: u, loser: them, score, theirScore}).catch(() => {})
    }
    return {ok: true}
  },

  // ---------------------------------------------------------------- reddit hooks
  'POST internal/on/app/install': async () => {
    const op = await opFor(today())
    if (!op.postId) await postOp(today())
    return {}
  },
  'POST internal/menu/post-op': async () => {
    const day = today()
    const op = await opFor(day)
    if (op.postId) return {showToast: {text: `Daily Op #${opNo(day)} is already up.`}, navigateTo: `https://www.reddit.com/comments/${op.postId.slice(3)}`}
    const post = await postOp(day)
    return {showToast: {text: `Daily Op #${opNo(day)} posted.`, appearance: 'success'}, navigateTo: post.url}
  },
  // every day at 00:00 UTC: wrap up yesterday in its comments, post today's op, ping opted-in soldiers
  'POST internal/cron/daily': async () => {
    const day = today()
    await settle(day - 1).catch(e => console.error('settle', e))
    await recap(day - 1).catch(e => console.error('recap', e))
    const op = await opFor(day)
    if (!op.postId) {
      const post = await postOp(day)
      await remindAll(day, post.id).catch(e => console.error('remind', e))
    }
    return {}
  },
}


// ---------------------------------------------------------------- live duel rooms
const LIVE_WAIT_MS = 60_000
const LIVE_TTL = 30 * 60
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const rand = (n: number) => Array.from({length: n}, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')
async function openRoom(u: string) {
  let code = rand(4)
  for (let i = 0; i < 8 && (await redis.hGet(K.live(code), 'host')); i++) code = rand(4)
  const tok = rand(16)
  const seed = Math.floor(Math.random() * 2 ** 32) >>> 0
  await redis.hSet(K.live(code), {seed: String(seed), host: u, hostTok: tok, created: String(Date.now())})
  await redis.expire(K.live(code), LIVE_TTL)
  await redis.zAdd(K.liveOpen(), {member: code, score: Date.now()})
  await lobbyChanged()
  return {code, tok, seed, slot: 0}
}
const OPEN_MAX_MS = 10 * 60_000 // a room nobody joins drops off the list after 10 minutes
async function openRooms(): Promise<{code: string; host: string; at: number}[]> {
  const rows = await redis.zRange(K.liveOpen(), 0, 19, {by: 'rank'})
  const out: {code: string; host: string; at: number}[] = []
  for (const r of rows) {
    const room = await redis.hGetAll(K.live(r.member))
    if (!room.host || room.guest || Date.now() - r.score > OPEN_MAX_MS) { await redis.zRem(K.liveOpen(), [r.member]); continue }
    out.push({code: r.member, host: room.host, at: r.score})
  }
  return out
}
async function closeRoom(code: string) {
  await redis.del(K.live(code))
  await redis.zRem(K.liveOpen(), [code])
  await lobbyChanged()
}
async function lobbyChanged() { await realtime.send(`op_${today()}`, {kind: 'lobby'}).catch(() => {}) }
async function joinRoom(code: string, u: string) {
  const room = await redis.hGetAll(K.live(code))
  if (!room.host) throw new Err(404, 'that duel has closed')
  if (room.host === u) throw new Err(409, "that's your own duel")
  if (room.guest && room.guest !== u) throw new Err(409, 'someone already took that duel')
  const tok = room.guestTok ?? rand(16)
  const startAt = room.startAt ? Number(room.startAt) : Date.now() + 3500
  await redis.hSet(K.live(code), {guest: u, guestTok: tok, startAt: String(startAt)})
  await redis.zRem(K.liveOpen(), [code])
  await lobbyChanged()
  await realtime.send(`duel_${code}`, {kind: 'start', names: [room.host, u], startAt, now: Date.now()}).catch(() => {})
  return {code, tok, seed: Number(room.seed) >>> 0, slot: 1, host: room.host}
}

// ---------------------------------------------------------------- the ranked result: board, Siege, streak, flair, live feed
type St = {score: number; stageNo: number; bossesDown: number; damage: number; over: boolean}
async function commitRanked(u: string, day: number, actions: string[], st: St, op: Op): Promise<Json> {
    const p = await profile(u)
    const streak = p.lastDay >= day ? p.streak : p.streak + 1
    const run = {
      score: st.score,
      stage: st.stageNo,
      kills: st.bossesDown,
      damage: st.damage,
      over: st.over,
      n: actions.length,
      actions,
      nights: nightLog(seedOf(day), actions, op.drop),
      streak,
      t: Date.now(),
    }
    // first ranked result wins: a second submit can't overwrite it
    const set = await redis.set(K.run(day, u), JSON.stringify(run), {nx: true})
    if (!set) throw new Err(409, "you already fought today's op")
    await redis.zAdd(K.board(day), {member: u, score: st.score})
    // Siege: everything you hit tonight comes off the subreddit's shared pool
    const dealt = await redis.incrBy(K.siegeHp(day), st.damage)
    await redis.zIncrBy(K.siege(day), u, st.damage)
    const broke = dealt - st.damage < op.pool && dealt >= op.pool
    if (broke) await redis.hSet(K.op(day), {brokeBy: u, brokeAt: String(Date.now())})
    p.streak = streak
    p.bestStreak = Math.max(p.bestStreak, streak)
    p.lastDay = Math.max(p.lastDay, day)
    p.bestScore = Math.max(p.bestScore, st.score)
    p.bestStage = Math.max(p.bestStage, st.stageNo)
    p.ops += 1
    if (broke) p.breaker += 1
    await redis.set(K.user(u), JSON.stringify(p))
    const rank = await rankOf(day, u)
    await setFlair(u, p, rank)
    await realtime
      .send(`op_${day}`, {kind: 'hit', user: u, dmg: st.damage, dealt: Math.min(dealt, op.pool), pool: op.pool, score: st.score, stage: st.stageNo, broke})
      .catch(() => {})
    const {actions: _a, ...pub} = run
    return {ok: true, rank, players: await redis.zCard(K.board(day)), profile: p, broke, siege: await siegeState(day, op), run: pub}
}

// ---------------------------------------------------------------- posts, recap, flair, reminders
async function postOp(day: number) {
  const op = await opFor(day)
  const b = siegeBoss(day)
  const drop = UP[op.drop]!
  const post = await reddit.submitCustomPost({
    title: `Nightwire Daily Op #${opNo(day)}: ${b.name} is over the city · HQ drops ${drop.name}`,
    entry: 'default',
    postData: {day},
  })
  await redis.hSet(K.op(day), {postId: post.id})
  await redis.set(K.postDay(post.id), String(day))
  return post
}

// at midnight: anyone who started a ranked run but never came back gets their last checkpoint banked,
// so the board, the Siege and their streak are right before the recap is written
async function settle(day: number) {
  const op = await opFor(day)
  const started = Object.keys(await redis.hGetAll(K.started(day)))
  for (const u of started) {
    if (await redis.get(K.run(day, u))) continue
    const raw = await redis.get(K.ckpt(day, u))
    if (!raw) continue
    const actions = JSON.parse(raw) as string[]
    const check = E.replay(seedOf(day), actions, {drop: op.drop})
    if (!check.ok) { console.error('settle replay', u, check.reason); continue }
    await commitRanked(u, day, actions, check.st, op).catch(e => console.error('settle', u, e))
  }
}

async function recap(day: number) {
  const op = await opFor(day)
  if (!op.postId) return
  const h = await redis.hGetAll(K.op(day))
  if (h.recap) return
  const top = await boardTop(day, 3)
  const players = await redis.zCard(K.board(day))
  const s = await siegeState(day, op)
  const tally = await redis.hGetAll(K.votes(day))
  const next = UP[(await opFor(day + 1)).drop]!
  const medal = ['🥇', '🥈', '🥉']
  const votes = Object.values(tally).reduce((a, b) => a + +b, 0)
  const lines = [
    `**Daily Op #${opNo(day)} is over.** ${players} soldier${players === 1 ? '' : 's'} fought ${s.name}.`,
    '',
    ...top.map((r, i) => `${medal[i]} u/${r.user}: ${r.score.toLocaleString('en-US')} · stage ${r.stage} · ${r.kills} war machines down  `),
    '',
    s.down
      ? `💥 **The Siege broke.** ${s.name} went down${h.brokeBy ? `, finished by u/${h.brokeBy}` : ''}.`
      : `🛡 The Siege held: ${s.name} kept ${Math.round((s.pool - s.dealt) / 10).toLocaleString('en-US')} HP. Bring more soldiers today.`,
    '',
    `📦 ${votes} vote${votes === 1 ? '' : 's'} in: today HQ drops **${next.icon} ${next.name}** for everyone.`,
  ]
  await reddit.submitComment({id: op.postId as T3, text: lines.join('\n'), runAs: 'APP'})
  await redis.hSet(K.op(day), {recap: '1'})
}

async function setFlair(u: string, p: Profile, rank: number | null) {
  const sub = context.subredditName
  if (!sub) return
  const badge = rank === 1 ? '🥇 ' : rank === 2 ? '🥈 ' : rank === 3 ? '🥉 ' : ''
  const text = `${badge}🔥${p.streak} · stage ${p.bestStage}${p.breaker ? ` · 💥${p.breaker}` : ''}`
  await reddit
    .setUserFlair({subredditName: sub, username: u, text, backgroundColor: '#2a3324', textColor: 'light'})
    .catch(e => console.error('flair', e))
}

async function remindAll(day: number, t3: string) {
  const b = siegeBoss(day)
  let batch: {userId: T2; link: T3; data: Record<string, string>}[] = []
  const flush = async () => {
    if (!batch.length) return
    await notifications.enqueue({title: `Daily Op #${opNo(day)} is live`, body: `${b.name} is over the city. Keep your streak alive.`, recipients: batch})
    batch = []
  }
  for await (const id of notifications.listOptedInUsersIterator()) {
    batch.push({userId: id as T2, link: t3 as T3, data: {}})
    if (batch.length >= 1000) await flush()
  }
  await flush()
}

// one emoji per night: how each night of the run ended (for the war-room comment)
export function nightLog(seed: number, actions: string[], drop: number): string {
  const run = E.newRun(seed, E.plain, {drop})
  let out = ''
  for (const a of actions) {
    const act = E.parseAction(a)
    if (act.pick !== undefined) E.pickUpgrade(run.st, act.pick)
    else if (act.night) {
      const sc = E.runNight(run, act.strikes, act.bz)
      out += sc.outcome === 'kill' ? '💥' : sc.outcome === 'hold' ? '🟧' : '☠️'
    } else E.playMove(run, act.a, act.b)
  }
  return out
}
type RunRec = {score: number; stage: number; kills: number; damage: number; nights: string; streak: number}
function shareText(day: number, run: RunRec, rank: number | null, players: number): string {
  return [
    `**Nightwire Daily Op #${opNo(day)}** · stage ${run.stage} · ${run.kills} war machine${run.kills === 1 ? '' : 's'} down`,
    '',
    run.nights || '☠️',
    '',
    `${run.score.toLocaleString('en-US')} pts${rank ? ` · #${rank} of ${players}` : ''} · ${Math.round(run.damage / 10).toLocaleString('en-US')} Siege damage · 🔥${run.streak}-day streak`,
  ].join('\n')
}

// ---------------------------------------------------------------- plumbing
class Err extends Error {
  status: number
  constructor(status: number, msg: string) {
    super(msg)
    this.status = status
  }
}
function need<T>(v: T | undefined | null, msg: string): T {
  if (v === undefined || v === null || v === '') throw new Err(401, msg)
  return v
}

export async function onReq(reqMsg: IncomingMessage, rspMsg: ServerResponse): Promise<void> {
  try {
    const path = (reqMsg.url ?? '').split('?')[0]!.replace(/^\//, '')
    const fn = routes[`${reqMsg.method} ${path}`]
    if (!fn) return writeJson(404, {error: 'not found'}, rspMsg)
    writeJson(200, await fn(reqMsg), rspMsg)
  } catch (err) {
    if (err instanceof Err) return writeJson(err.status, {error: err.message}, rspMsg)
    console.error(`server error; ${err instanceof Error ? err.stack : err}`)
    writeJson(500, {error: 'server error'}, rspMsg)
  }
}
async function readJson<T>(reqMsg: IncomingMessage): Promise<T> {
  const chunks: Uint8Array[] = []
  let n = 0
  reqMsg.on('data', chunk => {
    n += chunk.length
    if (n < 256 * 1024) chunks.push(chunk)
  })
  await once(reqMsg, 'end')
  try {
    return JSON.parse(`${Buffer.concat(chunks)}`) as T
  } catch {
    throw new Err(400, 'bad json')
  }
}
function writeJson(status: number, json: unknown, rsp: ServerResponse): void {
  const body = JSON.stringify(json)
  rsp.writeHead(status, {'Content-Length': Buffer.byteLength(body), 'Content-Type': 'application/json'})
  rsp.end(body)
}
