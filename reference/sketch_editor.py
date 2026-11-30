import json, copy
deck=json.load(open('ink/play/cards.json'))['cards']
board=json.loads(json.load(open('cs8/data/users/me/chunk-0.json'))['objects'])
maxy=max(o['y']+o['h'] for o in board if o['t']=='frame')
Y=round(maxy+260)
out=[]; gid=[9000]; tid=[900000]
def add(o):
    o.setdefault('id', tid[0]); tid[0]+=1; out.append(o); return o
def T(x,y,w,text,size=16,font=None,**k):
    o={'t':'text','x':x,'y':y,'w':w,'h':10,'text':text,'size':size,'sw':k.pop('sw','2h')}
    if font: o['font']=font
    o.update(k); return add(o)
def R(x,y,w,h,**k): o={'t':'rect','x':x,'y':y,'w':w,'h':h,'sw':k.pop('sw','a')}; o.update(k); return add(o)
def E(x,y,w,h,**k): o={'t':'ellipse','x':x,'y':y,'w':w,'h':h,'sw':k.pop('sw','a')}; o.update(k); return add(o)
def L(x0,y0,x1,y1,wt=1.5,**k): o={'t':'line','pts':[x0,y0,x1,y1],'x':min(x0,x1),'y':min(y0,y1),'w':abs(x1-x0)+1,'h':abs(y1-y0)+1,'wt':wt,'sw':k.pop('sw','2h')}; o.update(k); return add(o)
def frame(x,y,name): return add({'t':'frame','x':x,'y':y,'w':1440,'h':900,'text':name,'clip':True})
def card(i,x,y,k,rot=0,edge=True):
    tpl=deck[i]; g=gid[0]; gid[0]+=1
    fr=add({'t':'frame','x':x,'y':y,'w':360*k,'h':360*k,'r':8*k,'clip':True,'noBorder':True,'noLabel':True,'text':tpl['name']})
    add({'t':'rect','x':x-6*k,'y':y-6*k,'w':(360+12)*k,'h':(360+12)*k,'r':12*k,'sw':'paper','g':g,'gname':tpl['name'],'rot':rot or None})
    for s in tpl['objects']:
        o=copy.deepcopy(s); o.pop('in',None)
        o['x']=x+s['x']*k; o['y']=y+s['y']*k; o['w']=s['w']*k; o['h']=s['h']*k
        if o['t'] in('text','note'): o['x']=x+(s['x']+16)*k-16; o['y']=y+(s['y']+16)*k-16; o['w']=(s['w']-32)*k+32; o['h']=(s['h']-32)*k+32
        for f in ('size','st','r','tracking','outline','trap'):
            if isinstance(o.get(f),(int,float)): o[f]*=k
        if o.get('fill') and 'sp' in o['fill']: o['fill']['sp']*=k
        if 'pts' in o: o['pts']=[(x if i%2==0 else y)+v*k for i,v in enumerate(s['pts'])]
        if 'wt' in o and o['t'] in('line','pen'): o['wt']*=k
        o['g']=g; o['gname']=tpl['name']; o['in']=fr['id']
        add(o)
    if edge: add({'t':'rect','x':x,'y':y,'w':360*k,'h':360*k,'r':8*k,'st':2.5*k,'sw':'a','g':g,'gname':tpl['name']})
MONO='IBM Plex Mono'; SER='Fraunces'
def label(x,y,text,w=300): return T(x,y,w,text,11,MONO,weight=600,caps=True,tracking=1.5)

# ---------- A: the editor
X=0; frame(X,Y,'Make a card · editor')
T(X+24,Y+18,700,'adaptability',44,SER)
T(X+24,Y+76,700,'your version  ·  started from Fede\'s',13,MONO)
L(X+40,Y+124,X+1400,Y+124,2,sw='a')
# tool rail
tools=['rect','ellipse','tri','text','line','image']
for j,t in enumerate(tools):
    ty=Y+170+j*62
    R(X+40,ty,46,46,r=8,st=1.5)
    if t=='rect': R(X+52,ty+14,22,18,r=2)
    if t=='ellipse': E(X+51,ty+12,24,22)
    if t=='tri': add({'t':'tri','x':X+51,'y':ty+12,'w':24,'h':22,'sw':'a'})
    if t=='text': T(X+30,ty+2,66,'Aa',16,SER,align='center')
    if t=='line': L(X+52,ty+34,X+74,ty+12,2,sw='a')
    if t=='image': R(X+51,ty+13,24,20,st=1.5,r=2); E(X+56,ty+17,6,6)
R(X+40,Y+170,46,46,r=8,sw='a')  # selected tool
add({'t':'tri','x':X+51,'y':Y+182,'w':24,'h':22,'sw':'paper'})
# the card, big, on its paper
card(2,X+420,Y+180,1.5)
label(X+420,Y+736,'360 × 360 · black, four passes · drag to draw · ⌥ to scale')
# right panel
px=X+1080
label(px,Y+160,'Ink')
for j,(sw,nm) in enumerate([('paper','Paper'),('a','Pass 1'),('b','Pass 2'),('c','Pass 3'),('d','Pass 4')]):
    E(px+j*58,Y+196,40,40,sw=sw); E(px+j*58,Y+196,40,40,st=1.2,sw='a')
    T(px+j*58-12,Y+238,64,nm,9,MONO,align='center')
E(px+58-5,Y+191,50,50,st=2,sw='a')
label(px,Y+292,'Pattern')
pats=['lines','cross','contour','stipple','wood','weave','topo','fingerprint']
for j,p in enumerate(pats):
    cx=px+(j%4)*74; cy=Y+326+(j//4)*74
    R(cx,cy,60,60,r=6,sw='a',fill={'style':p,'from':1,'to':0,'sp':4,'wt':0.4,'angle':45})
R(px+148-4,Y+326-4,68,68,r=8,st=2)
label(px,Y+492,'Knockout')
R(px,Y+524,300,2,sw='2h',ink=[0,0.5,0,0]); E(px+190,Y+516,18,18)
T(px,Y+540,300,'trap  −0.70 mm   · paper gap',12,MONO)
label(px,Y+600,'Type')
T(px,Y+628,300,'Zorzal  ·  Bold',14,'Space Grotesk')
T(px,Y+652,300,'↔ 100   ↕ 120   Tr −2',12,MONO)
# bottom actions
R(X+1080,Y+780,320,60,r=30,sw='a'); T(X+1080,Y+788,320,'Save my version',18,'Space Grotesk',weight=600,align='center',sw='paper')
T(X+840,Y+796,220,'cancel',16,'Space Grotesk',align='right')
L(X+1000,Y+824,X+1044,Y+824,1.5)
T(X+120,Y+800,600,'Everything is a layer of one card. No pages, no frames, no board.',14,SER,italic=True)

# ---------- B: versions of one value
X=1540; frame(X,Y,'Versions of a value')
T(X+24,Y+18,700,'adaptability',44,SER)
T(X+24,Y+76,700,'7 versions  ·  sorted: most played',13,MONO)
L(X+40,Y+124,X+1400,Y+124,2,sw='a')
order=[2,2,2,2,2,2,2]; names=['Fede','you','Ana','Lu','Mar','Iris','Sam']
picks=[2,6,9,4,0,8,3]
for j,i in enumerate(picks):
    cx=X+48+(j%4)*250; cy=Y+160+(j//4)*330
    card(i,cx,cy,0.6)
    T(cx-16,cy+222,260,'by '+names[j],12,MONO)
    T(cx-16,cy+244,260,['312 plays','new','88 plays','41 plays','9 plays','17 plays','5 plays'][j],11,MONO,ink=[0,0.6,0,0])
add({'t':'rect','x':X+48+250-8,'y':Y+160-8,'w':216+16,'h':216+16,'r':14,'st':5,'sw':'2h','ink':[0,1,0,0]})
# make your own
cx=X+48+3*250; cy=Y+160+330
R(cx,cy,216,216,r=8,st=2,sw='2h',ink=[0,0.6,0,0])
T(cx,cy+80,216,'+',44,SER,align='center')
T(cx,cy+140,216,'make your own',14,'Space Grotesk',align='center')
# side note
T(X+1060,Y+170,340,'The sort draws one version of each value per player.\n\nYou pick which one goes in your deck — or let it be a surprise.',15,SER,italic=True)
R(X+1060,Y+400,300,48,r=24,st=1.5); T(X+1060,Y+402,300,'use in my deck: Fede\'s',14,'Space Grotesk',align='center')

# ---------- C: a new value
X=3080; frame(X,Y,'A new value')
T(X+24,Y+18,700,'add a value',44,SER)
T(X+24,Y+76,800,'a word that isn\'t in the deck yet',13,MONO)
L(X+40,Y+124,X+1400,Y+124,2,sw='a')
T(X+60,Y+190,560,'ternura',64,SER)
L(X+72,Y+284,X+600,Y+284,2,sw='a')
label(X+72,Y+300,'the word, as you\'d say it')
T(X+60,Y+350,560,'cuidar con suavidad, sin prisa',24,SER,italic=True)
L(X+72,Y+402,X+600,Y+402,1.5)
label(X+72,Y+418,'one line: what it means to you')
label(X+72,Y+500,'Close to')
for j,w in enumerate(['cuidado · caring','compasión · compassion','amabilidad · kindness']):
    R(X+72,Y+530+j*52,300,40,r=20,st=1.2); T(X+72,Y+531+j*52,300,w,13,'Space Grotesk',align='center')
T(X+400,Y+540,240,'Is it one of these? Then make a version of it instead.',13,SER,italic=True)
# blank card waiting
R(X+840,Y+190,500,500,r=12,sw='paper'); R(X+840,Y+190,500,500,r=10,st=2,sw='2h',ink=[0,0.6,0,0])
T(X+840,Y+400,500,'ternura',56,SER,align='center',ink=[0,0.35,0,0],sw='2h')
R(X+960,Y+760,260,60,r=30,sw='a'); T(X+960,Y+768,260,'Start drawing',18,'Space Grotesk',weight=600,align='center',sw='paper')

json.dump({'objects':json.dumps(out,separators=(',',':')),'note':'Claude added three sketches for making cards. ⌘Z takes them back.'},open('cs8/inbox-editor.json','w'))
print(len(out),'objects at y',Y)
