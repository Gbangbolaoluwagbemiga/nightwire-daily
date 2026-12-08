# Event-to-word alignment: for each scene, which tap must land on which spoken word.
# Produces plan.json: per line, a list of source segments [a, b] (seconds in the raw video) and output lengths.
import json, sys, re, subprocess
D = sys.argv[1]; V = D + '/voice'
L = json.load(open(D + '/lines.json')); M = json.load(open(D + '/vmarks.json')); EV = json.load(open(D + '/events.json'))
LEAD, TAIL = 0.2, 0.3
def probe(f): return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))
VDUR = {v: probe(f'{D}/raw/{v}.webm') for v in 'AB'}
def words(i):
    J = json.load(open(f'{V}/words/{i}.json'))
    W = [(re.sub(r'[^a-z]', '', s['text'].lower()), s['offsets']['from'] / 1000) for s in J['transcription'] if s['text'].strip()]
    # measured from the waveform where Whisper's timing drifts (line 05: 'before you deploy' runs 6.44-7.40s)
    FIX = {('05', 'deploy'): 6.95}
    return [(tok, FIX.get((i, tok), t)) for tok, t in W]
# (event name prefix, nth occurrence in the scene, [spoken word candidates], offset seconds)
RULES = {
  '04': [('tap:#go', 0, ['play'], 0.0)],
  '05': [('tap:#rdPlay', 0, ['game'], 0.0), ('tap:#rdPlay', 1, ['deploy'], 0.0)],
  '06': [('drag', 0, ['match'], 0.0)],
  '07': [('tap:#strikeBtn', 0, ['airstrike'], 0.0), ('tap:#bzBtn', 0, ['rocket'], 0.0)],
  '08': [('tap:.up-card', 0, ['keep'], 0.0), ('tap:#upKeep', 0, ['rest', 'run'], 0.0)],
  '10': [('tap:#menuBtn', 0, ['your', 'damage'], -0.1), ('tap:#rdPlay', 0, ['posts', 'appost', 'post', 'war'], 0.0)],
  '11': [('tap:#rdBallot', 0, ['drop'], 0.0)],
  '12': [('tap:#rdGhosts', 0, ['ghosts', 'ghost'], 0.0), ('tap:#rankList', 0, ['fight'], 0.0)],
  '13': [('tap:#rdQuick', 0, ['matches', 'duel', 'live'], 0.0)],
  '14': [('tap:#rdBoard', 0, ['leaderboard', 'board', 'leader'], 0.0)],
}
SPEED_MIN, SPEED_MAX, PRE_MAX = 0.6, 2.4, 9.0
order = [l['id'] for l in L if l['id'] in M]
TAIL_MIN = 0.5
def find_anchors(i):
    v = M[i]['v']; mark = M[i]['t'] + 0.3
    W = words(i); sc = [e for e in EV if e['v'] == v and mark - 0.5 <= e['t'] <= next_mark(i) - 0.15]
    out = []; wi = 0
    for (pre, nth, cands, off) in RULES.get(i, []):
        hits = [e for e in sc if e['name'].startswith(pre)]
        if len(hits) <= nth: continue
        w = next(((t, k) for k, (tok, t) in enumerate(W) if k >= wi and any(tok.startswith(c[:5]) for c in cands)), None)
        if not w: continue
        wi = w[1] + 1; out.append((hits[nth]['t'], LEAD + w[0] + off))
    return sorted(out)
WANT = {}
used_end = {'A': 0.0, 'B': 0.0}
plan = {}
def next_mark_raw(i):
    v, t = M[i]['v'], M[i]['t']
    later = [M[k]['t'] for k in M if M[k]['v'] == v and M[k]['t'] > t + 0.01]
    return min(later) if later else VDUR[v] - 0.3
next_mark = next_mark_raw
for i in order:
    an = find_anchors(i); mark = M[i]['t'] + 0.3
    WANT[i] = max(an[0][0] - an[0][1], mark - PRE_MAX) if an else mark
def end_limit(i):
    v = M[i]['v']; t = M[i]['t']
    nxt = [k for k in order if M[k]['v'] == v and M[k]['t'] > t + 0.01]
    nxt = min(nxt, key=lambda k: M[k]['t']) if nxt else None
    lim = next_mark(i) - 0.15
    if nxt: lim = min(lim, WANT[nxt])
    return lim
for l in L:
    i = l['id']
    if i not in M: continue
    v = M[i]['v']; mark = M[i]['t'] + 0.3
    dur = probe(f'{V}/final/{i}.wav') + LEAD + TAIL
    end_lim = end_limit(i)
    W = words(i)
    sc = [e for e in EV if e['v'] == v and mark - 0.5 <= e['t'] <= end_lim]
    anchors = []; wi = 0
    for (pre, nth, cands, off) in RULES.get(i, []):
        hits = [e for e in sc if e['name'].startswith(pre)]
        if len(hits) <= nth: print(i, 'no event', pre); continue
        e = hits[nth]['t']
        w = next(((t, k) for k, (tok, t) in enumerate(W) if k >= wi and any(tok.startswith(c[:5]) for c in cands)), None)
        if not w: print(i, 'no word', cands); continue
        wi = w[1] + 1
        anchors.append((e, LEAD + w[0] + off))
    # keep anchors in order and within sane speeds
    anchors.sort()
    # the start: first anchor at speed 1, but not before footage already used, nor too far before the scene's mark
    if anchors:
        e0, w0 = anchors[0]
        start = max(e0 - w0, used_end[v], mark - PRE_MAX)
        if (e0 - start) / max(w0, 0.01) < SPEED_MIN: start = max(used_end[v], e0 - w0 * SPEED_MIN)
    else:
        start = max(mark, used_end[v])
    pts = [(start, 0.0)]
    for (e, w) in anchors:
        a, b = pts[-1]
        if w <= b + 0.2 or e <= a + 0.05: continue
        sp = (e - a) / (w - b)
        if SPEED_MIN <= sp <= SPEED_MAX: pts.append((e, w))
        else: print(i, f'anchor dropped (speed {sp:.2f})')
    a, b = pts[-1]
    rest = dur - b
    src_end = min(end_lim, a + rest * (1.0 if i not in ('12', '13', '14', '05', '10', '11') else 1.5))
    if src_end - a < rest * TAIL_MIN: src_end = a + rest * TAIL_MIN  # never slower than 0.5x; may borrow a moment of lead-in
    if src_end <= a + 0.05: src_end = a + 0.1
    pts.append((src_end, dur))
    segs = [(pts[k][0], pts[k + 1][0], pts[k + 1][1] - pts[k][1]) for k in range(len(pts) - 1)]
    used_end[v] = src_end
    plan[i] = {'v': v, 'segs': segs, 'dur': dur, 'anchors': anchors}
    desc = ', '.join(f'[{a:.1f}-{b:.1f}]->{o:.1f}s x{(b - a) / o:.2f}' for a, b, o in segs)
    print(i, f'dur {dur:.1f}', desc, '| taps on words at', [round(w, 2) for e, w in pts[1:-1]])
json.dump(plan, open(D + '/plan.json', 'w'), indent=1)
