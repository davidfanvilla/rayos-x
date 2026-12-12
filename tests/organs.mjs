// Ejecutar con node tests/organs.mjs. Las pruebas no necesitan cámara ni conexión.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decode,articulatedParts} from '../anatomy.js';
import {mirrorHead} from '../relief.js';
import {renderPixels} from '../software.js';
import {PALS} from '../palettes.js';
import {views,modelPose} from '../rig.js';

function buffer(file){
  const b=readFileSync(file);
  return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
}
const read=name=>decode(buffer(new URL('../assets/'+name+'.bin',import.meta.url)));
const sources=[read('head')];
if(process.argv[2])sources.push(mirrorHead(buffer(process.argv[2])));
const organs=read('organs').flatMap(articulatedParts);
function draw(parts,focus,yaw,b=1.5,pal='xray'){
  const w=240,h=260,[cx,cy,range]=views[focus];
  const {base}=modelPose(w,h,{focus,cx,cy,cz:focus==='brain'?-21:-3,range,yaw,pitch:.25});
  for(const p of parts)p.matrix=base;
  const opts={organGain:b,isolated:true,lut:PALS[pal].lut,pal,bone:1,tissue:0};
  return renderPixels(parts,w,h,opts,null,new Float32Array(w*h*3),new Uint8ClampedArray(w*h*4));
}
const red=im=>im.reduce((acc,x,i)=>i%4===0?acc+x:acc,0);
for(const source of sources){
  const skull=source.find(p=>p.name==='skull');
  const [clean]=articulatedParts(skull);
  assert(clean.g.index.array.every(i=>i<clean.g.attributes.position.count));
  const [brain]=articulatedParts(source.find(p=>p.name==='brain'));
  assert.equal(brain.g.index.count/3,92000);
  assert.equal(brain.joint,'head');
  for(const p of [...organs,brain]){
    const {position,visibilityAO}=p.g.attributes;
    assert(position.array.every(Number.isFinite));
    assert(p.g.index.array.every(i=>i<position.count));
    assert.equal(visibilityAO.count,position.count);
    const ao=visibilityAO.array;
    assert(Math.max(...ao)-Math.min(...ao)>(p.name==='brain'?200:80),p.name);
  }
  const lit=draw([brain],'brain',-1);
  assert(red(lit)>red(draw([brain],'brain',-1,.4)));
  assert.notDeepEqual(lit,draw([brain],'brain',0));
  assert.notDeepEqual(lit,draw([brain],'brain',-1,1.5,'azul'));
}
assert(red(draw(organs,'organs',.1))>400000);
console.log('OK · Cerebro 3D, órganos torácicos y abdominales, iluminación, giro y paletas');
