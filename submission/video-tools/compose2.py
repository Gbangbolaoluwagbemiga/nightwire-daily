# Builds each clip from plan.json (piecewise-timed footage so taps land on their words), then concat and 1.1x.
import json, subprocess, sys, os
D = sys.argv[1]; V = D + '/voice'
L = json.load(open(f'{D}/lines.json')); P = json.load(open(f'{D}/phone.json')); PLAN = json.load(open(f'{D}/plan.json'))
LEAD = 0.2
FADE_IN = {'01': 0.6, '04': 0.35, '15': 0.5}
FADE_OUT = {'03': 0.35, '14': 0.35, '15': 0.8}
def probe(f): return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))
outs = []
for l in L:
    i = l['id']; a = f'{V}/final/{i}.wav'
    fades = []
    if l['scene'] == 'close':
        dur = probe(a) + LEAD + 0.3 + 1.0
    else:
        dur = PLAN[i]['dur']
    if i in FADE_IN: fades.append(f"fade=t=in:st=0:d={FADE_IN[i]}")
    if i in FADE_OUT: fades.append(f"fade=t=out:st={dur - FADE_OUT[i]:.2f}:d={FADE_OUT[i]}")
    fx = (',' + ','.join(fades)) if fades else ''
    aud = f"adelay={int(LEAD*1000)}|{int(LEAD*1000)},apad,atrim=0:{dur:.3f}"
    out = f'{D}/clips/{i}.mp4'
    if l['scene'] == 'close':
        cmd = ['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-t', f'{dur:.3f}', '-i', f'{D}/cap/{i}.png', '-i', a,
               '-filter_complex', f"[0:v]fps=30,format=yuv420p{fx}[v];[1:a]{aud}[a]"]
    else:
        pl = PLAN[i]; v = pl['v']; segs = pl['segs']
        s0 = segs[0][0]; s1 = segs[-1][1]
        n = len(segs)
        parts = [f"[0:v]split={n}" + ''.join(f'[s{k}]' for k in range(n))] if n > 1 else []
        names = []
        for k, (sa, sb, o) in enumerate(segs):
            src = f'[s{k}]' if n > 1 else '[0:v]'
            parts.append(f"{src}trim=start={sa - s0:.3f}:end={sb - s0:.3f},setpts=(PTS-STARTPTS)*{o / (sb - sa):.5f}[p{k}]")
            names.append(f'[p{k}]')
        parts.append(''.join(names) + f"concat=n={n}:v=1:a=0,fps=30,tpad=stop_mode=clone:stop_duration=3,trim=0:{dur:.3f},setpts=PTS-STARTPTS[raw]")
        if v == 'A':
            push = f",scale=2112:1188,zoompan=z='1+0.10*on/({int(dur*30)})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30" if l['scene'] == 'splash-idea' else ''
            g = ';'.join(parts) + f";[raw]null{push}[sv];[sv][1:v]overlay=0:0,format=yuv420p{fx}[v];[2:a]{aud}[a]"
            cmd = ['ffmpeg', '-v', 'error', '-y', '-ss', f'{s0:.3f}', '-t', f'{s1 - s0 + 0.2:.3f}', '-i', f'{D}/raw/{v}.webm', '-loop', '1', '-i', f'{D}/cap/{i}.png', '-i', a, '-filter_complex', g]
        else:
            g = ';'.join(parts) + f";[raw]scale={P['w']}:{P['h']}:flags=lanczos[ph];[1:v][ph]overlay={P['x']}:{P['y']}:shortest=1[s1];[s1][2:v]overlay=0:0,format=yuv420p{fx}[v];[3:a]{aud}[a]"
            cmd = ['ffmpeg', '-v', 'error', '-y', '-ss', f'{s0:.3f}', '-t', f'{s1 - s0 + 0.2:.3f}', '-i', f'{D}/raw/{v}.webm', '-loop', '1', '-t', f'{dur:.3f}', '-i', f'{D}/cap/bg.png', '-loop', '1', '-i', f'{D}/cap/{i}.png', '-i', a, '-filter_complex', g]
            # input order for phone scenes: 0 raw, 1 bg, 2 caption, 3 audio
            cmd[cmd.index('-filter_complex') + 1] = g.replace('[1:v][ph]', '[1:v][ph]').replace('[s1][2:v]', '[s1][2:v]')
    cmd += ['-map', '[v]', '-map', '[a]', '-t', f'{dur:.3f}', '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', out]
    subprocess.run(cmd, check=True)
    outs.append(out)
with open(f'{D}/clips/list.txt', 'w') as fh: fh.write(''.join(f"file '{o}'\n" for o in outs))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{D}/clips/list.txt', '-c', 'copy', f'{D}/full_1x.mp4'], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{D}/full_1x.mp4', '-filter_complex', '[0:v]setpts=PTS/1.1[v];[0:a]atempo=1.1[a]', '-map', '[v]', '-map', '[a]',
                '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', f'{D}/nightwire-daily-demo.mp4'], check=True)
print('final', round(probe(f'{D}/nightwire-daily-demo.mp4'), 1), 's')
