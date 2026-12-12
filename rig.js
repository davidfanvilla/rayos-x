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
  brain:[0,1555,200], organs:[0,1190,525],
  pelvis:[0,773,536], feet:[0,233,535], hand:[-272,744,206]
};
export function modelPose(width,height,view){
  const top=view.top||0,bottom=view.margin||0;
  const s=Math.min((height-top-bottom)/view.range,width/(view.range*(view.focus==='brain'?1.03:view.range>1200?.45:.81)));
  const m=new M().makeRotationX(view.pitch).multiply(new M().makeRotationY(view.yaw)).scale(v(s,s,s));
  return {base:at(m,v(view.cx,view.cy,view.cz||0),v(width*.5,(height+bottom-top)*.5,0))};
}
// Centros de las uniones de la malla, desde T1 hasta la base del cráneo.
const cervical=[
  v(-2,1382,-34),v(-1.5,1397,-27),v(-1.5,1411,-22),v(-1,1426,-20),
  v(-1,1442,-21),v(-.5,1457,-21),v(-.5,1475,-25),v(0,1489,-28)
];
const root=cervical[0],socket=cervical[7],eye=v(0,1527,49);
function headPose(points,face,w,h,scale) {
  const l=face?.faceLandmarks?.[0], data=face?.facialTransformationMatrixes?.[0]?.data;
  if(l?.length>454&&data?.length===16){
    const q=new Q().setFromRotationMatrix(new M().fromArray(data)).normalize();
    const rot=new M().makeRotationFromQuaternion(q);
    // El ajuste se calcula con las esquinas exteriores y los pómulos, sin usar la boca.
    const xy=i=>v(l[i].x*w,(1-l[i].y)*h,0);
    const px=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    const horizontal=Math.hypot(rot.elements[0],rot.elements[1]);
    const measured=(px(xy(33),xy(263))/87*.65+px(xy(234),xy(454))/149*.35)/Math.max(.5,horizontal);
    // Al girar de perfil, las distancias proyectadas ya no indican bien el tamaño.
    const size=scale?scale+(measured-scale)*clamp((horizontal-.22)/.35,0,1):measured;
    const target=mid(mid(xy(33),xy(133)),mid(xy(362),xy(263)));
    const gap=px(xy(13),xy(14))/Math.max(1,px(xy(33),xy(263)));
    // Si hay varias personas, no conectar al torso una cara lejana.
    const eyes=points[2]&&points[5]?mid(points[2],points[5]):null;
    if(size>0&&Number.isFinite(size+target.x+target.y+q.w+gap)&&
       (!eyes||px(eyes,target)<Math.max(size,scale)*106)){
      return {target,size,q,detailed:true,jaw:clamp((gap-.01)*1.16,0,.44)};
    }
  }
  const [a,b,c,d,n]=[2,5,7,8,0].map(i=>points[i]);
  if(!a||!b||a.distanceTo(b)<1)return null;
  const center=mid(a,b), ears=c&&d?mid(c,d):null;
  const width=Math.max(a.distanceTo(b)/62,ears?c.distanceTo(d)/140:0);
  const s=scale?clamp(width,scale*.69,scale*1.32):width;
  const yaw=ears&&n?clamp((n.x-ears.x)/(s*94),-1,1):0;
  // De perfil, la línea entre los ojos casi desaparece. Evita un vuelco de 180°.
  const roll=Math.atan2(a.y-b.y,Math.max(s*12,a.x-b.x));
  const q=new Q().setFromAxisAngle(FRONT,roll).multiply(new Q().setFromAxisAngle(UP,yaw));
  return {target:center,size:s,q,jaw:0};
}
// Cada par de vértebras comparte el mismo punto de unión. La base sigue al
// tórax y el giro se transfiere progresivamente a las cervicales superiores.
function bendNeck(m,scale,front){
  const {chest,head}=m;
  m.neck=chest||head;
  if(!chest||!head)return;
  const headFront=v().setFromMatrixColumn(head,2).normalize();
  const base=place(chest,root),tip=place(head,socket);
  m.neck=span(root,socket,base,tip,scale,front)||chest;
  const headSize=head.getMaxScaleOnAxis();
  let last=base;
  for(let i=1;i<cervical.length;i++){
    const a=cervical[i-1],b=cervical[i];
    const t=(b.y-root.y)/(socket.y-root.y);
    const u=t*t*(3-2*t);
    // Partir del arco ya ajustado conserva la separación de los discos
    // incluso al flexionar la cabeza y girar el tronco en sentido opuesto.
    const bend=place(chest,b).lerp(place(head,b),u);
    const next=place(m.neck,b).lerp(bend,.32);
    const forward=front.clone().lerp(headFront,u);
    const width=scale+(headSize-scale)*u;
    m['C'+(8-i)]=span(a,b,last,next,width,forward)||m.neck;
    last=next;
  }
}
function attachHead(m,observation,s,front,state,now){
  const prev=state.head,dt=prev?now-prev.time:Infinity;
  const recent=dt>=0&&dt<220&&!!m.chest;
  let head,jaw=0;
  if(observation){
    const {target,q}=observation;
    let size=observation.size;
    jaw=observation.jaw;
    if(m.chest){
      const base=place(m.chest,root),up=v().setFromMatrixColumn(m.chest,1).normalize();
      // Suavizado en coordenadas del cuerpo para que la cabeza acompañe al
      // torso sin retardo al desplazarse. El giro rápido recibe menos filtro.
      let ratio=clamp(size/s,.72,1.38);
      if(recent){
        // Al perder el rostro, pasar gradualmente a los puntos corporales.
        const fallback=!observation.detailed&&now-prev.faceTime<240;
        ratio+=(prev.ratio-ratio)*Math.exp(-dt/(fallback?150:70));
        const tau=fallback?100:q.angleTo(prev.q)>.22?20:46;
        q.slerp(prev.q,Math.exp(-dt/tau));
      }
      size=s*ratio;
      // El detector facial toma los ojos como origen de profundidad y el
      // corporal usa la cadera. Solo se combinan sus proyecciones en pantalla.
      const center=diff(socket,eye).applyQuaternion(q).multiplyScalar(size).add(target);
      const delta=diff(center,base).divideScalar(s);
      delta.z=diff(place(m.chest,socket),base).z/s;
      const along=delta.dot(up);
      delta.addScaledVector(up,-along).clampLength(0,100);
      delta.addScaledVector(up,clamp(along,44,143)).clampLength(67,143);
      if(recent){
        const speed=delta.distanceTo(prev.delta);
        delta.lerp(prev.delta,Math.exp(-dt/(speed>26?17:45)));
      }
      const faceTime=observation.detailed?now:prev?.faceTime??-Infinity;
      state.head={q,ratio,delta,jaw,time:now,faceTime};
    }
    head=new M().makeRotationFromQuaternion(q).scale(v(size,size,size));
    if(!m.chest)at(head,eye,target);
  }else if(recent){
    const size=s*prev.ratio;
    head=new M().makeRotationFromQuaternion(prev.q).scale(v(size,size,size));
    jaw=prev.jaw;
  }
  if(head){
    if(m.chest)at(head,socket,place(m.chest,root).addScaledVector(state.head.delta,s));
    m.head=head;
    const hinge=v(0,1509,-6);
    m.jaw=head.clone().multiply(tx(hinge)).multiply(new M().makeRotationX(jaw)).multiply(tx(hinge.negate()));
  }
  bendNeck(m,s,front);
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
export function trackPose(w,h,landmarks,face,hands,atlas,state={},now=performance.now()){
  const m={},p=landmarks.map(l=>l.v>.29&&Number.isFinite(l.x+l.y+(l.z??0))?v(l.x*w,(1-l.y)*h,-(l.z||0)*w):null);
  if(!landmarks.length){state.head=state.shoulders=null;return m}
  // Cubre oclusiones breves sin congelar la unión sobre la pantalla.
  const saved=state.shoulders;
  if(p[11]&&p[12])state.shoulders={left:p[11],right:p[12],time:now};
  else if(saved&&now>=saved.time&&now-saved.time<200){
    const shift=p[11]?diff(p[11],saved.left):p[12]?diff(p[12],saved.right):v();
    p[11]??=saved.left.clone().add(shift);
    p[12]??=saved.right.clone().add(shift);
  }
  const left=p[11],right=p[12],hl=p[23],hr=p[24];
  let s=left&&right?left.distanceTo(right)/328:0;
  const S=s?mid(left,right):null,H=hl&&hr?mid(hl,hr):null;
  if(s&&H)s=clamp(s,.68*S.distanceTo(H)/503,1.35*S.distanceTo(H)/503);
  let chest,hip,front=FRONT;
  if(S&&s>.01){
    const est=H||S.clone().add(v(left.y-right.y,right.x-left.x,0).normalize().multiplyScalar(s*503));
    const height=clamp(est.distanceTo(S)/503,s*.76,s*1.3);
    chest=torsoMatrix(left,right,est,y0,s,height);
    if(chest){
      m.chest=chest;front=v().setFromMatrixColumn(chest,2).normalize();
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
  attachHead(m,headPose(p,face,w,h,s),s,front,state,now);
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
