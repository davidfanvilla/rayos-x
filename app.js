// Rayos X de David Villafán. Vídeo y modelos sincronizados en el dispositivo.
import {makeFilm} from './anatomy.js?v=org3';
import {HOME,views} from './rig.js?v=org3';
import {PALS,CMAP} from './palettes.js?v=fx2';
import {setupRecording,composeCamera} from './recording.js?v=rec1';
const VISION='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
let vision,fileset,film;
let faceTracker,handTracker,faceData,handData,detailTs=0,active=false,starting=false,frameId=0,epoch=0;
const cfgExtra={overlay:true,hud:false,fit:true};
const WASM_URL = window.__WASM_URL || "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_BASE = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/";
const MODEL_LITE = MODEL_BASE + "pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";
const MODEL_FULL = MODEL_BASE + "pose_landmarker_full/float16/latest/pose_landmarker_full.task";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const $ = (id) => document.getElementById(id);
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const LIME = "#c8ff1f";

const cfg = { ...cfgExtra, auto: true, blur: false, points: true, boxes: false, glitch: false, scan: true, cmap: false, edges: false, base: true, organs: true, bones: true };
const PRESETS = [
  { base: 1, points: 1, blur: 0, cmap: 0, glitch: 0, edges: 0, boxes: 0 },
  { base: 1, points: 0, blur: 1, cmap: 0, glitch: 0, edges: 0, boxes: 0 },
  { base: 0, points: 0, blur: 1, cmap: 1, glitch: 0, edges: 0, boxes: 0 },
  { base: 1, points: 1, blur: 0, cmap: 0, glitch: 1, edges: 0, boxes: 0 },
  { base: 1, points: 1, blur: 0, cmap: 0, glitch: 0, edges: 1, boxes: 1 },
  { base: 0, points: 1, blur: 0, cmap: 1, glitch: 1, edges: 0, boxes: 0 },
];
let presetIdx = 0;
const opt = { pal: "xray", tissue: .32, bone: 1.5, organGain: 1.5, fxGain: 1.65, pix: 12 };

// ---------------------------------------------------------------- DOM
const video = $("video"), topC = $("top"), botC = $("bot");
const tg = topC.getContext("2d"), bg = botC.getContext("2d");
const mk = (w = 2, h = 2, read = false) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d", read ? { willReadFrequently: true } : undefined)];
};

// ---------------------------------------------------------------- Geometría / buffers
let recordingSize = null;
let PW = 1, PH = 1, DPR = 1, WW = 2, WH = 2, N = 4;
let crop = { x: 0, y: 0, w: 1, h: 1 };
let facing = "user", mirror = true;
let workC, wg, rgbC, rgbG, chC, chG, pixC, pixG, cmC, cmG, edC, edG, xrC, xrG;
let mask,lum,imgData,cmImg,edImg;
const scanPat = (() => {
  const [c, g] = mk(4, 4);
  g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect(0, 0, 4, 1);
  return c;
})();

function layout() {
  film?.resetTracking();
  const r1 = topC.getBoundingClientRect();
  PW = Math.max(120, Math.round(r1.width)); PH = Math.max(120, Math.round(r1.height));
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  // Cada vista ocupa la mitad exacta de la salida HD durante la grabación.
  if (recordingSize) {
    PW = recordingSize.vertical ? 360 : 320;
    PH = recordingSize.vertical ? 320 : 360;
    DPR = 2;
  }
  for (const c of [topC, botC]) { c.width = Math.round(PW * DPR); c.height = Math.round(PH * DPR); }
  WW = recordingSize ? PW * DPR : PW > 800 ? 560 : 480;
  WH = clamp(Math.round(WW * PH / PW), 200, 760);
  N = WW * WH;
  [workC, wg] = mk(WW, WH, true);
  [rgbC, rgbG] = mk(WW, WH);
  [chC, chG] = mk(WW, WH);
  [cmC, cmG] = mk(WW, WH);
  [edC, edG] = mk(WW, WH);
  [xrC, xrG] = mk(botC.width,botC.height);
  [pixC, pixG] = mk(12, 12);
  mask = new Float32Array(N);
  lum = new Uint8Array(N);
  imgData = null;
  cmImg = cmG.createImageData(WW, WH);
  edImg = edG.createImageData(WW, WH);
  xrG.fillStyle = "#000"; xrG.fillRect(0, 0, WW, WH);
  lastVT=-1; computeCrop();
}

function computeCrop() {
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const target = WW / WH;
  if(cfg.fit){crop={x:0,y:0,w:vw,h:vh};return;}
  if (vw / vh > target) { const cw = vh * target; crop = { x: (vw - cw) / 2, y: 0, w: cw, h: vh }; }
  else { const ch = vw / target; crop = { x: 0, y: (vh - ch) * 0.3, w: vw, h: ch }; }
}

// ---------------------------------------------------------------- Suavizado (One Euro)
class OneEuro {
  constructor(minC = 1.6, beta = 9, dc = 1) { this.minC = minC; this.beta = beta; this.dc = dc; this.t = null; this.x = 0; this.dx = 0; }
  static a(dt, fc) { const tau = 1 / (2 * Math.PI * fc); return 1 / (1 + tau / dt); }
  reset() { this.t = null; }
  f(x, t) {
    if (this.t == null) { this.t = t; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const d = (x - this.x) / dt, ad = OneEuro.a(dt, this.dc);
    this.dx = ad * d + (1 - ad) * this.dx;
    const a = OneEuro.a(dt, this.minC + this.beta * Math.abs(this.dx));
    this.x = a * x + (1 - a) * this.x;
    return this.x;
  }
}
const NL = 33;
const filt = Array.from({ length: NL }, () => ({ x: new OneEuro(), y: new OneEuro(), z: new OneEuro(1.1,4) }));
const lm = Array.from({ length: NL }, () => ({ x: .5, y: .5, v: 0 }));
const Lp = Array.from({ length: NL }, () => ({ x: 0, y: 0, v: 0 })); // en px del panel
let present = false, lastSeen = 0;

function updateLandmarks(res, now) {
  const l = res.landmarks && res.landmarks[0];
  if (l) {
    const t = now / 1000;
    for (let i = 0; i < NL; i++) {
      const q = l[i];
      lm[i].x = filt[i].x.f(q.x, t);
      lm[i].y = filt[i].y.f(q.y, t);
      lm[i].z = filt[i].z.f(q.z||0,t);
      lm[i].v = lerp(lm[i].v, q.visibility ?? 1, 0.6);
    }
    present = true; lastSeen = now;
  } else if (now - lastSeen > 180) {
    if (present) for (const f of filt) { f.x.reset(); f.y.reset(); f.z.reset(); }
    present = false;
    for (const q of lm) q.v *= 0.8;
  }
}
function toPx() { for (let i = 0; i < NL; i++) { Lp[i].x = lm[i].x * PW; Lp[i].y = lm[i].y * PH; Lp[i].v = present ? lm[i].v : 0; } }

// ---------------------------------------------------------------- Cámara y modelo
let stream = null, pose = null;
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("La cámara requiere abrir la página con https://");
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
  });
  video.srcObject = stream;
  await video.play();
  if (!video.videoWidth) await new Promise((r) => video.addEventListener("loadedmetadata", r, { once: true }));
  mirror = facing === "user";
  computeCrop();
}

async function loadModel(forceCpu=false) {
  vision??=await import(VISION);
  fileset??=await vision.FilesetResolver.forVisionTasks(WASM_URL);
  const coarse=matchMedia('(pointer: coarse)').matches;
  const make=(delegate,model)=>vision.PoseLandmarker.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:model,delegate},runningMode:'VIDEO',numPoses:1,outputSegmentationMasks:true,
    minPoseDetectionConfidence:.46,minPosePresenceConfidence:.46,minTrackingConfidence:.48
  });
  const prev=pose;
  if(!forceCpu&&film.accelerated&&!location.search.includes('cpu')){
    try{pose=await make('GPU',coarse?MODEL_LITE:MODEL_FULL)}
    catch{pose=await make('CPU',MODEL_LITE)}
  }else pose=await make('CPU',MODEL_LITE);
  if(prev&&prev!==pose)prev.close();
}
let loadingDetails=false;
async function loadDetails(){
  if(loadingDetails)return;
  loadingDetails=true;
  const task=(name,klass,options)=>klass.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/'+name+'/'+name+'/float16/1/'+name+'.task',delegate:'CPU'},
    runningMode:'VIDEO',...options
  });
  try{
    if(!faceTracker)faceTracker=await task('face_landmarker',vision.FaceLandmarker,{numFaces:1,outputFacialTransformationMatrixes:true});
  }catch(error){console.warn('Seguimiento facial por postura',error)}
  try{
    if(!handTracker)handTracker=await task('hand_landmarker',vision.HandLandmarker,{numHands:2});
  }catch(error){console.warn('Seguimiento de manos por postura',error)}
  loadingDetails=false;
}
function details(ts){
  if(!present){faceData=handData=null;return}
  const nearFace=lm[7].v>.4&&Math.hypot((lm[7].x-lm[8].x)*WW,(lm[7].y-lm[8].y)*WH)>40;
  const nearHands=cfg.bones&&[15,16].some(i=>lm[i].v>.45&&lm[i].x>0&&lm[i].x<1&&lm[i].y>0&&lm[i].y<1);
  if(!nearFace)faceData=null;
  if(!nearHands)handData=null;
  if(ts-detailTs<45)return;
  detailTs=ts;
  try{if(nearFace&&faceTracker)faceData=faceTracker.detectForVideo(workC,ts)}
  catch{faceTracker.close();faceTracker=faceData=null}
  try{if(nearHands&&handTracker)handData=handTracker.detectForVideo(workC,ts)}
  catch{handTracker.close();handTracker=handData=null}
}
function renderOptions(){
  const pal=PALS[opt.pal];
  return {...opt,...cfg,lut:pal.lut,light:pal.light};
}
// ---------------------------------------------------------------- Procesamiento por cuadro
let lastVT = -1, lastTs = 0, frameNo = 0, meanLum = 128, inkDark = true;
let bbox = null, poseConf = 0, noMaskFrames = 0, cpuTried = false;
let fpsCount = 0, fpsT = performance.now(), fps = 0;

function grab(now) {
  wg.save();
  if (mirror) { wg.translate(WW, 0); wg.scale(-1, 1); }
  const scale=cfg.fit?Math.min(WW/crop.w,WH/crop.h):0;
  const dw=cfg.fit?crop.w*scale:WW,dh=cfg.fit?crop.h*scale:WH;
  wg.fillStyle='#000';wg.fillRect(0,0,WW,WH);
  wg.drawImage(video,crop.x,crop.y,crop.w,crop.h,(WW-dw)*.5,(WH-dh)*.5,dw,dh);
  wg.restore();
  imgData = wg.getImageData(0, 0, WW, WH);

  const ts = Math.max(lastTs + 1, now); lastTs = ts;
  let gotMask = false;
  pose.detectForVideo(workC, ts, (res) => {
    updateLandmarks(res, now);
    const m = res.segmentationMasks && res.segmentationMasks[0];
    if (m) {
      gotMask = true;
      const d = m.getAsFloat32Array(), mw = m.width, mh = m.height;
      if (mw === WW && mh === WH) {
        for (let i = 0; i < N; i++) mask[i] = mask[i] * 0.4 + d[i] * 0.6;
      } else {
        for (let y = 0; y < WH; y++) {
          const sy = Math.min(mh - 1, (y * mh / WH) | 0) * mw;
          for (let x = 0; x < WW; x++) { const i = y * WW + x; mask[i] = mask[i] * 0.4 + d[sy + Math.min(mw - 1, (x * mw / WW) | 0)] * 0.6; }
        }
      }
    }
  });
  if (!gotMask) for (let i = 0; i < N; i++) mask[i] *= 0.6;

  toPx();
  details(ts);
  if(present&&!gotMask)noMaskFrames++;else noMaskFrames=0;
  if(noMaskFrames>25&&!cpuTried){cpuTried=true;loadModel(true).catch(console.warn)}
  buildLayers();
  let x0=WW,x1=0,y0=WH,y1=0,count=0;
  for(let y=0;y<WH;y+=2)for(let x=0;x<WW;x+=2){
    if(mask[y*WW+x]>.5){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);count++}
  }
  bbox=count>N*.001?{x0:x0/WW,x1:x1/WW,y0:y0/WH,y1:y1/WH}:null;
  film.draw(xrC,renderOptions(),null,{time:ts,src:workC,mask,mirror,pixels:imgData.data,points:present?lm:[],face:faceData,hands:handData});
  frameNo++;fpsCount++;
  if(now-fpsT>1000){
    fps=fpsCount*1000/(now-fpsT);fpsCount=0;fpsT=now;
    $('fps').textContent=fps.toFixed(0)+' fps · '+(film.accelerated?'WebGL 2':'CPU')+(present?'':' · Buscando postura');
  }
}

function buildLayers() {
  const px = imgData.data, w = WW, h = WH;
  // 1) luminancia, promedio y mapa de color
  let sum = 0;
  const fx=opt.fxGain;
  const wantCm = cfg.cmap, cd = cmImg.data;
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const l = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    lum[i] = l; sum += l;
    if (wantCm) {
      const k = clamp((l - 128) * (.84+.50*fx) + 128, 0, 255) | 0;
      cd[j] = CMAP[k * 3]; cd[j + 1] = CMAP[k * 3 + 1]; cd[j + 2] = CMAP[k * 3 + 2]; cd[j + 3] = 255;
    }
  }
  if (wantCm) cmG.putImageData(cmImg, 0, 0);
  meanLum = sum / N;
  if (inkDark && meanLum < 95) inkDark = false; else if (!inkDark && meanLum > 150) inkDark = true;

  // 2) contorno (Sobel)
  if (cfg.edges) {
    const e = edImg.data;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -lum[i - w - 1] + lum[i - w + 1] - 2 * lum[i - 1] + 2 * lum[i + 1] - lum[i + w - 1] + lum[i + w + 1];
      const gy = -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] + lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
      const g = clamp((Math.abs(gx) + Math.abs(gy) - 18) * 1.48 * fx, 0, 255), j = i * 4;
      e[j] = 200; e[j + 1] = 255; e[j + 2] = 24; e[j + 3] = g;
    }
    edG.putImageData(edImg, 0, 0);
  }

}

// ---------------------------------------------------------------- Utilidades de dibujo
function ink() {
  return inkDark ? { fg: "#101010", halo: "rgba(255,255,255,.35)" } : { fg: "#f2f2f2", halo: "rgba(0,0,0,.55)" };
}
function txt(g, s, x, y, align, c, fs, keepIn) {
  g.font = `600 ${fs}px ${FONT}`;
  if (keepIn) { const hw = g.measureText(s).width / 2 + 6; x = clamp(x, hw, PW - hw); }
  g.textAlign = align; g.textBaseline = "top";
  g.lineJoin = "round"; g.lineWidth = 3; g.strokeStyle = c.halo; g.strokeText(s, x, y);
  g.fillStyle = c.fg; g.fillText(s, x, y);
}

function faceBox() {
  const eL = Lp[5], eR = Lp[2], aL = Lp[8], aR = Lp[7];
  if (eL.v < 0.4 || eR.v < 0.4) return null;
  const ex = (eL.x + eR.x) / 2, ey = (eL.y + eR.y) / 2;
  const ed = Math.hypot(eR.x - eL.x, eR.y - eL.y);
  let e = aL.v > 0.3 && aR.v > 0.3 ? Math.hypot(aR.x - aL.x, aR.y - aL.y) : ed * 2.3;
  e = Math.max(e, ed * 2.0);
  const w = e * 1.38, top = ey - e * 1.02, bottom = ey + e * 0.98;
  return { x: ex - w / 2, y: top, w, h: bottom - top, cx: ex, cy: (top + bottom) / 2 };
}
let smFace = null;

// ---------------------------------------------------------------- Panel superior
const LABELS = ["INDEX 001   →   FACE", "FACE   →   ISOLATION"];
const TOP_PTS = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16];
const TOP_LINES = [[8, 5], [5, 0], [0, 2], [2, 7], [12, 11], [12, 14], [14, 16], [11, 13], [13, 15]];


function keypoints(g, sizeK) {
  const fx=opt.fxGain;
  g.lineWidth=.65+.78*fx;g.strokeStyle=rgba([200,255,31],Math.min(1,.28+fx*.45));
  g.shadowColor="#000";g.shadowBlur=3;
  for (const [a, b] of TOP_LINES) {
    if (Lp[a].v < 0.45 || Lp[b].v < 0.45) continue;
    g.beginPath(); g.moveTo(Lp[a].x, Lp[a].y); g.lineTo(Lp[b].x, Lp[b].y); g.stroke();
  }
  g.fillStyle = LIME; g.shadowColor = LIME; g.shadowBlur = 7*fx;
  g.strokeStyle="rgba(0,8,12,.89)";g.lineWidth=1.3;
  for (const i of TOP_PTS) {
    if (Lp[i].v < 0.45) continue;
    g.beginPath(); g.arc(Lp[i].x, Lp[i].y, (1.7+1.72*fx)*sizeK, 0, 6.2832); g.fill();g.stroke();
  }
  g.shadowBlur = 0;
}

function drawTop(now) {
  const g = tg;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.imageSmoothingEnabled = true;
  g.fillStyle = "#000"; g.fillRect(0, 0, PW, PH);

  // Glitch RGB: separa canales (se prepara en un canvas pequeño)
  const fx=opt.fxGain;
  // Aplica la separación RGB al mapa de color si ambos efectos están activos.
  const source=cfg.cmap?cmC:workC;
  let src=source;
  const t = now / 1000;
  if (cfg.glitch) {
    const burst = Math.max(0, Math.sin(t * 2.3) * Math.sin(t * 5.1));
    const off = (.5+fx*3+burst*8*fx+Math.random()*fx)*WW/480;
    rgbG.globalCompositeOperation = "source-over"; rgbG.fillStyle = "#000"; rgbG.fillRect(0, 0, WW, WH);
    for (const [col, dx] of [["#f00", -off], ["#0f0", 0], ["#00f", off]]) {
      chG.globalCompositeOperation = "source-over"; chG.drawImage(source, 0, 0);
      chG.globalCompositeOperation = "multiply"; chG.fillStyle = col; chG.fillRect(0, 0, WW, WH);
      rgbG.globalCompositeOperation = "lighter"; rgbG.drawImage(chC, dx, 0);
    }
    rgbG.globalCompositeOperation = "source-over";
    src = rgbC;
  }

  const baseAlpha=cfg.base?1:cfg.glitch ? .66 : .28;
  if(cfg.cmap&&cfg.base&&fx<1){
    g.drawImage(workC,0,0,PW,PH);
    g.globalAlpha=fx;
  }else g.globalAlpha=cfg.cmap?1:baseAlpha;
  g.drawImage(src,0,0,PW,PH);
  g.globalAlpha=1;
  if(cfg.edges){
    g.fillStyle=rgba([0,6,10],Math.min(.58,.22*fx));
    g.fillRect(0,0,PW,PH);
    if(fx>1.15){
      const r=fx*.56;
      g.globalAlpha=Math.min(.8,(fx-1)*.58);
      g.drawImage(edC,r,0,PW,PH);g.drawImage(edC,0,r,PW,PH);
      g.globalAlpha=1;
    }
    g.drawImage(edC,0,0,PW,PH);
  }

  if (cfg.glitch && Math.random() < Math.min(.8,.2+.26*fx)) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    const bands = 1 + Math.round(Math.random()*3*fx);
    for (let k = 0; k < bands; k++) {
      const sy = Math.random() * topC.height, sh = 4 + Math.random() * topC.height * 0.06;
      const dx = (Math.random() - 0.5) * topC.width * .095 * fx;
      g.drawImage(topC, 0, sy, topC.width, sh, dx, sy, topC.width, sh);
    }
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  // Rostro
  const fb = present ? faceBox() : null;
  if (fb) {
    if (!smFace) smFace = { ...fb };
    for (const k of ["x", "y", "w", "h", "cx", "cy"]) smFace[k] = lerp(smFace[k], fb[k], 0.55);
  } else smFace = null;
  const fs = clamp(PW * 0.0105, 9, 13);

  if (cfg.blur && smFace) {
    const f = smFace, sx = WW / PW, sy = WH / PH;
    const cells = Math.round(clamp(146/(opt.pix*(.65+.35*fx)),3,30)), ph = Math.max(2, Math.round(cells * f.h / f.w));
    if (pixC.width !== cells || pixC.height !== ph) { pixC.width = cells; pixC.height = ph; }
    pixG.imageSmoothingQuality = "high";
    pixG.drawImage(src, f.x * sx, f.y * sy, f.w * sx, f.h * sy, 0, 0, cells, ph);
    g.imageSmoothingEnabled = false;
    g.drawImage(pixC, f.x, f.y, f.w, f.h);
    g.imageSmoothingEnabled = true;
    g.strokeStyle = "#ff2e2e"; g.lineWidth = .8+fx; g.strokeRect(f.x, f.y, f.w, f.h);
    const bh = Math.round(fs * 2.1);
    g.fillStyle = LIME; g.fillRect(f.x, f.y + f.h, f.w, bh);
    g.fillStyle = "#141414"; g.font = `700 ${fs}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(LABELS[((now / 2200) | 0) % 2], f.x + f.w / 2, f.y + f.h + bh / 2 + 1, f.w - 6);
  }

  if (cfg.boxes && bbox) {
    const bx = bbox.x0 * PW, by = bbox.y0 * PH, bw = (bbox.x1 - bbox.x0) * PW, bh = (bbox.y1 - bbox.y0) * PH, c = Math.min(26, bw * 0.12);
    g.strokeStyle = LIME; g.lineWidth = 1+1.45*fx; g.beginPath();
    for (const [x, y, dx, dy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) {
      g.moveTo(x + dx * c, y); g.lineTo(x, y); g.lineTo(x, y + dy * c);
    }
    g.shadowColor="#111";g.shadowBlur=5;g.stroke();g.shadowBlur=0;
    g.fillStyle = LIME; g.font = `700 ${fs}px ${FONT}`; g.textAlign = "left"; g.textBaseline = "bottom";
    g.fillStyle = LIME; const lw = g.measureText("INDEX 001  →  BODY").width + 12;
    g.fillRect(bx, by - fs * 1.9, lw, fs * 1.9);
    g.fillStyle = "#141414"; g.fillText("INDEX 001  →  BODY", bx + 6, by - 4);
    if (Lp[0].v > 0.4) {
      g.strokeStyle = "rgba(200,255,31,.85)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(Lp[0].x - 18, Lp[0].y); g.lineTo(Lp[0].x + 18, Lp[0].y); g.moveTo(Lp[0].x, Lp[0].y - 18); g.lineTo(Lp[0].x, Lp[0].y + 18); g.stroke();
      g.beginPath(); g.arc(Lp[0].x, Lp[0].y, 9, 0, 6.2832); g.stroke();
    }
  }
  if (cfg.points && present) keypoints(g, 1);

  if (cfg.scan) {
    const sy = ((now / 2600) % 1) * (PH + 80) - 40;
    const gr = g.createLinearGradient(0, sy - 70, 0, sy);
    gr.addColorStop(0, "rgba(200,255,31,0)"); gr.addColorStop(1, rgba([200,255,31],Math.min(.77,.31*fx)));
    g.fillStyle = gr; g.fillRect(0, sy - 70, PW, 70);
    g.fillStyle = LIME; g.shadowColor=LIME; g.shadowBlur=fx*6; g.fillRect(0, sy, PW, .8+fx*1.2);g.shadowBlur=0;
    g.fillStyle = g.createPattern(scanPat, "repeat");g.globalAlpha=Math.min(1,fx*.53);g.fillRect(0,0,PW,PH);g.globalAlpha=1;
  }

  // HUD
  const c = ink(), pad = fs * 1.0, lh = fs * 1.5;
  const conf = present ? poseConf.toFixed(3) : "0.000";
  const faceX = smFace ? (smFace.cx / PW).toFixed(3) : "-.---", fy = smFace ? (smFace.cy / PH).toFixed(3) : "-.---";
  txt(g, "VIDEO INPUT", pad, pad, "left", c, fs); txt(g, `[ ${video.videoWidth} × ${video.videoHeight} ]`, pad, pad + lh, "left", c, fs);
  txt(g, "ENTITY STATUS", PW - pad, pad, "right", c, fs); txt(g, present ? "[ ARTIFICIAL ]" : "[ NO SIGNAL ]", PW - pad, pad + lh, "right", c, fs);
  const my = PH * 0.5 - lh * 1.5;
  txt(g, "FACE ISOLATION", pad, my, "left", c, fs);
  txt(g, `[ X: ${faceX}  Y: ${fy} ]`, pad, my + lh, "left", c, fs);
  txt(g, `[ CONF: ${conf} ]`, pad, my + lh * 2, "left", c, fs);
  txt(g, "FOOTAGE", PW - pad, my, "right", c, fs);
  txt(g, `[ BASE STREAM: ${cfg.base ? "ON" : "OFF"} ]`, PW - pad, my + lh, "right", c, fs);
  txt(g, `[ COLOR MAPS: ${cfg.cmap ? "ON" : "OFF"} ]`, PW - pad, my + lh * 2, "right", c, fs);
  txt(g, "FRAMES PER SECOND", pad, PH - pad - lh * 2, "left", c, fs); txt(g, fps.toFixed(1), pad, PH - pad - lh, "left", c, fs);
  let pts = 0, vs = 0;
  for (let i = 0; i < NL; i++) { if (Lp[i].v > 0.5) pts++; vs += Lp[i].v; }
  poseConf = vs / NL;
  txt(g, "POSE ESTIMATION", PW - pad, PH - pad - lh * 2, "right", c, fs);
  txt(g, `[ POINTS: ${pts.toFixed(1)} ]  [ ${(poseConf * 100).toFixed(1)} % ]`, PW - pad, PH - pad - lh, "right", c, fs);
}

let pal = PALS.xray;

// ---------------------------------------------------------------- Panel inferior
const BOT_LABELS = [
  [0.08, 1, 12, "LEFT SHOULDER"], [0.22, 0, 8, "LEFT EAR"], [0.36, 1, 5, "LEFT EYE"], [0.5, 0, 0, "NOSE"],
  [0.64, 1, 7, "RIGHT EAR"], [0.78, 0, 2, "RIGHT EYE"], [0.92, 1, 11, "RIGHT SHOULDER"],
];

function drawBottom(now) {
  const g = bg, fx=opt.fxGain; pal = PALS[opt.pal];
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.imageSmoothingEnabled = true; g.lineCap = "round"; g.lineJoin = "round";
  g.drawImage(xrC, 0, 0, PW, PH);

  if(cfg.hud){
  // Cuadrícula
  const cell = PW / 9;
  g.strokeStyle = pal.light ? "rgba(0,0,0,.14)" : "rgba(255,255,255,.14)"; g.lineWidth = 1; g.beginPath();
  for (let x = cell; x < PW; x += cell) { g.moveTo(Math.round(x) + .5, 0); g.lineTo(Math.round(x) + .5, PH); }
  for (let y = cell * 0.9; y < PH; y += cell) { g.moveTo(0, Math.round(y) + .5); g.lineTo(PW, Math.round(y) + .5); }
  g.stroke();

  }
  g.globalCompositeOperation = pal.light ? "source-over" : "lighter";
  if (cfg.scan) {
    const sy = (((now / 3400) + 0.4) % 1) * (PH + 120) - 60;
    const gr = g.createLinearGradient(0, sy - 60, 0, sy + 60);
    gr.addColorStop(0, rgba(pal.glow, 0)); gr.addColorStop(0.5, rgba(pal.glow, Math.min(.46,.18*fx))); gr.addColorStop(1, rgba(pal.glow, 0));
    g.fillStyle = gr; g.fillRect(0, sy - 60, PW, 120);
    g.fillStyle = rgba(pal.glow, Math.min(1,.58*fx));g.fillRect(0,sy,PW,.8+fx);
  }
  g.globalCompositeOperation = "source-over";
  if(!cfg.hud)return;
  if (cfg.points && present) keypoints(g, 1);

  // Etiquetas del fondo
  const fs = clamp(PW * 0.0105, 9, 13), lh = fs * 1.45, c = pal.light ? { fg: "#111", halo: "rgba(255,255,255,.7)" } : { fg: "#f2f2f2", halo: "rgba(0,0,0,.7)" };
  for (const [xf, row, idx, name] of BOT_LABELS) {
    const y = PH - fs * (row ? 3.4 : 6.3), x = PW * xf, v = present ? clamp(Lp[idx].v, 0, 1) : 0;
    const tw = Math.max(name.length, 8) * fs * 0.36 + 4;
    const cx = clamp(x, tw, PW - tw);
    txt(g, `[ ${v >= 0.995 ? "1.0" : v.toFixed(2)} ]`, cx, y, "center", c, fs);
    txt(g, name, cx, y + lh, "center", c, fs);
  }
}


function renderLive(now){
  const firstFrame=!imgData;
  grab(now);drawTop(now);drawBottom(now);
  if(firstFrame)movies.sync();
  movies.frame();
}
function tick(now){
  if(!active)return;
  if(pose&&video.readyState>=2&&video.currentTime!==lastVT){
    lastVT=video.currentTime;
    try{
      renderLive(now);
    }catch(error){
      console.error(error);
      stopCamera('Se interrumpió el procesamiento. Vuelve a activar la cámara.');
      return;
    }
  }
  frameId=requestAnimationFrame(tick);
}
function clearTracking(){
  film?.resetTracking();
  for(const f of filt){f.x.reset();f.y.reset();f.z.reset()}
  for(const p of lm)p.v=0;
  mask?.fill(0);smFace=faceData=handData=null;
  present=false;lastSeen=0;lastVT=-1;fpsT=performance.now();fpsCount=0;
}
function togglePanel(open){
  $('panel').hidden=!open;
  $('panel').dataset.preview=String(!active);
  updateFocus();
  $('adjust').setAttribute('aria-expanded',String(open&&!active));
  $('gear').setAttribute('aria-expanded',String(open));
}
function release(){
  stream?.getTracks().forEach(t=>t.stop());
  video.srcObject=null;stream=null;
}
function stopCamera(msg){
  movies.stop();
  active=false;starting=false;epoch++;
  cancelAnimationFrame(frameId);
  release();clearTracking();togglePanel(false);
  $('gear').hidden=$('stage').hidden=true;
  $('intro').hidden=false;
  movies.moveBar();
  startBtn.disabled=movies.busy;statusEl.textContent=msg||'Cámara apagada.';
  preview();
}
// ---------------------------------------------------------------- Interfaz
const chipEls = [...document.querySelectorAll(".chip")];
function refreshChips() { for(const c of chipEls){c.classList.toggle("on",!!cfg[c.dataset.fx]);c.setAttribute("aria-pressed",String(!!cfg[c.dataset.fx]))} }
function applyPreset(i) { Object.assign(cfg, Object.fromEntries(Object.entries(PRESETS[i]).map(([k, v]) => [k, !!v]))); refreshChips(); }
setInterval(() => { if (active && cfg.auto) { presetIdx = (presetIdx + 1) % PRESETS.length; applyPreset(presetIdx); } }, 3800);

for (const c of chipEls) c.addEventListener("click", () => {
  const k = c.dataset.fx;
  cfg[k] = !cfg[k];
  if(k==="fit"){clearTracking();computeCrop()}
  if (k === "auto") { if (cfg.auto) applyPreset(presetIdx); }
  else if (["blur", "points", "boxes", "glitch", "cmap", "edges", "base"].includes(k)) cfg.auto = false;
  refreshChips();preview();
});
$("palette").addEventListener("change", e=>{opt.pal=e.target.value;preview()});
for(const key of ['bone','organGain','fxGain','tissue','pix']){
  const slider=$(key);
  slider.addEventListener('input',()=>{
    const v=Number(slider.value);
    opt[key]=key==='pix'?v:key==='tissue'?1-v/100:v/100;
    $(key+'Value').textContent=String(v)+(key==='pix'?'':'%');
    if(key==='bone'||key==='organGain'){
      const layer=key==='bone'?'bones':'organs';
      if((active||!view.focus)&&!cfg[layer]){cfg[layer]=true;refreshChips()}
    }
    preview();
  });
}
$('adjust').onclick=()=>togglePanel($('panel').hidden);
$('gear').onclick=()=>togglePanel($('panel').hidden);
$('close').onclick=()=>togglePanel(false);
$('stop').onclick=()=>stopCamera();
$('stage').onclick=()=>togglePanel(false);
window.addEventListener('keydown',e=>{if(e.key==='Escape')togglePanel(false)});
$('flip').onclick=async()=>{
  const previous=facing,session=epoch;
  $('flip').disabled=true;facing=previous==='user'?'environment':'user';
  try{await startCamera()}
  catch{
    facing=previous;
    if(active)try{await startCamera()}catch{stopCamera('No se pudo cambiar de cámara.')}
  }finally{
    if(!active||session!==epoch)release();
    clearTracking();$('flip').disabled=false;
  }
};
if (!document.documentElement.requestFullscreen) $("full").hidden = true;
$("full").addEventListener("click", () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); });
$("shot").addEventListener("click", () => {
  const horiz = matchMedia("(min-aspect-ratio: 23/20)").matches;
  const [oc, og] = mk(horiz ? topC.width * 2 : topC.width, horiz ? topC.height : topC.height * 2);
  og.drawImage(topC, 0, 0); og.drawImage(botC, horiz ? topC.width : 0, horiz ? 0 : topC.height);
  oc.toBlob((b) => {
    if (!b) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "rayos-x.png";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, "image/png");
});


const startBtn=$('start'),statusEl=$('status'),atlas=$('atlas'),modelState=$('modelState');
let view={...HOME},drag,requested=false,loadFilm;
const regionButtons=[...document.querySelectorAll('[data-view]')];
function drawModelFrame(){
  const {width,height}=recordingSize;
  if(atlas.width!==width||atlas.height!==height){atlas.width=width;atlas.height=height}
  film.draw(atlas,renderOptions(),{...view,margin:0,top:0});
}
function preview(){
  if(requested||!film||active)return;
  requested=true;
  requestAnimationFrame(()=>{
    requested=false;
    if(active)return;
    if(recordingSize){
      drawModelFrame();movies.frame();return;
    }
    const box=atlas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1);
    const w=Math.round(box.width*dpr),h=Math.round(box.height*dpr);
    if(!w||!h)return;
    if(atlas.width!==w||atlas.height!==h){atlas.width=w;atlas.height=h}
    const margin=(document.querySelector('.choices').offsetHeight+28)*dpr;
    film.draw(atlas,renderOptions(),
      {...view,margin:Math.min(h*.32,margin),top:Math.min(h*.12,32*dpr)});
  });
}
function updateFocus(){
  const isolated=!active&&!!view.focus;
  $('panel').dataset.focus=String(isolated);
  $('defaultPalette').textContent=isolated?'Color natural':'Radiografía';
}
function choose(key){
  const target=views[key];
  view=target?{cx:target[0],cy:target[1],range:target[2],yaw:key==='hand'?0.22:0,pitch:key==='hand'?0.38:0,hand:key==='hand',cz:key==='hand'?37:0}:{...HOME};
  if(key==='brain')Object.assign(view,{focus:key,yaw:-1.03,pitch:.38,cz:-21});
  if(key==='organs')Object.assign(view,{focus:key,yaw:.18,pitch:.04,cz:-3});
  updateFocus();
  for(const b of regionButtons){
    b.classList.toggle('on',b.dataset.view===key);
    b.setAttribute('aria-pressed',String(b.dataset.view===key));
  }
  preview();
}
for(const b of regionButtons)b.onclick=()=>choose(b.dataset.view);
function zoom(factor){view.range=clamp(view.range*factor,95,2360);preview()}
$('plus').onclick=()=>zoom(.8);$('minus').onclick=()=>zoom(1.25);$('reset').onclick=()=>choose('');
atlas.onpointerdown=e=>{
  togglePanel(false);atlas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:view.yaw,pitch:view.pitch};
};
atlas.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  view.yaw=drag.yaw+(e.clientX-drag.x)*5/atlas.clientWidth;
  view.pitch=clamp(drag.pitch+(e.clientY-drag.y)*3/atlas.clientHeight,-1.45,1.45);
  preview();
};
atlas.onlostpointercapture=()=>{drag=null};
atlas.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY*.002,-.3,.3)))};
atlas.onkeydown=e=>{
  if(e.key==='ArrowLeft')view.yaw-=.15;
  else if(e.key==='ArrowRight')view.yaw+=.15;
  else if(e.key==='ArrowUp')zoom(.85);
  else if(e.key==='ArrowDown')zoom(1.18);
  else return;
  e.preventDefault();preview();
};
function init(){
  if(!loadFilm){
    modelState.textContent='Cargando modelo 3D…';
    loadFilm=makeFilm().then(f=>{
      film=f;movies.sync();modelState.textContent='3D · Arrastra para girar';preview();return film;
    }).catch(e=>{loadFilm=null;modelState.textContent='Error de carga · Reintentar';console.error(e);throw e});
  }
  return loadFilm;
}
atlas.addEventListener('click',()=>{if(!film)init().catch(()=>{})});
let resizeT=0;
addEventListener('resize',()=>{clearTimeout(resizeT);resizeT=setTimeout(()=>{if(!active)preview();else if(recordingSize)computeCrop();else layout()},110)});
video.addEventListener('resize',()=>{if(active&&video.videoWidth)computeCrop()});
addEventListener('pagehide',()=>{if(active||starting)stopCamera()});
startBtn.onclick=async()=>{
  if(starting||active||movies.busy)return;
  const session=++epoch;starting=true;startBtn.disabled=true;movies.sync();
  try{
    statusEl.textContent='Pidiendo acceso a la cámara…';
    await startCamera();
    if(session!==epoch){release();return}
    statusEl.textContent='Preparando el modelo 3D y el seguimiento…';
    await init();
    if(!pose)await loadModel();
    if(session!==epoch){release();return}
    active=true;starting=false;
    $('intro').hidden=true;$('gear').hidden=$('stage').hidden=false;
    refreshChips();layout();clearTracking();togglePanel(false);movies.moveBar();
    frameId=requestAnimationFrame(tick);
    loadDetails().catch(console.warn);
  }catch(e){
    console.error(e);
    const msg=e.name==='NotAllowedError'?'Permite el acceso a la cámara en el navegador.':
      e.name==='NotFoundError'?'No se encontró una cámara. Puedes explorar el modelo 3D.':
      'No se pudo iniciar la cámara o el seguimiento. Comprueba la conexión e inténtalo de nuevo.';
    stopCamera(msg);
  }
};
const movies=setupRecording({
  cameraOn:()=>active,
  ready:()=>!starting&&!!film&&(!active||!!imgData),
  closePanel:()=>togglePanel(false),
  onBusy:busy=>{startBtn.disabled=busy||starting},
  onLock(size){
    if(recordingSize===size)return;
    recordingSize=size;
    if(active){
      layout();clearTracking();
      if(size)renderLive(performance.now());
    }else{
      atlas.classList.toggle('recording',!!size);
      if(size)drawModelFrame();
      else preview();
    }
  },
  draw(ctx,size,isCamera){
    if(isCamera)composeCamera(ctx,topC,botC,size);
    else ctx.drawImage(atlas,0,0);
  }
});
refreshChips();
const openRegion=()=>choose(({'#cuerpo':'full','#cerebro':'brain','#organos':'organs'})[location.hash]||'');
openRegion();
addEventListener('hashchange',openRegion);
init().catch(()=>{statusEl.textContent='Toca el visor para volver a cargar el modelo.'});
