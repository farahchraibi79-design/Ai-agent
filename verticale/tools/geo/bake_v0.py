"""Bootstrap map (Chamonix only, elevation only). Superseded by bake.py."""
import sys, os, numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from PIL import Image
from common import *
E0,N0=transform('EPSG:4326','EPSG:32632',[6.8530],[45.9300]); E0,N0=round(E0[0]),round(N0[0])
out=os.path.join(WWW,'assets/maps/chamonix'); os.makedirs(out,exist_ok=True)
res=2; w,h=1536,1536; x0,z0=-1536,-1536
c=copernicus_dem(32632,E0,N0,x0-64,z0-64,16,w//8+9,h//8+9); 
jj,ii=np.mgrid[0:h,0:w]; H=map_coordinates(gaussian_filter(c,.8),[(jj*res+64)/16,(ii*res+64)/16],order=3).astype(np.float64)
S=gaussian_filter(H,40); gz,gx=np.gradient(S,res)
def at(A,x,z): return map_coordinates(A,[[(z-z0)/res],[(x-x0)/res]],order=1)[0]
j,i=np.unravel_index(np.argmax(np.where((jj<h//2)&(ii<w//2),H,0)),H.shape); x,z=x0+i*res+40,z0+j*res+40; d=np.array([.7,.7]); P=[]
while x0+60<x<-x0-60 and z0+60<z<-z0-60 and len(P)<450 and at(H,x,z)>1075:
    g=-np.array([at(gx,x,z),at(gz,x,z)]); g/=np.linalg.norm(g)+1e-6; d=.93*d+.07*(g+.5*np.array([np.cos(len(P)/14),-np.sin(len(P)/14)])); d/=np.linalg.norm(d); x+=d[0]*10; z+=d[1]*10; P.append((x,z))
P=np.array(P); prof=gaussian_filter(np.array([at(H,*p) for p in P]),[6]); prof=np.minimum.accumulate(prof)
best=np.full(H.shape,1e9); y=np.zeros_like(H); dirx=np.zeros_like(H); dirz=np.zeros_like(H)
T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1)[:,None]
for k,(a,b) in enumerate(P):
    i0,j0=int((a-x0)/res),int((b-z0)/res); s=np.s_[max(0,j0-45):j0+45,max(0,i0-45):i0+45]
    X=x0+ii[s]*res-a; Z=z0+jj[s]*res-b; D=np.hypot(X,Z); m=D<best[s]; best[s]=np.where(m,D,best[s]); al=X*T[k,0]+Z*T[k,1]; sl=(prof[min(k+1,len(P)-1)]-prof[max(k-1,0)])/20
    y[s]=np.where(m,prof[k]+al*sl,y[s]); dirx[s]=np.where(m,T[k,0],dirx[s]); dirz[s]=np.where(m,T[k,1],dirz[s])
t=np.clip((best-18)/45,0,1); t=t*t*(3-2*t); H=np.where(best<1e8,gaussian_filter(np.where(best<1e8,y*(1-t)+H*t,H),3),H)
hh=write_heights(out+'/near_h.bin',H); piste=np.clip((22-best)/4+.5,0,1); sl=np.hypot(*np.gradient(H,res)); rock=np.clip((sl-1.0)/.4,0,1)
Image.fromarray((np.stack([piste,0*piste,rock],-1)*255).astype(np.uint8)).save(out+'/near_masks.png')
Image.fromarray((np.stack([dirx*.5+.5,dirz*.5+.5,1+0*piste],-1)*255).astype(np.uint8)).save(out+'/near_aux.png')
near=dict(x0=x0,z0=z0,res=res,**hh)
fr=32; F=copernicus_dem(32632,E0,N0,-16384,-16384,fr,1024,1024); far=dict(x0=-16384,z0=-16384,res=fr,**write_heights(out+'/far_h.bin',F,.05))
fs=np.hypot(*np.gradient(F,fr)); snow=np.clip((F-1300)/500,0,1)*np.clip((1.3-fs)/.5,0,1); forest=np.clip((1900-F)/200,0,1)*np.clip(fs/.25,0,1)
col=np.stack([.80*snow+(1-snow)*(.10*forest+.33*(1-forest)),.84*snow+(1-snow)*(.12*forest+.31*(1-forest)),.90*snow+(1-snow)*(.09*forest+.30*(1-forest))],-1)
Image.fromarray((np.clip(col,0,1)**(1/2.2)*255).astype(np.uint8)).save(out+'/far_color.jpg',quality=88)
Image.fromarray((np.stack([snow,1-np.maximum(snow,forest),forest*(1-snow)],-1)*255).astype(np.uint8)).save(out+'/far_masks.png')
O=copernicus_dem(32632,E0,N0,-61440,-61440,240,512,512); outer=dict(x0=-61440,z0=-61440,res=240,**write_heights(out+'/outer_h.bin',O,.5))
rng=np.random.default_rng(1); T_=[]
for _ in range(60000):
    i,j=rng.integers(4,w-4),rng.integers(4,h-4)
    if best[j,i]>32 and H[j,i]<1950+rng.normal()*60 and sl[j,i]<1.1 and rng.random()<.35: T_+=[int((x0+i*res)*10),int((z0+j*res)*10),int(rng.uniform(90,255)),int(rng.integers(0,256))]
T_=np.array(T_,np.int32).reshape(-1,4); np.concatenate([T_[:,:2].astype('<i2').view(np.uint8).reshape(-1,4),T_[:,2:].astype(np.uint8)],1).tofile(out+'/trees.bin')
dist=np.concatenate([[0],np.cumsum(np.hypot(*np.diff(P,axis=0).T))])
gates=[]; s=60;side=1
while s<dist[-1]-80:
    k=int(np.searchsorted(dist,s)); n=np.array([-T[k,1],T[k,0]]); q=P[k]+n*side*6; gates.append(dict(x=round(q[0],1),z=round(q[1],1),heading=round(float(np.degrees(np.arctan2(T[k,0],-T[k,1]))),1),width=6,color='rouge' if side>0 else 'bleu')); side=-side; s+=27
hd=lambda k:round(float(np.degrees(np.arctan2(T[k,0],-T[k,1]))),1)
write_json(out+'/map.json',dict(id='chamonix',name='Chamonix',peak='Mont Blanc',region='Haute-Savoie',country='France',lat=45.93,lon=6.853,near={**near,'masks':'near_masks.png','aux':'near_aux.png'},far={**far,'color':'far_color.jpg','masks':'far_masks.png'},outer=outer,trees=dict(file='trees.bin',count=len(T_)),
 pistes=[dict(id='p1',name='Brévent',level='noire',points=[[round(a,1),round(b,1),44] for a,b in P[::3]])],lifts=[],features=[],buildings=[],pois=[dict(name='Mont Blanc',elev=4806,x=950,z=10820)],
 courses=[dict(id='gs1',name='Géant du Brévent',discipline='gs',piste='p1',start=[round(P[1,0],1),round(P[1,1],1),hd(1)],finish=[round(P[-4,0],1),round(P[-4,1],1),hd(-4)],gates=gates,medals=dict(gold=110,silver=125,bronze=145))],
 attribution=['Relief : © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l’Union européenne et l’ESA (Copernicus WorldDEM-30)']))
print(E0,N0,'start',P[0],prof[0],'end',P[-1],prof[-1],'len',dist[-1],'trees',len(T_)); os.system('ls -la '+out)
