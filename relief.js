// Geometría de BodyParts3D. Se prepara una vez, sin enviar datos de la cámara.
export function mirrorHead(buffer){
  const size=new DataView(buffer).getUint32(0,true);
  const {min,max,meshes}=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
  const dims=min.map((v,i)=>(max[i]-v)/65535);
  const keep=['skin','skull','jaw','eyes','brain'];
  return keep.map(name=>{
    const m=meshes.find(entry=>entry.name===name);
    if(!m||m.idxBytes!==2||m.vcount>65535)throw Error('Formato anatómico incompatible');
    const q=new Uint16Array(buffer,4+size+m.pos,m.vcount*3);
    const p=new Float32Array(q.length);
    for(let i=0;i<q.length;i+=3){
      p[i]=min[0]+q[i]*dims[0];
      p[i+1]=min[2]+q[i+2]*dims[2];
      p[i+2]=-110-min[1]-q[i+1]*dims[1];
    }
    const f=new Uint16Array(buffer,4+size+m.idx,m.icount);
    return {name,p,f};
  });
}

// Dividir las aristas largas, compartiendo los vértices nuevos entre caras vecinas.
// Se conserva la orientación de las caras y la separación entre los hemisferios.
function subdivide(p,f,target){
  const n=p.length/3,limit=Math.min(65535-n,Math.floor((3*target-f.length)/6));
  if(limit<=0)return {p,f};
  const edges=new Map(),indices=new Uint32Array(f.length);
  const lengths=[],counts=[],pairs=[];
  for(let i=0;i<f.length;i++){
    const a=f[i],b=f[i%3===2?i-2:i+1],key=Math.min(a,b)*65536+Math.max(a,b);
    let k=edges.get(key);
    if(k===undefined){
      k=lengths.length;edges.set(key,k);counts.push(0);pairs.push(a,b);
      lengths.push((p[3*a]-p[3*b])**2+(p[3*a+1]-p[3*b+1])**2+(p[3*a+2]-p[3*b+2])**2);
    }
    counts[k]++;indices[i]=k;
  }
  const order=lengths.map((_,i)=>i).filter(i=>counts[i]===2).sort((i,j)=>lengths[j]-lengths[i]);
  const split=Math.min(limit,order.length),mid=new Uint16Array(lengths.length);
  const xyz=new Float32Array(p.length+3*split),faces=new Uint16Array(f.length+6*split);
  xyz.set(p);
  for(let i=0;i<split;i++){
    const k=order[i],a=3*pairs[2*k],b=3*pairs[2*k+1];
    mid[k]=n+i;
    for(let j=0;j<3;j++)xyz[3*(n+i)+j]=(p[a+j]+p[b+j])*.5;
  }
  let j=0;
  function add(a,b,c){faces[j++]=a;faces[j++]=b;faces[j++]=c}
  function two(a,b,c,x,y){add(x,b,y);add(a,x,y);add(a,y,c)}
  for(let i=0;i<f.length;i+=3){
    const a=f[i],b=f[i+1],c=f[i+2],x=mid[indices[i]],y=mid[indices[i+1]],z=mid[indices[i+2]];
    if(x&&y&&z){add(a,x,z);add(x,b,y);add(z,y,c);add(x,y,z)}
    else if(x&&y)two(a,b,c,x,y);
    else if(y&&z)two(b,c,a,y,z);
    else if(z&&x)two(c,a,b,z,x);
    else if(x){add(a,x,c);add(x,b,c)}
    else if(y){add(b,y,a);add(y,c,a)}
    else if(z){add(c,z,b);add(z,a,b)}
    else add(a,b,c);
  }
  return {p:xyz,f:faces};
}
function average(values,f,channels,counts,out){
  out.fill(0);
  for(let i=0;i<f.length;i++){
    const a=f[i]*channels,b=f[i%3===2?i-2:i+1]*channels;
    for(let k=0;k<channels;k++)out[a+k]+=values[b+k];
  }
  for(let i=0;i<counts.length;i++){
    for(let k=0;k<channels;k++)out[i*channels+k]/=counts[i]||1;
  }
  return out;
}
export function refine(name,p,f){
  const brain=name==='brain';
  if(brain)({p,f}=subdivide(p,f,92000));
  const counts=new Uint16Array(p.length/3),mean=new Float32Array(p.length);
  for(let i=0;i<f.length;i++)counts[f[i]]++;
  // Dos pasos con signos opuestos evitan encoger los vasos más finos.
  const steps=brain?[.48,.38,.45,-.42,.45,-.42,.45,-.42]:[.34,-.30,.34,-.30];
  for(const strength of steps){
    average(p,f,3,counts,mean);
    for(let i=0;i<p.length;i++)p[i]+=strength*(mean[i]-p[i]);
  }
  return {p,f,counts};
}

// Visibilidad hemisférica. Un mapa de profundidad desde cada dirección de
// iluminación permite distinguir el fondo de los surcos de su superficie.
export function ambient(p,f,normals,counts,brain){
  const n=p.length/3,res=brain?340:180,passes=brain?36:14;
  const depth=new Float32Array(res*res),map=new Float32Array(p.length);
  const light=new Float32Array(n),weights=new Float32Array(n);
  let cx=0,cy=0,cz=0;
  for(let i=0;i<p.length;i+=3){cx+=p[i];cy+=p[i+1];cz+=p[i+2]}
  cx/=n;cy/=n;cz/=n;
  let r=0;
  for(let i=0;i<p.length;i+=3)r=Math.max(r,(p[i]-cx)**2+(p[i+1]-cy)**2+(p[i+2]-cz)**2);
  const scale=(res*.5-2)/Math.sqrt(r);
  for(let t=0;t<passes;t++){
    const z=2*(t+.5)/passes-1,rad=Math.sqrt(1-z*z),cs=Math.cos(t*2.39996323),sn=Math.sin(t*2.39996323);
    depth.fill(-Infinity);
    for(let i=0;i<p.length;i+=3){
      const a=(p[i]-cx)*scale,b=(p[i+1]-cy)*scale,c=(p[i+2]-cz)*scale;
      const h=a*cs+b*sn;
      map[i]=b*cs-a*sn+res*.5;map[i+1]=rad*c-z*h+res*.5;map[i+2]=rad*h+z*c;
    }
    for(let i=0;i<f.length;i+=3){
      const a=f[i]*3,b=f[i+1]*3,c=f[i+2]*3;
      const ax=map[a],ay=map[a+1],bx=map[b],by=map[b+1],cx=map[c],cy=map[c+1];
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(det<.001)continue;
      const x0=Math.ceil(Math.min(ax,bx,cx)),x1=Math.floor(Math.max(ax,bx,cx));
      const y0=Math.ceil(Math.min(ay,by,cy)),y1=Math.floor(Math.max(ay,by,cy));
      const du=(cy-ay)/det,dv=(ay-by)/det,eu=(ax-cx)/det,ev=(bx-ax)/det;
      for(let y=y0;y<=y1;y++){
        let u=(x0-ax)*du+(y-ay)*eu,v=(x0-ax)*dv+(y-ay)*ev,k=y*res+x0;
        for(let x=x0;x<=x1;x++,u+=du,v+=dv,k++){
          if(u>=0&&v>=0&&u+v<=1)depth[k]=Math.max(depth[k],map[a+2]*(1-u-v)+map[b+2]*u+map[c+2]*v);
        }
      }
    }
    for(let i=0,j=0;i<p.length;i+=3,j++){
      const w=rad*(cs*normals[i]+sn*normals[i+1])+z*normals[i+2];
      if(w<=0)continue;
      const gap=depth[Math.round(map[i+1])*res+Math.round(map[i])]-map[i+2];
      if(gap<.8+.48/(.01+w))light[j]+=w;
      weights[j]+=w;
    }
  }
  for(let i=0;i<n;i++)light[i]/=weights[i]||1;
  const mean=average(light,f,1,counts,new Float32Array(n));
  return Uint8Array.from(light,(x,i)=>Math.round(255*(.5*x+.5*mean[i])));
}
