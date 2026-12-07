# find the magenta marker flashes in each raw video -> video-time marks
import json,subprocess,sys
D=sys.argv[1]
M=json.load(open(D+'/marks.json'))
out={}
for v in ['A','B']:
    raw=subprocess.run(['ffmpeg','-v','error','-i',f'{D}/raw/{v}.webm','-vf','crop=10:10:6:6,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout
    hits=[i for i in range(len(raw)//3) if raw[3*i]>180 and raw[3*i+1]<90 and raw[3*i+2]>180]
    groups=[]
    for i in hits:
        if groups and i-groups[-1][-1]<=3: groups[-1].append(i)
        else: groups.append([i])
    starts=[g[0]/25 for g in groups]
    ids=sorted([k for k in M if M[k]['v']==v], key=lambda k:M[k]['t'])
    print(v,'flashes',len(starts),'marks',len(ids), [round(s,2) for s in starts])
    for k,s in zip(ids,starts): out[k]={'v':v,'t':s-M[k].get('back',0)*1.11}
json.dump(out,open(D+'/vmarks.json','w'),indent=1)
print(out)
