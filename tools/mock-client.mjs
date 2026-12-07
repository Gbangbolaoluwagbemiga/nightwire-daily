// Local stand-in for @devvit/web/client.
const q = new URLSearchParams(location.search);
export const context = { subredditName: 'NightwireDaily' };
export function requestExpandedMode() { location.href = `game.html${location.search}`; }
export function navigateTo(u) { console.log('[navigateTo]', u); }
export function showLoginPrompt() { console.log('[login prompt]'); }
export function getShareData() { return q.get('share') || undefined; }
export async function showShareSheet(o) { console.log('[share sheet]', JSON.stringify(o)); window.__lastShare = o; }
let es = null; const subs = new Map();
export function connectRealtime(o) {
  subs.set(o.channel, o.onMessage);
  if (!es) { es = new EventSource('/__rt'); es.onmessage = (e) => { const { ch, msg } = JSON.parse(e.data); const f = subs.get(ch); if (f) f(msg); }; }
  return { disconnect() { subs.delete(o.channel); } };
}
// ?consent=no simulates a player who won't let the app comment as them
export async function canRunAsUser() { return q.get('consent') !== 'no'; }
