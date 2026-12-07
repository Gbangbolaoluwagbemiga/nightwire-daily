# find the magenta marker flashes in each raw video; flash i is flashes[v][i]; marks name which flash each line uses
import json,subprocess,sys
D=sys.argv[1]
J=json.load(open(D+'/marks.json')); M=J['marks']; F=J['flashes']
out={}
for v in ['A','B']:
    raw=subprocess.run(['ffmpeg','-v','error','-i',f'{D}/raw/{v}.webm','-vf','crop=10:10:6:6,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout
    hits=[i for i in range(len(raw)//3) if raw[3*i]>180 and raw[3*i+1]<90 and raw[3*i+2]>180]
    groups=[]
    for i in hits:
        if groups and i-groups[-1][-1]<=3: groups[-1].append(i)
        else: groups.append([i])
    starts=[g[0]/25 for g in groups]
    print(v,'flashes found',len(starts),'logged',len(F[v]))
    at=dict(zip(F[v],starts))
    for k,m in M.items():
        if m['v']==v and m['name'] in at: out[k]={'v':v,'t':at[m['name']]-m.get('back',0)*1.11}
json.dump(out,open(D+'/vmarks.json','w'),indent=1)
print(sorted(out.items()))
