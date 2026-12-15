# turns the renders into the small files the Shop loads
from PIL import Image
import numpy as np, os, json
o=os.path.dirname(os.path.abspath(__file__))+'/out/'; d=os.path.dirname(os.path.abspath(__file__))+'/../../docs/shop/'; os.makedirs(d,exist_ok=True)
save=lambda im,n,q: (im.save(d+n+'.webp',quality=q,method=6,alpha_quality=90),print(n,im.size,os.path.getsize(d+n+'.webp')>>10,'kB'))
save(Image.open(o+'base.png').convert('RGBA').resize((1440,round(1440*12.2/13.4)),Image.LANCZOS),'machine',88)
def light(n,w,white=False):
    a=np.asarray(Image.open(o+n+'.png').convert('RGBA')).astype(float)/255; rgb=a[...,:3]*a[...,3:]; rgb=np.clip(rgb-.012,0,1); m=rgb.max(2); col=np.where(m[...,None]>0,rgb/np.maximum(m,1e-4)[...,None],0)
    if white: col=np.ones_like(col)
    im=Image.fromarray((np.dstack([col,m])*255).round().astype('uint8'),'RGBA'); W,H=im.size
    ys,xs=np.where(m>.03); b=(max(0,xs.min()-6),max(0,ys.min()-6),min(W,xs.max()+7),min(H,ys.max()+7)); im=im.crop(b); k=w/W
    save(im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS),n,82); return [round(x,3) for x in (b[0]/W*100,b[1]/H*100,(b[2]-b[0])/W*100,(b[3]-b[1])/H*100)]
css={n:light(n,1100,n.startswith('neon')) for n in ['bulb0','bulb1','bulb2','neon0','neon1','btn0','btn1']}
L=[Image.open(f'{o}lever{i}.png').convert('RGBA') for i in range(12)]; w,h=L[0].size; sh=Image.new('RGBA',(w*12,h)); [sh.paste(f,(w*i,0)) for i,f in enumerate(L)]; k=.84; save(sh.resize((round(w*k)*12,round(h*k)),Image.LANCZOS),'lever',84)
def gem(i):   # colour grade: brighter stones, matched to the rarity colours on the page
    a=np.asarray(Image.open(f'{o}gem{i}.png').convert('RGBA').resize((192,192),Image.LANCZOS)).astype(float)/255; c=a[...,:3]**[.95,.72,.7,.68,.72,.6,.78][i]; r,g,b=c[...,0],c[...,1],c[...,2]
    if i==2: g=np.maximum(g,b*.45)
    if i==3: r=np.maximum(r,b*.68); g=np.maximum(g,b*.26)
    if i==4: g=np.maximum(g,r*.54); b=b*.75
    if i==6: g=g*.8; b=b*.85
    return Image.fromarray((np.clip(np.dstack([r,g,b,a[...,3]]),0,1)*255).round().astype('uint8'),'RGBA')
s=Image.new('RGBA',(192*9,384)); [s.paste(Image.open(f'{o}icon{i}.png').convert('RGBA').resize((192,192),Image.LANCZOS),(192*i,0)) for i in range(9)]; [s.paste(gem(i),(192*i,192)) for i in range(7)]; save(s,'symbols',88)
print('\n'.join(f'.sl.{n}{{left:{a}%;top:{b}%;width:{c}%;height:{e}%;background-image:url(shop/{n}.webp)}}' for n,(a,b,c,e) in css.items()))

K=['common','uncommon','rare','epic','legendary','radiant','mystique']
if os.path.exists(o+'chest_mystique_11.png'):
    for k in K:
        sh=Image.new('RGBA',(480*12,480)); [sh.paste(Image.open(f'{o}chest_{k}_{i}.png').convert('RGBA').resize((480,480),Image.LANCZOS),(480*i,0)) for i in range(12)]; save(sh,'chest_'+k,80)
    t=Image.new('RGBA',(264*7,240)); [t.paste(Image.open(f'{o}chest_{k}_0.png').convert('RGBA').resize((312,312),Image.LANCZOS).crop((14,66,278,306)),(264*i,0)) for i,k in enumerate(K)]; save(t,'chests',84)

if os.path.exists(o+'hammer9.png'):
    sz=640; L=lambda n: Image.open(o+n+'.png').convert('RGBA').resize((sz,sz),Image.LANCZOS)
    save(L('anvil'),'anvil',84); save(L('ingot'),'ingot',88)
    sh=Image.new('RGBA',(sz*10,sz)); [sh.paste(L(f'hammer{i}'),(sz*i,0)) for i in range(10)]; save(sh,'hammer',84)
    a=np.asarray(L('ingot'))[...,3]; ys,xs=np.where(a>20); print('ingot box %',[round(v/sz*100,2) for v in (xs.min(),ys.min(),xs.max(),ys.max())])
