// El lienzo de salida permanece fijo durante la toma, aunque gire la pantalla.
const $ = id => document.getElementById(id);
const timecode = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

export function videoSize(choice, portrait) {
  const vertical = choice === 'vertical' || (choice === 'auto' && portrait);
  return { vertical, width: vertical ? 720 : 1280, height: vertical ? 1280 : 720 };
}

export function composeCamera(ctx, a, b, size) {
  const { width, height, vertical } = size;
  const w = vertical ? width : width / 2;
  const h = vertical ? height / 2 : height;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  function panel(canvas, x, y) {
    if (!canvas.width || !canvas.height) return;
    const scale = Math.min(w / canvas.width, h / canvas.height);
    const dw = canvas.width * scale, dh = canvas.height * scale;
    ctx.drawImage(canvas, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  panel(a, 0, 0);
  panel(b, vertical ? 0 : w, vertical ? h : 0);
}

function startEncoder(stream, onChunk, onStop, onError) {
  const audio = stream.getAudioTracks().length > 0;
  const formats = [
    'video/mp4;codecs=avc1.42E01F' + (audio ? ',mp4a.40.2' : ''),
    'video/mp4', 'video/webm;codecs=vp8' + (audio ? ',opus' : ''),
    'video/webm;codecs=vp9' + (audio ? ',opus' : ''), 'video/webm', ''
  ];
  for (const mimeType of formats) {
    try {
      if (mimeType && MediaRecorder.isTypeSupported && !MediaRecorder.isTypeSupported(mimeType)) continue;
      const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 5000000 } : undefined);
      rec.ondataavailable = e => { if (e.data?.size) onChunk(e.data); };
      rec.onstop = () => onStop(rec.mimeType);
      rec.onerror = onError;
      rec.start(1000);
      return rec;
    } catch { /* Algunos equipos anuncian un códec pero no pueden iniciarlo. */ }
  }
  throw Error('Este navegador no pudo iniciar el codificador de video.');
}

export function setupRecording({ cameraOn, ready, draw, onLock, onBusy, closePanel }) {
  const bar = $('movieTools'), format = $('movieFormat'), mic = $('movieMic');
  const button = $('movieRecord'), label = $('movieLabel'), status = $('movieStatus');
  const last = $('lastClip'), dialog = $('clip'), video = $('clipVideo');
  const save = $('clipSave'), share = $('clipShare'), note = $('clipNote');
  const supported = typeof MediaRecorder === 'function' &&
    typeof document.createElement('canvas').captureStream === 'function';
  let current = null, saved = null, withSound = false, pending = null;
  let messageTimer;
  const size = () => videoSize(format.value, matchMedia('(orientation: portrait)').matches);

  function message(text) {
    clearTimeout(messageTimer);
    status.textContent = text;
    status.hidden = !text;
    if (text) messageTimer = setTimeout(() => { status.hidden = true; }, 8000);
  }
  function sync() {
    const busy = !!current;
    onBusy(busy);
    button.disabled = !supported || (busy && current.stopping) || (!busy && !ready());
    format.disabled = busy;
    mic.disabled = busy || !navigator.mediaDevices?.getUserMedia;
    mic.setAttribute('aria-pressed', String(withSound));
    mic.title = withSound ? 'Apagar micrófono' : 'Activar micrófono';
    mic.setAttribute('aria-label', mic.title);
    last.hidden = !saved || busy;
    bar.dataset.recording = String(busy);
    if (!busy) label.textContent = cameraOn() ? 'Grabar' : 'Grabar modelo';
    if (!supported) {
      status.hidden = false;
      status.textContent = 'Este navegador no permite grabar. Prueba con Safari, Chrome o Edge actualizado.';
    }
  }
  function moveBar() {
    const live = cameraOn();
    $('liveTools').hidden = !live;
    (live ? $('liveTools') : $('modelTools')).append(bar);
    sync();
  }
  function openClip() {
    if (!saved || dialog.open) return;
    closePanel();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
  function showResult(s, type) {
    const base = (s.chunks[0].type || type || '').split(';')[0].toLowerCase();
    if (!['video/mp4','video/webm'].includes(base)) {
      message('El navegador no indicó un formato de video compatible.');
      return;
    }
    const ext = base === 'video/mp4' ? 'mp4' : 'webm';
    const direction = s.size.vertical ? 'vertical' : 'horizontal';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const name = 'Rayos-X-' + direction + '-' + stamp + '.' + ext;
    const blob = new Blob(s.chunks, { type: base });
    const old = saved;
    saved = { blob, name, url: URL.createObjectURL(blob) };
    video.pause();
    video.src = saved.url;
    video.load();
    save.href = saved.url;
    save.download = name;
    save.textContent = 'Descargar ' + ext.toUpperCase();
    if (old) URL.revokeObjectURL(old.url);
    $('clipInfo').textContent = (s.size.vertical ? 'Vertical' : 'Horizontal') + ' · ' +
      s.size.width + ' × ' + s.size.height + ' · ' + timecode(s.seconds) +
      (s.sound ? ' · Con audio' : ' · Sin audio');
    share.hidden = true;
    try {
      if (navigator.share && navigator.canShare && typeof File === 'function') {
        saved.file = new File([blob], name, { type: base });
        share.hidden = !navigator.canShare({files: [saved.file]});
      }
    } catch { /* La descarga funciona sin el menú de compartir. */ }
    note.textContent = s.failed ? 'La grabación se interrumpió. Revisa el fragmento antes de guardarlo.' :
      'Guarda este video antes de salir o grabar otro.';
    if (document.hidden) pending = saved;
    else openClip();
  }
  function release(s) {
    clearInterval(s.timer);
    clearTimeout(s.watchdog);
    const tracks = new Set([...(s.stream?.getTracks() || []), ...(s.mic?.getTracks() || [])]);
    for (const track of tracks) track.stop();
    s.canvas.width = s.canvas.height = 1;
    if (current !== s) return;
    current = null;
    onLock(null);
    sync();
  }
  function finish(s, type) {
    if (s !== current) return;
    if (!s.stopping) s.seconds = Math.round((performance.now() - s.started) / 1000);
    release(s);
    try {
      if (s.chunks.length) showResult(s, type);
      else message('No se recibió video. Intenta una toma un poco más larga.');
    } catch {
      message('No se pudo preparar la grabación. Intenta una toma más corta.');
    } finally {
      s.chunks.length = 0;
      sync();
    }
  }
  function stop() {
    const s = current;
    if (!s || s.stopping) return;
    if (!s.rec) { release(s); return; }
    s.stopping = true;
    s.seconds = Math.max(0, Math.round((performance.now() - s.started) / 1000));
    label.textContent = 'Preparando…';
    clearInterval(s.timer);
    sync();
    s.watchdog = setTimeout(() => { s.failed = true; finish(s, s.rec.mimeType); }, 12000);
    try {
      if (s.rec.state !== 'inactive') s.rec.stop();
    } catch { s.failed = true; finish(s, s.rec.mimeType); }
    // Suelta el micrófono en cuanto se detiene la toma.
    s.mic?.getTracks().forEach(track => track.stop());
  }
  function frame() {
    const s = current;
    if (!s?.rec || s.stopping || s.rec.state !== 'recording') return;
    try {
      const now = performance.now();
      if (now - s.drawn < 32) return;
      draw(s.ctx, s.size, s.camera);
      s.drawn = now;
    } catch { s.failed = true; stop(); }
  }
  async function start() {
    if (!supported || !ready() || current) return;
    closePanel();
    message('');
    const canvas = document.createElement('canvas');
    const s = current = { camera: cameraOn(), size: size(), sound: withSound, chunks: [],
      canvas, ctx: null, rec: null, drawn: -Infinity, seconds: 0, started: performance.now() };
    canvas.width = s.size.width;
    canvas.height = s.size.height;
    label.textContent = s.sound ? 'Cancelar' : 'Iniciando…';
    sync();
    try {
      if (s.sound) {
        try { s.mic = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
        catch {
          if (current !== s) return;
          withSound = false;
          throw Error('Sin acceso al micrófono. Vuelve a pulsar Grabar para hacerlo sin audio.');
        }
        if (current !== s) { s.mic.getTracks().forEach(track => track.stop()); return; }
      }
      onLock(s.size);
      s.ctx = canvas.getContext('2d', { alpha: false });
      draw(s.ctx, s.size, s.camera);
      s.stream = canvas.captureStream(30);
      if (!s.stream.getVideoTracks().length) throw Error('No se pudo capturar el video.');
      s.mic?.getAudioTracks().forEach(track => s.stream.addTrack(track));
      s.rec = startEncoder(s.stream, chunk => s.chunks.push(chunk),
        type => finish(s, type), () => { if (s === current) { s.failed = true; stop(); } });
      s.started = performance.now();
      label.textContent = 'Detener 0:00';
      frame();
      if (s.stopping) return;
      // El visor puede estar quieto. Repite el último fotograma para conservar la duración.
      s.timer = setInterval(() => {
        if (current !== s || s.stopping) return;
        const now = performance.now();
        const seconds = Math.floor((now - s.started) / 1000);
        if (seconds !== s.seconds) {
          s.seconds = seconds;
          label.textContent = 'Detener ' + timecode(seconds);
        }
        if (now - s.drawn >= 135) frame();
      }, 150);
    } catch (error) {
      if (current !== s) return;
      if (s.rec) { s.failed = true; stop(); }
      else {
        release(s);
        message(error.message || 'No se pudo iniciar la grabación.');
      }
    }
  }
  button.onclick = () => current ? stop() : start();
  mic.onclick = () => { if (!current) { withSound = !withSound; sync(); } };
  last.onclick = openClip;
  $('clipClose').onclick = () => {
    video.pause();
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  dialog.addEventListener('close', () => video.pause());
  share.onclick = async () => {
    if (!saved?.file) return;
    try { await navigator.share({ files: [saved.file] }); }
    catch (e) { if (e.name !== 'AbortError') note.textContent = 'No fue posible compartir el video. Usa Descargar.'; }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (pending) { pending = null; openClip(); }
  });
  window.addEventListener('pagehide', stop);
  moveBar();
  return { frame, stop, sync, moveBar, get busy() { return !!current; } };
}
