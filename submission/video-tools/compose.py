# One clip per narration line, then concat, then 1.1x. Usage: python3 compose.py <demo dir> [audio dir]
import json, subprocess, sys, os
D = sys.argv[1]
AUD = sys.argv[2] if len(sys.argv) > 2 else os.path.join(D, 'audio')
L = json.load(open(f'{D}/lines.json'))
M = json.load(open(f'{D}/vmarks.json'))
P = json.load(open(f'{D}/phone.json'))
def probe(f):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))
VDUR = {v: probe(f'{D}/raw/{v}.webm') for v in 'AB'}
LEAD, TAIL = 0.35, 0.55
# scenes whose action runs longer than the line: use the span up to the next scene and play it faster
SPAN = {'05': 16, '10': 14, '11': 12, '12': 15, '13': 18, '14': 11}
FADE_IN = {'01': 0.6, '04': 0.35, '15': 0.5}
FADE_OUT = {'03': 0.35, '14': 0.35, '15': 0.8}
order = sorted(M, key=lambda k: (M[k]['v'], M[k]['t']))
def next_mark(id):
    v, t = M[id]['v'], M[id]['t']
    later = [M[k]['t'] for k in M if M[k]['v'] == v and M[k]['t'] > t]
    return min(later) if later else VDUR[v] - 0.3
os.makedirs(f'{D}/clips', exist_ok=True)
outs = []
for l in L:
    id = l['id']
    a = f'{AUD}/{id}.aiff' if os.path.exists(f'{AUD}/{id}.aiff') else f'{AUD}/{id}.wav'
    ad = probe(a)
    dur = ad + LEAD + TAIL + (1.0 if l['scene'] == 'close' else 0)
    fades = []
    if id in FADE_IN: fades.append(f"fade=t=in:st=0:d={FADE_IN[id]}")
    if id in FADE_OUT: fades.append(f"fade=t=out:st={dur - FADE_OUT[id]:.2f}:d={FADE_OUT[id]}")
    fx = (',' + ','.join(fades)) if fades else ''
    aud = f"[A]adelay={int(LEAD*1000)}|{int(LEAD*1000)},apad,atrim=0:{dur:.3f}[a]"
    out = f'{D}/clips/{id}.mp4'
    if l['scene'] == 'close':
        cmd = ['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{dur:.3f}', '-i', f'{D}/cap/{id}.png', '-i', a,
               '-filter_complex', f"[0:v]fps=30,format=yuv420p{fx}[v];[1:a]anull[A];{aud}"]
    else:
        v = M[id]['v']; s = M[id]['t'] + 0.3
        span = dur
        if id in SPAN: span = max(dur, min(SPAN[id], next_mark(id) - s - 0.15))
        f = span / dur
        src = ['-ss', f'{s:.3f}', '-t', f'{span + 0.5:.3f}', '-i', f'{D}/raw/{v}.webm']
        if v == 'A':
            push = ",scale=2112:1188,zoompan=z='1+0.10*on/({n})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30".format(n=int(dur*30)) if l['scene'] == 'splash-idea' else ''
            g = f"[0:v]setpts=(PTS-STARTPTS)/{f:.4f},fps=30{push},trim=0:{dur:.3f}[sv];[sv][1:v]overlay=0:0,format=yuv420p{fx}[v]"
            cmd = ['ffmpeg', '-v', 'error', '-y'] + src + ['-loop', '1', '-i', f'{D}/cap/{id}.png', '-i', a, '-filter_complex', g + f";[2:a]anull[A];{aud}"]
        else:
            g = (f"[1:v]setpts=(PTS-STARTPTS)/{f:.4f},fps=30,scale={P['w']}:{P['h']}:flags=lanczos,trim=0:{dur:.3f}[ph];"
                 f"[0:v][ph]overlay={P['x']}:{P['y']}:shortest=1[s1];[s1][2:v]overlay=0:0,format=yuv420p{fx}[v]")
            cmd = ['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{dur:.3f}', '-i', f'{D}/cap/bg.png'] + src + ['-loop', '1', '-i', f'{D}/cap/{id}.png', '-i', a,
                   '-filter_complex', g + f";[3:a]anull[A];{aud}"]
        print(id, v, f'start {s:.1f}s span {span:.1f}s -> {dur:.1f}s (x{f:.2f})')
    cmd += ['-map', '[v]', '-map', '[a]', '-t', f'{dur:.3f}', '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', out]
    subprocess.run(cmd, check=True)
    outs.append(out)
with open(f'{D}/clips/list.txt', 'w') as fh:
    fh.write(''.join(f"file '{o}'\n" for o in outs))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{D}/clips/list.txt', '-c', 'copy', f'{D}/full_1x.mp4'], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{D}/full_1x.mp4', '-filter_complex', '[0:v]setpts=PTS/1.1[v];[0:a]atempo=1.1[a]', '-map', '[v]', '-map', '[a]',
                '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', f'{D}/nightwire-daily-demo.mp4'], check=True)
print('final', round(probe(f'{D}/nightwire-daily-demo.mp4'), 1), 's')
