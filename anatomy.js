// Volúmenes de referencia, no datos radiológicos. Créditos y licencias en CREDITOS.md.
import * as T from './lib/three.module.min.js';
import {modelPose,trackPose} from './rig.js?v=neck1';
const assets=new URL('./assets/',import.meta.url);
async function get(name,json=false) {
  const response=await fetch(new URL(name,assets));
  if(!response.ok)throw Error('No se pudo cargar '+name);
  return json?response.json():response.arrayBuffer();
}
export function decode(buffer) {
  const len=new DataView(buffer).getUint32(0,true);
  const header=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,len)));
  let offset=4+len;
  const parts=header.map(([name,n,count])=>{
    const q=new Int16Array(buffer,offset,n*3);offset+=6*n;
    const p=Float32Array.from(q,(x,i)=>x/36+(i%3===1?820:0));
    const f=new Uint16Array(buffer,offset,count);offset+=count*2;
    return {name,p,f};
  });
  if(offset!==buffer.byteLength)throw Error('Descarga incompleta');
  return parts;
}
// R = absorción ósea, G = tejido blando, B = pulmón. Las dos caras contribuyen.
const tissue={
  skin:[0,.09,0],brain:[0,.067,0],eyes:[0,.094,0],heart:[0,.43,0],
  vessels:[0,.31,0],airway:[0,.32,0],aorta:[0,.30,0],
  lungL:[0,.115,.40],lungR:[0,.115,.40],liver:[0,.14,0],
  kidneys:[0,.19,0],spleen:[0,.14,0],stomach:[0,.125,0]
};
const gain={skull:.205,jaw:.34,neck:.39,ribs:.54,sternum:.39,spine:.35,hips:.44,
  lumbar:.41,cartilage:.13,scapulaL:.43,scapulaR:.43,footL:.69,footR:.69};
function joint(n){
  if(['skull','skin','eyes','brain'].includes(n))return 'head';
  if(['spine','ribs','cartilage','sternum'].includes(n)||tissue[n])return 'chest';
  return n;
}
export function part(name,p,f,detail=false){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(p,3));
  g.setIndex(new T.BufferAttribute(f,1));g.computeVertexNormals();g.computeBoundingSphere();
  const weights=tissue[name]||[gain[name]??.79,0,0];
  return {g,name,joint:joint(name),weights,detail,organ:!!tissue[name]&&name!=='skin'};
}
// Los archivos BodyParts3D agrupan mallas independientes en un único índice.
// En head.bin, los primeros siete grupos repiten C1–C4 y tres discos. Se
// conservan solo los de skeleton.bin para que no giren dos veces con la cabeza.
export function articulatedParts({name,p,f}){
  if(name==='skull'&&p.length===31226*3&&f.length===62416*3){
    const start=3509;
    return [part(name,p.subarray(start*3),f.subarray(7054*3).map(i=>i-start))];
  }
  if(name!=='neck'||p.length!==5228*3||f.length!==10500*3)return [part(name,p,f)];
  // Orden de skeleton.bin: hioides, C1…C7 y seis discos, de arriba abajo.
  const offsets=[0,348,937,1437,1914,2386,2881,3409,3999,4201,4397,4599,4801,5006,5228];
  const joints=[4,1,2,3,4,5,6,7,2,3,4,5,6,7];
  const groups=Array.from({length:7},()=>({xyz:[],indices:[]}));
  let k=0;
  for(let i=0;i<joints.length;i++){
    const start=offsets[i],end=offsets[i+1];
    const {xyz,indices}=groups[joints[i]-1],shift=xyz.length/3-start;
    xyz.push(...p.subarray(3*start,3*end));
    while(k<f.length&&f[k]<end)indices.push(f[k++]+shift);
  }
  return groups.map(({xyz,indices},i)=>{
    const bone=part(name,new Float32Array(xyz),new Uint16Array(indices));
    bone.joint='C'+(i+1);
    return bone;
  });
}
function addHands(list,atlas){
  for(const side of ['L','R'])for(const group of ['bones','carpals']){
    atlas[group].forEach(({p,f},i)=>list.push(part(side+group[0]+i,new Float32Array(p),new Uint16Array(f),true)));
  }
}
const densityVertex=`
varying vec3 vN;
varying vec3 local;
void main(){
  vN=normalMatrix*normal;
  local=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const densityFragment=`
varying vec3 vN;
varying vec3 local;
uniform vec3 density;
void main(){
  vec3 n=normalize(vN);
  float incidence=abs(n.z);
  float edge=1.-incidence;
  // La corteza vista de perfil acumula más luz que el centro de la diáfisis.
  float cortical=.114+.19*edge+.50*edge*edge+.26*pow(edge,5.);
  float shade=.88+.22*abs(dot(n,normalize(vec3(-.36,.67,.85))));
  float grain=sin(local.x*1.8+local.y*.43)*sin(local.z*1.72+local.y*.87);
  float d=cortical*shade*(1.+.045*grain);
  gl_FragColor=vec4(density*vec3(d,.14+.49*edge*edge,.56+.22*incidence),0.);
}`;
const compose=`
varying vec2 q;
uniform sampler2D film,sceneMap,lut,mask;
uniform vec2 pixel;
uniform float bone,tissue,organGain,live,overlay,time,light;
float grain(vec2 p){
  vec3 a=fract(vec3(p.xyx)*.1031);
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
vec3 blur4(vec2 r){
  vec2 s=r*vec2(1.,-1.);
  return .25*(texture2D(film,q+r).rgb+texture2D(film,q-r).rgb+
              texture2D(film,q+s).rgb+texture2D(film,q-s).rgb);
}
float maskAt(vec2 p){return texture2D(mask,p).r;}
void main(){
  vec3 raw=texture2D(film,q).rgb;
  vec3 fine=blur4(pixel*.78);
  vec3 glow=blur4(pixel*2.1)*.62+blur4(pixel*4.6)*.26+blur4(pixel*8.)*.12;
  vec3 d=raw*.84+fine*.16;
  vec3 video=texture2D(sceneMap,q).rgb;
  float Y=dot(video,vec3(.26,.61,.13));
  vec2 e=pixel*4.;
  float M=maskAt(q);
  float inside=(maskAt(q+e)+maskAt(q-e)+maskAt(q+vec2(e.x,-e.y))+maskAt(q+vec2(-e.x,e.y)))*.25;
  float silhouette=smoothstep(.06,.87,M*.84+inside*.16)*live;
  float rim=abs(M-inside)*live;
  // Solo la silueta depende por completo de la segmentación. Una muñeca
  // con buena postura sigue visible aunque se pierda el borde de la mano.
  float confidence=smoothstep(.02,.54,M+.25*inside);
  float reveal=mix(1.,.62+.38*confidence,live);
  float skin=silhouette*(.135+.16*inside+.095*(1.-Y))+.24*rim;
  float cortical=max(0.,d.r+.23*(d.r-glow.r));
  float mineral=(cortical*2.80+glow.r*.34)*bone;
  float anatomy=(d.g*1.53+glow.g*.13+.095*d.b)*organGain;
  // Compresión de altas luces para conservar detalle en cráneo y columna.
  float mass=(mineral+anatomy)*reveal;
  float exposure=mass*(1.+.13/(1.+mass))/(1.+.24*mass);
  float body=skin*tissue*(1.-.84*d.b);
  float lum=1.-exp(-exposure-body);
  // Recupera las líneas finas de los huesos cuando aumenta la exposición.
  lum+=clamp((d.r-glow.r)*.19,-.085,.06)*min(1.,bone)*smoothstep(.32,.78,lum);
  float noise=(grain(gl_FragCoord.xy+time)-.5)*.024;
  lum=clamp(lum+noise*smoothstep(.0,.18,lum),0.,1.);
  vec3 xray=texture2D(lut,vec2((lum*255.+.5)/256.,.5)).rgb;
  float ambient=(1.-smoothstep(.06,.76,distance(q,vec2(.5))))*(1.-light);
  xray+=ambient*vec3(.009,.024,.043);
  if(overlay>.5&&live>.5){
    float ink=max(silhouette,smoothstep(.0,.25,lum));
    vec3 backdrop=mix(video*.43,vec3(.86)+video*.13,light);
    xray=mix(backdrop,xray,ink);
  }
  gl_FragColor=vec4(xray,1.);
}`;
function texture(bytes,w,h,format=T.RedFormat){
  const t=new T.DataTexture(bytes,w,h,format);
  t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  return t;
}
class WebGLFilm {
  constructor(canvas,gl,parts){
    const r=this.renderer=new T.WebGLRenderer({canvas,context:gl,alpha:false,powerPreference:'high-performance'});
    const scene=this.scene=new T.Scene();
    this.camera=new T.OrthographicCamera(0,1,1,0,.1,40000);
    this.camera.position.z=20000;
    this.target=new T.WebGLRenderTarget(2,2,{depthBuffer:false,stencilBuffer:false,samples:Math.min(4,gl.getParameter(gl.MAX_SAMPLES))});
    r.setClearColor(0x000000,0);
    const materials=new Map();
    for(const p of parts){
      const key=p.weights.join(',');
      if(!materials.has(key)){
        const mat=new T.ShaderMaterial({uniforms:{density:{value:new T.Vector3(...p.weights)}},
          vertexShader:densityVertex,fragmentShader:densityFragment,
          side:T.DoubleSide,transparent:true,depthWrite:false,depthTest:false,
          blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation});
        mat.forceSinglePass=true;
        materials.set(key,mat);
      }
      p.mesh=new T.Mesh(p.g,materials.get(key));p.mesh.matrixAutoUpdate=false;
      scene.add(p.mesh);
    }
    const uniforms=this.u={};
    for(const k of ['film','sceneMap','lut','pixel','mask','bone','tissue','organGain','live','overlay','time','light'])uniforms[k]={value:0};
    uniforms.film.value=this.target.texture;uniforms.pixel.value=new T.Vector2();
    uniforms.mask.value=texture(new Uint8Array([0]),1,1);
    uniforms.sceneMap.value=texture(new Uint8Array(4),1,1,T.RGBAFormat);
    this.post=new T.Scene();
    this.postCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms,
      vertexShader:'varying vec2 q; void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:compose,depthTest:false,depthWrite:false}));
    quad.frustumCulled=false;this.post.add(quad);
  }
  draw(parts,w,h,opts,live){
    const u=this.u,r=this.renderer;
    if(w!==this.target.width||h!==this.target.height){
      r.setSize(w,h,false);this.target.setSize(w,h);u.pixel.value.set(1/w,1/h);
      this.camera.right=w;this.camera.top=h;this.camera.updateProjectionMatrix();
    }
    for(const p of parts){
      p.mesh.visible=!!p.matrix;
      if(p.matrix){p.mesh.matrix.copy(p.matrix);p.mesh.matrixWorldNeedsUpdate=true}
    }
    if(this.palette!==opts.lut){
      u.lut.value?.dispose?.();this.palette=opts.lut;
      const bytes=new Uint8Array(1024);
      for(let i=0;i<256;i++){bytes.set(opts.lut.subarray(3*i,3*i+3),4*i);bytes[4*i+3]=255}
      u.lut.value=texture(bytes,256,1,T.RGBAFormat);
    }
    if(live){
      const {src,mask}=live;
      if(this.source!==src){
        u.sceneMap.value.dispose();u.mask.value.dispose();this.source=src;
        const t=u.sceneMap.value=new T.CanvasTexture(src);t.generateMipmaps=false;t.minFilter=T.LinearFilter;
        u.mask.value=texture(new Uint8Array(mask.length),src.width,src.height);
        u.mask.value.flipY=true;
      }
      const a=u.mask.value.image.data;
      for(let i=0;i<a.length;i++)a[i]=mask[i]*255;
      u.mask.value.needsUpdate=true;u.sceneMap.value.needsUpdate=true;
    }
    u.tissue.value=opts.tissue;u.organGain.value=opts.organGain;u.bone.value=opts.bone;u.light.value=+!!opts.light;
    u.time.value=live?(performance.now()*.01)%1000:0;u.live.value=+!!live;u.overlay.value=+!!opts.overlay;
    r.setRenderTarget(this.target);r.render(this.scene,this.camera);
    r.setRenderTarget(null);r.render(this.post,this.postCamera);
  }
}
export async function makeFilm(){
  const [skeleton,head,organs,atlas]=await Promise.all([get('skeleton.bin'),get('head.bin'),get('organs.bin'),get('hand-atlas.json',true)]);
  const parts=[skeleton,head,organs].flatMap(decode).flatMap(articulatedParts);
  addHands(parts,atlas);
  let tracking={};
  const canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
  const renderer=gl?new WebGLFilm(canvas,gl,parts):new (await import('./software.js?v=fx2')).SoftwareFilm(canvas);
  return {
    accelerated:!!gl,
    resetTracking(){tracking={}},
    draw(dest,opts,view,live=null){
      const cap=gl?(live?1150:1700):(live?540:1024);
      const ratio=Math.min(1,cap/Math.max(dest.width,dest.height));
      const w=Math.max(2,Math.round(dest.width*ratio)),h=Math.max(2,Math.round(dest.height*ratio));
      const pose=live?trackPose(w,h,live.points,live.face,live.hands,atlas,tracking,live.time):modelPose(w,h,view);
      // La cámara frontal presenta el torso como un espejo, incluido el lado del corazón.
      const reflected=live?.mirror&&pose.chest?.clone().scale(new T.Vector3(-1,1,1));
      for(const p of parts){
        const on=view?.hand?opts.bones&&['handR','forearmR'].includes(p.name):p.organ?opts.organs:p.name==='skin'?opts.bones&&opts.organs:opts.bones;
        p.matrix=on?(p.organ&&p.joint==='chest'&&reflected?reflected:pose[p.joint]||(p.name==='neck'&&pose.neck)||(!p.detail&&pose.base)):null;
      }
      renderer.draw(parts,w,h,opts,live);
      const g=dest.getContext('2d');g.setTransform(1,0,0,1,0,0);
      g.drawImage(canvas,0,0,dest.width,dest.height);
    }
  };
}
