// Proyección de los mismos triángulos en equipos sin WebGL 2.
import {Matrix3} from './lib/three.module.min.js';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function project(part,buf,w,h,layer,solo){
  const {g,matrix,weights}=part,verts=g.attributes.position.array,norm=g.attributes.normal.array;
  const E=matrix.elements,N=new Matrix3().getNormalMatrix(matrix).elements;
  const q=part.scratch??=new Float32Array(verts.length);
  const idx=g.index.array;
  const tint=part.surface;
  const brain=part.name==='brain';
  const front=brain?Math.max(0,E[10]/Math.hypot(E[8],E[9],E[10])):0;
  const ao=g.attributes.visibilityAO?.array;
  const surface=tint?(part.lighting??=new Float32Array(verts.length)):null;
  const channel=weights[0]?0:1;
  let i=0;
  for(;i<verts.length;i+=3){
    const a=verts[i],b=verts[i+1],c=verts[i+2];
    q[i]=E[0]*a+E[4]*b+E[8]*c+E[12]-.5;
    q[i+1]=h-E[1]*a-E[5]*b-E[9]*c-E[13]-.5;
    const x=norm[i],y=norm[i+1],z=norm[i+2];
    const ax=N[0]*x+N[3]*y+N[6]*z,ay=N[1]*x+N[4]*y+N[7]*z,az=N[2]*x+N[5]*y+N[8]*z;
    const inv=1/Math.sqrt(ax*ax+ay*ay+az*az+1e-12),e=1-Math.abs(az)*inv;
    if(surface){
      // Misma luz principal, de relleno y de borde que en WebGL.
      const d=az<0?-inv:inv,nx=ax*d,ny=ay*d,nz=az*d,occ=ao[i/3]/255;
      const key=clamp(-.47*nx+.65*ny+.596*nz,0,1);
      const fill=Math.max(0,.76*nx+.18*ny+.62*nz);
      const shine=clamp(-.264*nx+.364*ny+.893*nz,0,1)**26;
      surface[i]=E[2]*a+E[6]*b+E[10]*c+E[14];
      surface[i+1]=(.32+.57*key+.16*fill)*(.26+.74*Math.sqrt(occ));
      surface[i+2]=(.21*shine+.19*e*e)*occ;
    }
    q[i+2]=weights[channel]*(channel===0?
      (.114+.19*e+.5*e*e+.26*e**5)*(.88+.19*Math.abs(-.36*ax+.67*ay+.85*az)*inv):
      .14+.49*e*e);
  }
  for(i=0;i<idx.length;i+=3){
    const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
    const ax=q[a],ay=q[a+1],bx=q[b],by=q[b+1],cx=q[c],cy=q[c+1];
    const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)));
    if(x1<x0)continue;
    const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.floor(Math.max(ay,by,cy)));
    if(y1<y0)continue;
    const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
    if(Math.abs(det)<1e-7)continue;
    const du=(cy-ay)/det,dv=(ay-by)/det,eu=(ax-cx)/det,ev=(bx-ax)/det;
    const value=q[a+2],dB=q[b+2]-value,dC=q[c+2]-value;
    for(let y=y0;y<=y1;y++){
      let u=(x0-ax)*du+(y-ay)*eu,v=(x0-ax)*dv+(y-ay)*ev,j=3*(y*w+x0);
      for(let x=x0;x<=x1;x++,u+=du,v+=dv,j+=3){
        if(u>=0&&v>=0&&u+v<1){
          if(!solo){
            buf[j+channel]+=value+u*dB+v*dC;
            if(weights[2])buf[j+2]+=weights[2]*.68;
          }
          if(!surface)continue;
          const k=j/3,r=1-u-v;
          const depth=r*surface[a]+u*surface[b]+v*surface[c];
          if(depth<layer.depth[k])continue;
          layer.depth[k]=depth;
          const diffuse=255*(r*surface[a+1]+u*surface[b+1]+v*surface[c+1]);
          const spec=255*(r*surface[a+2]+u*surface[b+2]+v*surface[c+2]);
          const rgba=layer.rgba;
          let grain=0;
          if(solo){
            const px=r*verts[a]+u*verts[b]+v*verts[c],py=r*verts[a+1]+u*verts[b+1]+v*verts[c+1],pz=r*verts[a+2]+u*verts[b+2]+v*verts[c+2];
            const noise=Math.sin(Math.floor(px*2.4)*12.9898+Math.floor(py*2.4)*78.233+Math.floor(pz*2.4)*37.719)*43758.5453;
            grain=noise-Math.floor(noise)-.5+.64*Math.sin(py*.47+1.6*Math.sin(px*.83+pz*.38))*Math.sin(pz*.51+px*.31+Math.sin(py*.81));
          }
          rgba[4*k]=tint[0]*(1+.025*grain)*diffuse+spec;
          rgba[4*k+1]=tint[1]*(1+.066*grain)*diffuse+.94*spec;
          rgba[4*k+2]=tint[2]*(1+.057*grain)*diffuse+.90*spec;
          const falloff=brain?(1-smooth((r*verts[a+1]+u*verts[b+1]+v*verts[c+1]-1495)/60))*(.38+.57*front):0;
          rgba[4*k+3]=255*tint[3]*(1-falloff);
        }
      }
    }
  }
}
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
export function renderPixels(parts,w,h,opts,live,buf,out,layer={}){
  buf.fill(0);
  const relief=parts.some(p=>p.matrix&&p.surface);
  if(relief){
    if(layer.depth?.length!==w*h){
      layer.depth=new Float32Array(w*h);
      layer.rgba=new Uint8ClampedArray(w*h*4);
    }
    layer.depth.fill(-Infinity);
    layer.rgba.fill(0);
  }
  for(const p of parts)if(p.matrix)project(p,buf,w,h,layer,opts.isolated);
  const rgb=layer.rgba;
  const gain=(opts.organGain??1.5)/1.5,exposureScale=.15+.85*Math.sqrt(gain);
  const tint=(!opts.pal||opts.pal==='xray')?(opts.isolated?1:.66):0;
  const opacity=1.9*gain/(.9+gain);
  const mw=live?.src.width,mh=live?.src.height;
  const lut=opts.lut,px=live?.pixels;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,j=i*3;
    const k=live?Math.floor(y*mh/h)*mw+Math.floor(x*mw/w):0;
    const M=live?live.mask[k]:0;
    const reveal=live ? .62+.38*smooth((M*1.25-.02)/.52):1;
    const Y=live?(px[k*4]+2*px[k*4+1]+px[k*4+2])/1020:0;
    const silhouette=smooth((M-.06)/.81),lung=Math.min(1,buf[j+2]);
    const skin=silhouette*(.135+.16*M+.095*(1-Y))*(1-.84*lung);
    const anatomy=(1.66*Math.min(1,buf[j+1])+.095*lung)*(opts.organGain??1.65);
    const near=x>2&&y>2&&x<w-3&&y<h-3;
    const fine=near?(buf[j-3]+buf[j+3]+buf[j-3*w]+buf[j+3*w])*.25:buf[j];
    const glow=near?(buf[j-6]+buf[j+6]+buf[j-6*w]+buf[j+6*w])*.25:buf[j];
    const center=Math.min(1,buf[j])*.84+.16*Math.min(1,fine);
    const cortical=Math.max(0,center+.23*(center-Math.min(1,glow)));
    const mineral=(cortical*2.8+Math.min(1,glow)*.34)*opts.bone;
    const mass=(mineral+anatomy)*reveal;
    const exposure=mass*(1+.13/(1+mass))/(1+.24*mass);
    const lum=1-Math.exp(-exposure-skin*opts.tissue);
    const val=lum+clamp((center-Math.min(1,glow))*.19,-.085,.06)*Math.min(1,opts.bone)*smooth((lum-.32)/.46);
    const color=3*clamp(Math.round(val*255),0,255);
    const weight=relief&&rgb[4*i+3]?(opts.isolated?1:Math.min(.98,rgb[4*i+3]*opacity/255)):0;
    const value=weight?clamp((.52*rgb[i*4]+.34*rgb[i*4+1]+.14*rgb[i*4+2])*exposureScale/255,0,1):0;
    const index=3*Math.round(value*255);
    const mix=live&&opts.overlay?Math.max(silhouette,smooth(Math.max(val,value*weight)*4)):1;
    const bg=opts.light?0:Math.max(0,1-2.4*((x/w-.5)**2+(y/h-.5)**2));
    for(let a=0;a<3;a++){
      const backdrop=live?(opts.light?219+.13*px[k*4+a]:px[k*4+a]*.43):0;
      const xray=weight?lut[color+a]*(1-weight)+
        (lut[index+a]*(1-tint)+tint*rgb[i*4+a]*exposureScale)*weight:lut[color+a];
      out[i*4+a]=(xray+(a===0?2:a===1?6:11)*bg)*mix+backdrop*(1-mix);
    }
    out[i*4+3]=255;
  }
  return out;
}
export class SoftwareFilm {
  constructor(canvas){this.layer={};this.canvas=canvas;this.ctx=canvas.getContext('2d')}
  draw(parts,w,h,opts,live){
    if(!this.img||this.canvas.width!==w||this.canvas.height!==h){
      this.canvas.width=w;this.canvas.height=h;
      this.img=this.ctx.createImageData(w,h);this.buf=new Float32Array(w*h*3);
    }
    renderPixels(parts,w,h,opts,live,this.buf,this.img.data,this.layer);
    this.ctx.putImageData(this.img,0,0);
  }
}
