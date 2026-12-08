# find the magenta flashes; flash i is flashes[v][i]. Writes vmarks.json (scene starts) and events.json (every tap/drag)
import json,subprocess,sys
D=sys.argv[1]
J=json.load(open(D+'/marks.json')); M=J['marks']; F=J['flashes']
out={}; events=[]
for v in ['A','B']:
    raw=subprocess.run(['ffmpeg','-v','error','-i',f'{D}/raw/{v}.webm','-vf','crop=10:10:6:6,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout
    hits=[i for i in range(len(raw)//3) if raw[3*i]>180 and raw[3*i+1]<90 and raw[3*i+2]>180]
    groups=[]
    for i in hits:
        if groups and i-groups[-1][-1]<=1: groups[-1].append(i)
        else: groups.append([i])
    starts=[g[0]/25 for g in groups]
    print(v,'flashes found',len(starts),'logged',len(F[v]))
    if len(starts)!=len(F[v]): print('  MISMATCH', v)
    for name,t in zip(F[v],starts): events.append({'v':v,'name':name,'t':t})
    at={}
    for name,t in zip(F[v],starts): at.setdefault(name,t)
    for k,m in M.items():
        if m['v']==v and m['name'] in at: out[k]={'v':v,'t':at[m['name']]-m.get('back',0)*1.11}
json.dump(out,open(D+'/vmarks.json','w'),indent=1)
json.dump(events,open(D+'/events.json','w'),indent=1)
print(sorted((k,round(x['t'],2)) for k,x in out.items()))
