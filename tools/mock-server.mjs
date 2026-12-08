// Local stand-in for @devvit/web/server: in-memory redis, per-request context, realtime over SSE, logged reddit calls.
import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'node:http';
export const als = new AsyncLocalStorage();
export const context = new Proxy({}, { get: (_, k) => (als.getStore() || {})[k] });
const S = new Map(); // key -> string | Map (hash) | Map (zset member->score)
const z = (k) => { if (!S.has(k)) S.set(k, new Map()); return S.get(k); };
const sorted = (k) => [...z(k).entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
export const redis = {
  async get(k) { const v = S.get(k); return typeof v === 'string' ? v : undefined; },
  async set(k, v, o = {}) { if (o.nx && S.has(k)) return null; S.set(k, String(v)); return 'OK'; },
  async mGet(ks) { return ks.map((k) => (typeof S.get(k) === 'string' ? S.get(k) : null)); },
  async incrBy(k, n) { const v = Number(S.get(k) ?? 0) + n; S.set(k, String(v)); return v; },
  async expire() {},
  async del(...ks) { for (const k of ks.flat()) S.delete(k); },
  async zAdd(k, ...ms) { for (const m of ms) z(k).set(m.member, m.score); return ms.length; },
  async zScore(k, m) { return z(k).get(m); },
  async zRank(k, m) { const i = sorted(k).findIndex((e) => e[0] === m); return i < 0 ? undefined : i; },
  async zIncrBy(k, m, n) { const v = (z(k).get(m) ?? 0) + n; z(k).set(m, v); return v; },
  async zCard(k) { return z(k).size; },
  async zRem(k, ms) { let n = 0; for (const x of ms) n += z(k).delete(x) ? 1 : 0; return n; },
  async zRange(k, a, b, o = {}) { let e = sorted(k); if (o.reverse) e.reverse(); e = e.slice(+a, +b < 0 ? e.length + +b + 1 : +b + 1); return e.map(([member, score]) => ({ member, score })); },
  async hGet(k, f) { return z(k).get(f); },
  async hSet(k, o) { for (const [f, v] of Object.entries(o)) z(k).set(f, String(v)); return 1; },
  async hSetNX(k, f, v) { if (z(k).has(f)) return 0; z(k).set(f, String(v)); return 1; },
  async hIncrBy(k, f, n) { const v = Number(z(k).get(f) ?? 0) + n; z(k).set(f, String(v)); return v; },
  async hGetAll(k) { return Object.fromEntries(z(k)); },
  async hDel(k, fs) { let n = 0; for (const f of fs) n += z(k).delete(f) ? 1 : 0; return n; },
};
export const clients = new Set();
export const realtime = { async send(ch, msg) { for (const c of clients) c.write(`data: ${JSON.stringify({ ch, msg })}\n\n`); } };
export const log = [];
export const reddit = {
  async submitComment(o) { log.push(['comment', o]); console.log('[reddit] comment', o.runAs, JSON.stringify(o.text)); return { id: `t1_${log.length}` }; },
  async submitCustomPost(o) { const id = `t3_day${o.postData?.day}`; log.push(['post', o]); console.log('[reddit] post', o.title); return { id, url: `http://localhost/${id}` }; },
  async setUserFlair(o) { log.push(['flair', o]); console.log('[reddit] flair', o.username, o.text); },
};
export const notifications = {
  async optInCurrentUser() { return { success: true }; },
  async enqueue(o) { console.log('[notify]', o.title, o.recipients.length); return { successCount: o.recipients.length }; },
  async *listOptedInUsersIterator() {},
};
export const createServer = http.createServer;
export const getServerPort = () => 0;
