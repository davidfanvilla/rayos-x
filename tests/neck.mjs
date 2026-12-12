// Ejecutar desde la raíz con Node 22 o posterior: node tests/neck.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector3, Matrix4, Euler} from '../lib/three.module.min.js';
import {articulatedParts,decode} from '../anatomy.js';
import {trackPose} from '../rig.js';

const bind=[[-2,1382,-34],[-1.5,1397,-27],[-1.5,1411,-22],[-1,1426,-20],
  [-1,1442,-21],[-.5,1457,-21],[-.5,1475,-25],[0,1489,-28]];
const at=(mat,i)=>new Vector3(...bind[i]).applyMatrix4(mat);
function checkChain(pose){
  const chain=[pose.chest,pose.C7,pose.C6,pose.C5,pose.C4,pose.C3,pose.C2,pose.C1,pose.head];
  for(const m of chain)assert(m&&m.elements.every(Number.isFinite)&&m.determinant()>0);
  for(let i=0;i<bind.length;i++){
    assert(at(chain[i],i).distanceTo(at(chain[i+1],i))<1e-6,'Unión abierta en '+i);
  }
}
const asset=(file,name)=>{
  const bytes=readFileSync(new URL('../assets/'+file+'.bin',import.meta.url));
  return decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)).find(p=>p.name===name);
};
const neck=asset('skeleton','neck'),skull=asset('head','skull');
const levels=articulatedParts(neck),[head]=articulatedParts(skull);
assert.equal(levels.length,7);
assert.equal(levels.reduce((n,p)=>n+p.g.index.count,0),neck.f.length);
assert.equal(head.g.index.count,skull.f.length-7054*3);
for(const {g} of [...levels,head])assert(g.index.array.every(i=>i<g.attributes.position.count));

function pose(z,angle=0,hidden=[],state={},now=0,detailed=true){
  const w=640,h=720,points=Array.from({length:33},()=>({v:0}));
  const point=(x,y)=>({x:.5+x/w,y:.5-y/h,z:-z/w,v:1});
  for(const [l,r,width,y] of [[11,12,164,0],[23,24,101,-503],[2,5,31,202],[7,8,70,180]]){
    points[l]=point(width,y);points[r]=point(-width,y);
  }
  points[0]=point(0,170);
  for(const i of hidden)points[i].v=0;
  const rot=new Matrix4().makeRotationFromEuler(new Euler(.32*angle,angle,-.46*angle));
  const landmarks=Array.from({length:478},()=>point(0,202));
  for(const [l,r,width] of [[33,263,43.5],[133,362,17],[234,454,74.5]]){
    const p=new Vector3(width,0,0).applyMatrix4(rot);
    landmarks[l]=point(p.x,202+p.y);landmarks[r]=point(-p.x,202-p.y);
  }
  const face={faceLandmarks:[landmarks],facialTransformationMatrixes:[{data:rot.elements}]};
  return trackPose(w,h,points,detailed?face:null,null,null,state,now);
}
for(const angle of [-1.25,-.7,0,.7,1.25]){
  for(const detailed of [false,true]){
    const a=pose(0,angle,[],{},0,detailed),b=pose(450,angle,[],{},0,detailed);
    checkChain(a);checkChain(b);
    assert(at(a.head,7).setZ(0).distanceTo(at(b.head,7).setZ(0))<1e-6);
  }
}
const state={};
checkChain(pose(320,.7,[],state,0));
checkChain(pose(320,.7,[11,2,5],state,100,false));
assert(!pose(320,.7,[11,2,5],state,300,false).chest);
checkChain(pose(320,.7,[],state,350));
assert.deepEqual(trackPose(640,720,[],null,null,null,state,370),{});
assert(!pose(320,.7,[12],state,380).chest);
console.log('OK · Mallas cervicales, uniones, profundidad y pérdida temporal de seguimiento');
