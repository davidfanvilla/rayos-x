// Articulación de las mallas de BodyParts3D. Unidades de origen en mm, Y hacia arriba.
import {Vector3 as V, Matrix4 as M, Quaternion as Q} from './lib/three.module.min.js';
const v=(...a)=>new V(...a), diff=(a,b)=>a.clone().sub(b), mid=(a,b)=>a.clone().lerp(b,.5);
const clamp=(n,l,h)=>Math.max(l,Math.min(n,h));
const UP=v(0,1,0), FRONT=v(0,0,1), y0=v(0,1325,-36), h0=v(0,822,-37);
const tx=p=>new M().makeTranslation(p.x,p.y,p.z);
const at=(m,src,dest)=>m.setPosition(diff(dest,src.clone().applyMatrix4(m)));
const basis=(x,y,z,s=1)=>new M().makeBasis(x,y,z).scale(v(s,s,s));
const place=(m,p)=>p.clone().applyMatrix4(m);
function frame(a,b,front) {
  const y=diff(b,a).normalize(), x=v().crossVectors(y,front);
  if(x.lengthSq()<.0001) x.crossVectors(y,Math.abs(y.y)<.85?UP:v(1,0,0));
  x.normalize();
  return basis(x,y,v().crossVectors(x,y).normalize());
}
// Para un hueso largo se ajusta su longitud sin comprimir el diámetro al flexionarlo.
function span(a,b,c,d,s,front=FRONT,ref=FRONT){
  const len=c.distanceTo(d), orig=a.distanceTo(b);
  if(len<.01||orig<.01) return null;
  const m=frame(c,d,front).scale(v(s,len/orig,s)).multiply(frame(a,b,ref).transpose());
  return at(m,a,c);
}
function torsoMatrix(a,b,hip,src,scale,height){
  const x=diff(a,b).normalize(), up=diff(mid(a,b),hip).normalize();
  const z=v().crossVectors(x,up).normalize();
  if(z.lengthSq()<.01)return null;
  const y=v().crossVectors(z,x).normalize().lerp(up,.35).normalize();
  return at(basis(x,y,z).scale(v(scale,height,scale)),src,mid(a,b));
}
export const HOME={cx:0,cy:1360,range:658,yaw:-.24,pitch:0};
export const views={
  full:[0,817,1780], chest:[0,1242,560], head:[0,1524,272],
  pelvis:[0,773,536], feet:[0,233,535], hand:[-272,744,206]
};
export function modelPose(width,height,view){
  const top=view.top||0,bottom=view.margin||0;
  const s=Math.min((height-top-bottom)/view.range,width/(view.range*(view.range>1200?.45:.81)));
  const m=new M().makeRotationX(view.pitch).multiply(new M().makeRotationY(view.yaw)).scale(v(s,s,s));
  return {base:at(m,v(view.cx,view.cy,view.cz||0),v(width*.5,(height+bottom-top)*.5,0))};
}
function headPose(points,face,w,h,scale) {
  const eye=v(0,1527,49), l=face?.faceLandmarks?.[0], data=face?.facialTransformationMatrixes?.[0]?.data;
  if(l&&data){
    const q=new Q().setFromRotationMatrix(new M().fromArray(data)).normalize();
    const rot=new M().makeRotationFromQuaternion(q);
    // El ajuste se calcula con las esquinas exteriores y los pómulos, sin usar la boca.
    const xy=i=>v(l[i].x*w,(1-l[i].y)*h,0);
    const px=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    const foreshorten=Math.max(.52,Math.hypot(rot.elements[0],rot.elements[1]));
    const size=(px(xy(33),xy(263))/87*.65+px(xy(234),xy(454))/149*.35)/foreshorten;
    const target=mid(mid(xy(33),xy(133)),mid(xy(362),xy(263)));
    const gap=px(xy(13),xy(14))/Math.max(1,px(xy(33),xy(263)));
    return {head:at(rot.scale(v(size,size,size)),eye,target),jaw:clamp((gap-.01)*1.16,0,.44)};
  }
  const [a,b,c,d,n]=[2,5,7,8,0].map(i=>points[i]);
  if(!a||!b||a.distanceTo(b)<1)return {};
  const center=mid(a,b), ears=c&&d?mid(c,d):null;
  const width=Math.max(a.distanceTo(b)/62,ears?c.distanceTo(d)/140:0);
  const s=scale?clamp(width,scale*.69,scale*1.32):width;
  let yaw=ears&&n?clamp((n.x-ears.x)/(s*94),-1,1):0;
  const m=new M().makeRotationZ(Math.atan2(a.y-b.y,a.x-b.x)).multiply(new M().makeRotationY(yaw)).scale(v(s,s,s));
  return {head:at(m,eye,center),jaw:0};
}
const fingers=[[1,2],[2,3],[3,4]];
for(const j of [5,9,13,17]) fingers.push([0,j],[j,j+1],[j+1,j+2],[j+2,j+3]);
function detailHand(mats,atlas,side,p,label){
  const long=diff(p[9],p[0]),size=long.length(),y=long.normalize();
  const x=diff(p[5],p[17]);x.addScaledVector(y,-x.dot(y)).normalize();
  const z=v().crossVectors(x,y).normalize(),sign=label==='Left'?1:-1;
  if(size<2||z.lengthSq()<.1)return false;
  const root=basis(x,y,z,size).scale(v(1,1,sign)).setPosition(p[0]);
  for(let i=0;i<atlas.carpals.length;i++) mats[side+'c'+i]=root;
  fingers.forEach(([a,b],i)=>{
    const A=a?p[a]:place(root,v(...atlas.bones[i].base)),B=p[b].clone();
    if(b%4===0)B.lerp(A,.12);
    const len=A.distanceTo(B);
    if(len<.2)return;
    mats[side+'b'+i]=frame(A,B,z).scale(v(size*.88,len*.97,size*.88*sign)).setPosition(A.clone().lerp(B,.015));
  });
  return true;
}
export function trackPose(w,h,landmarks,face,hands,atlas){
  const m={},p=landmarks.map(l=>l.v>.29&&Number.isFinite(l.x+l.y)?v(l.x*w,(1-l.y)*h,-(l.z||0)*w):null);
  const left=p[11],right=p[12],hl=p[23],hr=p[24];
  let s=left&&right?left.distanceTo(right)/328:0;
  const S=s?mid(left,right):null,H=hl&&hr?mid(hl,hr):null;
  if(s&&H)s=clamp(s,.68*S.distanceTo(H)/503,1.35*S.distanceTo(H)/503);
  const {head,jaw}=headPose(p,face,w,h,s);
  if(head){
    m.head=head;
    const hinge=v(0,1509,-6);
    m.jaw=head.clone().multiply(tx(hinge)).multiply(new M().makeRotationX(jaw)).multiply(tx(hinge.negate()));
  }
  let chest,hip,front=FRONT;
  if(S&&s>.01){
    const est=H||S.clone().add(v(left.y-right.y,right.x-left.x,0).normalize().multiplyScalar(s*503));
    const height=clamp(est.distanceTo(S)/503,s*.76,s*1.3);
    chest=torsoMatrix(left,right,est,y0,s,height);
    if(chest){
      m.chest=chest;front=v().setFromMatrixColumn(chest,2).normalize();
      const base=place(chest,v(0,1384,-44)),tip=head?place(head,v(0,1484,-32)):place(chest,v(0,1484,-32));
      if(base.distanceTo(tip)<s*260)m.neck=span(v(0,1384,-44),v(0,1484,-32),base,tip,s,front);
      if(H){
        const hs=clamp(hl.distanceTo(hr)/202,s*.84,s*1.16);
        hip=torsoMatrix(hl,hr,H.clone().add(diff(H,S)),h0,hs,height);
        if(hip){
          m.hips=hip;
          const a=v(0,923,-36),b=v(0,1076,-44);
          m.lumbar=span(a,b,place(hip,a),place(chest,b),s,front);
        }
      }else{m.lumbar=chest;m.hips=chest}
    }
  }
  const matched={};
  if(atlas)for(const [j,hand] of (hands?.landmarks||[]).entries()){
    const q=hand.map(a=>v(a.x*w,(1-a.y)*h,-a.z*w));
    const label=hands.handedness?.[j]?.[0]?.categoryName;
    const candidates=[0,1].filter(i=>!matched[i]).map(i=>({i,d:p[15+i]?p[15+i].clone().setZ(0).distanceTo(q[0]):Infinity})).sort((a,b)=>a.d-b.d);
    if(!candidates.length)break;
    const guess=label==='Left'?1:0;
    const i=Number.isFinite(candidates[0].d)?candidates[0].i:matched[guess]?1-guess:guess;
    if(p[15+i]&&candidates[0].d>Math.max(w*.18,q[0].distanceTo(q[9])*2.2))continue;
    if(detailHand(m,atlas,i?'R':'L',q,label)){
      matched[i]=true;q[0].z=p[15+i]?.z||0;p[15+i]=q[0];
    }
  }
  for(let i=0;i<2;i++){
    const t=i?-1:1,key=i?'R':'L',r=(x,y,z)=>v(t*x,y,z);
    const shoulder=p[11+i],elbow=p[13+i],wrist=p[15+i],knee=p[25+i],ankle=p[27+i];
    const upper=r(163,1325,-36),middle=r(218,1051,-43),lower=r(253,818,0);
    const joint=r(83,822,-37),patella=r(83,405,-38),end=r(78,58,-47);
    if(chest){
      const a=r(14,1330,30),b=r(148,1352,-44);
      const rest=place(chest,upper),delta=diff(shoulder,rest);
      m['clavicle'+key]=span(a,b,place(chest,a),place(chest,b).add(delta),s,front);
      m['scapula'+key]=chest.clone().setPosition(v().setFromMatrixPosition(chest).add(delta));
    }
    if(shoulder&&elbow)m['arm'+key]=span(upper,middle,shoulder,elbow,s||shoulder.distanceTo(elbow)/280,front);
    if(wrist&&elbow)m['forearm'+key]=span(middle,lower,elbow,wrist,s||elbow.distanceTo(wrist)/245,front);
    if(wrist&&!matched[i]){
      const a=p[17+i],b=p[19+i],tip=a&&b?mid(a,b):a||b;
      const scale=s||(elbow?elbow.distanceTo(wrist)/245:0);
      if(tip&&scale&&wrist.distanceTo(tip)>scale*16){
        const dir=diff(tip,wrist).normalize();
        m['hand'+key]=span(lower,r(268,679,64),wrist,wrist.clone().addScaledVector(dir,151*scale),scale,front);
      }else if(m['forearm'+key])m['hand'+key]=m['forearm'+key];
    }
    const root=hip?place(hip,joint):p[23+i];
    if(root&&knee){
      const a=m['thigh'+key]=span(joint,patella,root,knee,s||root.distanceTo(knee)/418,front);
      if(a)m['patella'+key]=a;
    }
    if(knee&&ankle)m['shin'+key]=span(patella,end,knee,ankle,s||knee.distanceTo(ankle)/347,front);
    if(ankle){
      const heel=p[29+i],toe=p[31+i];
      if(heel&&toe&&toe.distanceTo(heel)>2){
        const fs=s||toe.distanceTo(heel)/208;
        const z=diff(toe,heel).normalize(),x=v().crossVectors(UP,z);
        if(x.lengthSq()<.01)x.set(1,0,0);
        x.normalize();
        m['foot'+key]=at(basis(x,v().crossVectors(z,x),z,fs),end,ankle);
      }else if(m['shin'+key])m['foot'+key]=m['shin'+key];
    }
  }
  return m;
}
