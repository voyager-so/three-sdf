import { sliceGuide, position } from './player/slice.js';
import { saveModel } from './player/save-model.js';
import { playbackPacing } from './player/pacing.js';
import { measurement as queueReport, clearReport, offerReport } from './player/measurement.js';
import { createRenderer, measureFrames } from '../dist/index.js';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const sample = $('sample-cut');
const photo = $('photo');
const links = [...document.querySelectorAll('nav a')];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
let picking, press;
const guide = sliceGuide(canvas, $('guide'), $('gesture'), $('hint'), cancelPick);
let exporting, conversion, compilation, measurement, refine = false, refining = false;
let renderer, draw, opening = false, generation = 0, inFlight = 0;
let seconds = 0, playing = true, dirty = true, lastTick = 0;
let yaw = 0, pitch = 0, zoom = 1;
let pacing, maxWidth = 1280;
const adaptive = () => $('quality').value.startsWith('auto');

function notice(message = '') {
  $('notice').hidden = !message;
  $('notice').textContent = message;
}
function cancelExport() {
  exporting?.abort();
  exporting = undefined;
  $('save').textContent = 'Export STL';
  $('saved').textContent = '';
  $('detail').disabled = false;
}
$('save').onclick = async () => {
  if (exporting) return cancelExport();
  if (!draw?.snapshot || measurement || opening || conversion || picking) return;
  play(false);
  const run = exporting = new AbortController();
  $('save').textContent = 'Cancel';
  $('detail').disabled = true;
  $('saved').textContent = 'Preparing mesh…';
  try {
    const [resolution, method] = $('detail').value.split('-');
    const faces = await saveModel(renderer.device, draw.snapshot(seconds, values),
      { resolution: Number(resolution), method, signal: run.signal });
    if (exporting === run) $('saved').textContent = faces.toLocaleString() + ' triangles' +
      (faces > 50000 ? ' · Above the gallery import limit' : '');
  } catch (error) {
    if (exporting === run) $('saved').textContent = error.message;
  } finally {
    if (exporting === run) {
      exporting = undefined;
      $('save').textContent = 'Export STL';
      $('detail').disabled = false;
    }
  }
};
let openingFrame, imported;
function beginOpening(local = false) {
  imported = local;
  openingFrame = undefined;
  clearReport($('report'));
  opening = true;
  $('save').disabled = photo.disabled = $('measure').disabled = $('open').disabled = true;
  notice('Rendering first frame…');
}
function cancelLoading() {
  cancelPhoto();
  compilation?.abort();
  compilation = undefined;
  conversion?.abort();
  conversion = undefined;
  photo.disabled = $('measure').disabled = true;
}
function fail(error) {
  sample.hidden = true;
  clearReport($('report'));
  cancelLoading();
  cancelExport();
  measurement?.abort();
  draw?.dispose();
  draw = null;
  opening = false;
  generation++;
  notice(error.message || String(error));
  console.error(error);
}
function clearStats() {
  pacing = playbackPacing($('quality').value, pacing?.width, playing);
  $('rate').textContent = '— fps';
  $('interval').textContent = '— ms';
}
function reset() {
  cancelPick();
  yaw = pitch = 0;
  zoom = 1;
  dirty = true;
}
function cancelPick() {
  cancelPhoto();
  press = null;
  guide.reset();
  if (!picking) return;
  // The scene owns the edit. Discarding only its UI response is too late.
  draw?.actions?.cancelPick?.();
  picking = undefined;
  updateSample();
  // A paused pick may have submitted a reduced-resolution interaction frame.
  dirty = true;
}
function play(value) {
  cancelPick();
  playing = value;
  lastTick = 0;
  clearStats();
  dirty = true;
  const label = playing ? 'Pause' : 'Play';
  $('play').setAttribute('aria-label', label);
  $('play').title = label + ' (Space)';
  $('play').querySelector('path').setAttribute('d',
    playing ? 'M5 3h3.5v14H5zm6.5 0H15v14h-3.5z' : 'M5 2l12 8-12 8Z');
}
function timeline() {
  $('scrub').value = seconds;
  $('time').textContent = seconds.toFixed(2);
  $('scrub').style.setProperty('--done', (seconds / Number($('scrub').max)) * 100 + '%');
}
const compile = (scene, signal) => scene.compileModel
  ? scene.compileModel(renderer, { signal }) : renderer.compile(scene, { signal });
let values = [];
function updateSample() {
  photo.disabled = $('measure').disabled || !!(picking || measurement);
  if (sample.hidden) return;
  const cut = draw?.actions?.sampleCut;
  sample.disabled = opening || !!picking || !cut;
  sample.lastElementChild.textContent = picking ? 'Aiming…' : cut?.description ?? 'Clear to try again';
}
function showControls(controls = [], actions, openModel) {
  values = controls.map(control => control.value);
  guide.show(!!actions?.slice);
  sample.hidden = !actions?.sampleCut;
  if (!sample.hidden) {
    sample.disabled = true;
    sample.firstElementChild.textContent = actions.sampleCut.label;
    sample.lastElementChild.textContent = actions.sampleCut.description;
  }
  $('edits').hidden = !actions;
  for (const button of $('edits').querySelectorAll('[data-action]')) button.hidden = !actions?.[button.dataset.action];
  if (actions) $('hint').textContent = actions.hint ?? (actions.count === undefined
    ? 'Tap to drill · Drag to orbit' : 'Tap a foreground tower to drill · Drag to orbit');
  $('export').hidden = $('models').hidden = !openModel;
  $('model').onchange = async () => {
    const file = $('model').files[0];
    $('model').value = '';
    if (!file || !openModel || opening) return;
    const request = ++generation;
    cancelExport();
    conversion?.abort();
    conversion = new AbortController();
    photo.disabled = $('measure').disabled = true;
    measurement?.abort();
    play(false);
    notice('Converting triangles…');
    try {
      const next = await openModel(file, {
        signal: conversion.signal,
        onProgress: f => {
          if (request === generation) notice('Converting triangles · ' + Math.round(f * 100) + '%');
        }
      });
      if (request !== generation) return;
      const compiled = await compile(next, conversion.signal);
      if (request !== generation) { compiled.dispose(); return; }
      draw.dispose();
      draw = compiled;
      beginOpening(true);
      $('title').textContent = next.title;
      showControls(compiled.controls ?? next.controls, compiled.actions, openModel);
      seconds = 0;
      timeline();
      reset();
    } catch (error) {
      if (request === generation) $('hint').textContent = error.message;
    } finally {
      if (request === generation) {
        conversion = undefined;
        if (!opening) { photo.disabled = $('measure').disabled = false; notice(); }
      }
    }
  };
  const panel = $('controls');
  panel.replaceChildren(...controls.map(({ label, min, max, value }, i) => {
    const row = document.createElement('label');
    const range = document.createElement('input');
    const output = document.createElement('output');
    Object.assign(range, { type: 'range', min, max, step: 'any', value });
    range.setAttribute('aria-label', label);
    range.oninput = () => {
      cancelPick();
      values[i] = range.valueAsNumber;
      output.value = values[i].toFixed(2);
      range.style.setProperty('--done', (values[i] - min) / (max - min) * 100 + '%');
      dirty = true;
    };
    range.oninput();
    row.append(label, range, output);
    return row;
  }));
}
async function load() {
  clearReport($('report'));
  cancelLoading();
  cancelExport();
  guide.show(false);
  const active = links.find(a => a.hash === location.hash) || links[0];
  for (const a of links) {
    if (a === active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const nav = active.parentElement;
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  const file = './' + active.hash.slice(1) + '.js';
  $('source').href = new URL(file, import.meta.url);
  if (!renderer) return;
  const request = ++generation;
  measurement?.abort();
  draw?.dispose();
  draw = null;
  opening = false;
  sample.hidden = $('export').hidden = $('models').hidden = $('edits').hidden = true;
  $('hint').textContent = 'Drag to orbit · Scroll or pinch to zoom';
  notice('Compiling ' + active.textContent + '…');
  clearStats();
  try {
    const { default: scene, openModel } = await import(file);
    if (request !== generation) return;
    $('title').textContent = scene.title;
    document.title = scene.title + ' · three-sdf';
    $('scrub').max = scene.duration;
    $('duration').textContent = scene.duration.toFixed(2) + 's';
    seconds = 0;
    timeline();
    compilation = new AbortController();
    const compiled = scene.mount ? await scene.mount(renderer.device) : await compile(scene, compilation.signal);
    if (request !== generation) { compiled.dispose(); return; }
    compilation = undefined;
    showControls(compiled.controls ?? scene.controls, compiled.actions, openModel);
    refine = !!scene.lens && !compiled.canvas;
    refining = false;
    if (compiled.canvas) canvas.after(compiled.canvas);
    draw = compiled;
    pacing = undefined;
    reset();
    play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    beginOpening();
  } catch (error) {
    if (request === generation) fail(error);
  }
}

// Request a paused frame through the normal queue and refinement path.
// A new gesture before submission cancels the shot, so the saved image
// cannot silently move to another pose or scene.
let pendingPhoto = false;
function cancelPhoto() {
  if (!pendingPhoto) return;
  pendingPhoto = false;
  photo.removeAttribute('aria-busy');
}
photo.onclick = () => {
  if (!draw || opening || conversion || measurement || picking || fingers.size) return;
  // Reuse settled frames. An extra lens draw would change the sample count.
  if (!playing && !dirty && !refining && !draw.actions?.active) return savePhoto();
  play(false);
  pendingPhoto = true;
  photo.setAttribute('aria-busy', 'true');
};
async function savePhoto() {
  const shot = generation;
  const scene = links.find(a => a.hasAttribute('aria-current')).hash.slice(1);
  const name = scene + '-' + seconds.toFixed(3) + 's.png';
  cancelPhoto();
  // Hybrids present through their own canvas over the standalone surface.
  try {
    const surface = draw.canvas ?? canvas;
    const blob = await new Promise(resolve => surface.toBlob(resolve));
    if (!blob) throw Error('Could not encode PNG');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (error) {
    if (shot === generation) $('hint').textContent = error.message;
  }
}

function tick(now) {
  requestAnimationFrame(tick);
  if (measurement || !draw || document.hidden || (!playing && !dirty && !refining && !draw.actions?.active)) return;
  // Some drivers compile lazily on first submit. Present time zero
  // before advancing the clock or measuring steady-state cadence.
  if (opening && inFlight) return;
  const moving = !pendingPhoto && (playing || !!picking || !!draw.actions?.active);
  const busy = inFlight >= (moving ? 2 : 1);
  const clock = pacing;
  const width = clock.next(now, maxWidth, moving, dirty, busy);
  if (width === undefined) return;
  // Keep the timeline at the last submitted pose while waiting. A tap
  // freezes that pose even if its next frame was delayed by backpressure.
  if (playing && lastTick) seconds = (seconds + (now - lastTick) / 1000) % Number($('scrub').max);
  lastTick = now;
  if (canvas.width !== width || !$('size').textContent.startsWith(width + ' ')) {
    canvas.width = width;
    canvas.height = width * 5 / 8;
    $('size').textContent = width + ' × ' + canvas.height;
  }
  const submitted = performance.now(), request = generation;
  try {
    const accumulate = refine && !playing;
    const quality = adaptive() && playing ? 0 : 1;
    const n = draw(seconds, { width, values, yaw, pitch, zoom, accumulate, quality });
    refining = accumulate && n < 16;
    if (pendingPhoto && !refining) savePhoto();
    if (accumulate) $('rate').textContent = refining ? n + '/16 spp' : n + ' spp';
    // An impact can finish during draw. Restore the paused full-size view once.
    dirty = adaptive() && moving && !playing && !picking && !draw.actions?.active;
    timeline();
    const measure = playing && !opening;
    const interval = measure && clock.sample(now);
    if (interval) {
      $('rate').textContent = (1000 / interval).toFixed(1) + ' fps';
      $('interval').textContent = interval.toFixed(1) + ' ms';
    }
    // An import can draw its predecessor in the same generation.
    const submittedDraw = draw;
    inFlight++;
    renderer.device.queue.onSubmittedWorkDone().then(() => {
      if (request === generation && submittedDraw === draw) {
        if (opening) {
          openingFrame = {width, height: width*5/8, elapsedMs: performance.now() - submitted,
            quality: draw.canvas ? 'scene' : quality ? 'full' : 'fast'};
          opening = false;
          updateSample();
          $('save').disabled = photo.disabled = $('measure').disabled = $('open').disabled = false;
          lastTick = 0;
          // Exclude shader compilation and the first submission from pacing.
          clearStats();
          notice();
          return;
        }
        if (measure) clock.completed(performance.now() - submitted);
      }
    }, fail).finally(() => inFlight--);
  } catch (error) { fail(error); }
}

// Sample the same shot and camera path at a constant internal resolution.
$('measure').onclick = async () => {
  if (measurement) return measurement.abort();
  if (!draw || opening || exporting) return;
  cancelPick();
  clearReport($('report'));
  photo.disabled = true;
  const run = measurement = new AbortController();
  const scene = links.find(a => a.hasAttribute('aria-current')).hash.slice(1);
  const hybrid = !!draw.canvas, warmup = 6, frames = [];
  const fast = adaptive(), width = fast ? 640 : Number($('quality').value);
  const duration = Number($('scrub').max);
  const label = width + ' × ' + width*5/8 + (fast ? ' · Auto' : ' · Fixed');
  const view = {values:[...values], yaw, pitch, zoom, width, quality:fast ? 0 : 1};
  const report = text => { $('hint').textContent = text; };
  canvas.width = width;
  canvas.height = width*5/8;
  $('measure').textContent = 'Cancel';
  $('size').textContent = width + ' × ' + canvas.height;
  clearStats();
  report(label + ' · Warming up…');
  try {
    const summary = await measureFrames(renderer.device.queue, phase => draw(phase*duration, view), {
      signal:run.signal, warmup,
      progress:(i,n,elapsedMs) => {
        frames.push(elapsedMs);
        report(label + ' · ' + i + ' / ' + n);
      }
    });
    run.signal.throwIfAborted();
    const data = queueReport({scene, hybrid, imported, view, duration, adapter:renderer.device.adapterInfo,
      opening:openingFrame, summary, warmup, frames});
    offerReport($('report'), data);
    const {p50,p95,adapter} = data;
    report(label + ' · p50 ' + p50.toFixed(1) + ' ms · p95 ' + p95.toFixed(1) + ' ms' +
      (adapter.architecture ? ' · ' + adapter.architecture : '') +
      (adapter.isFallbackAdapter ? ' · Fallback' : ''));
  } catch (error) {
    if (!run.signal.aborted) fail(error);
    else if ($('hint').textContent.includes(' / ') || $('hint').textContent.includes('Warming')) report('Benchmark cancelled');
  } finally {
    $('measure').textContent = 'Benchmark';
    measurement = null;
    photo.disabled = $('measure').disabled || !!picking;
    lastTick = 0;
    dirty = true;
  }
};
document.addEventListener('input', () => measurement?.abort());
document.addEventListener('pointerdown', event => {
  if (measurement && event.target !== $('measure')) measurement.abort();
});
$('play').onclick = () => play(!playing);
$('reset').onclick = reset;
$('open').onclick = () => $('model').click();
$('restore').onclick = load;
$('scrub').oninput = () => {
  play(false);
  seconds = Number($('scrub').value);
  dirty = true;
  timeline();
};
$('quality').onchange = () => { cancelPhoto(); clearStats(); dirty = true; };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) measurement?.abort();
  lastTick = 0;
  clearStats();
});
document.addEventListener('keydown', event => {
  if (event.code === 'Escape') cancelPick();
  if (event.target.matches('input,select,button,a') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'Space') { event.preventDefault(); play(!playing); }
  if (event.code === 'KeyR') reset();
});

// A seek, orbit or benchmark can leave the scene one pose behind the UI.
// Update the camera and scripted history before editing, without drawing.
function prepareEdit() {
  if (dirty || measurement) draw.prepare?.(seconds, { values, yaw, pitch, zoom });
}
// A scene may return a preview time. Start its replay only when playing
// or after an explicit Replay request, preserving paused and reduced-motion use.
function preview(result, resume) {
  const run = !!result.replay && resume;
  seconds = run ? 0 : result.time;
  if (run || !result.replay) reset();
  play(run);
  $('hint').textContent = draw.actions.hint;
}
$('edits').onclick = event => {
  const action = event.target.dataset.action;
  if (!draw?.actions?.[action] || conversion) return;
  measurement?.abort();
  if (action === 'undo' || action === 'redo') prepareEdit();
  const result = draw.actions[action]();
  if (result?.time !== undefined) return preview(result, action === 'replay');
  if (draw.actions.count !== undefined) $('hint').textContent = action==='replay'
    ? guide.help() : 'Cuts · ' + draw.actions.count;
  if (action === 'replay') { seconds = 0; reset(); play(true); }
  else play(false);
  updateSample();
};
sample.onclick = () => {
  const cut = draw?.actions?.sampleCut;
  if (!cut || opening || picking || measurement || fingers.size) return;
  reset();
  seconds = 0;
  timeline();
  const radius = $('controls').querySelector('input');
  radius.value = cut.radius;
  radius.oninput();
  return pick({ ...cut, resume: false });
};
const fingers = new Map();
const tapSlop = 5;
canvas.onpointerup = async e => {
  if (!fingers.delete(e.pointerId)) return;
  const tap = press && press.pointerId === e.pointerId && distance([press,e]) < tapSlop;
  press = null;
  const stroke = guide.end(e, tapSlop);
  if ((!tap && !stroke) || !draw?.actions || measurement || conversion || picking) return;
  return pick(stroke ?? { from: position(canvas, e) });
};
async function pick({ from, to, resume = playing }) {
  const active = draw;
  prepareEdit();
  play(false);
  const request = picking = Symbol('pick');
  updateSample();
  try {
    const hit = to ? await active.actions.slice(from, to) : await active.actions.fire(...from);
    if (picking !== request || active !== draw) return;
    if (hit?.time !== undefined) return preview(hit, resume);
    if (hit === false) {
      $('hint').textContent = active.actions.full ? 'Cut limit reached · Undo or clear to continue' : active.actions.miss ?? 'Aim at a foreground tower';
      if (resume) play(true);
    } else if (active.actions.count !== undefined) {
      $('hint').textContent = 'Cuts · ' + active.actions.count;
    }
    dirty = true;
  } catch (error) {
    if (picking === request && active === draw) $('hint').textContent = error.message;
  } finally {
    if (picking === request) { picking = undefined; dirty = true; updateSample(); }
  }
}
const distance = ([a,b]) => Math.hypot(a.clientX-b.clientX, a.clientY-b.clientY);
canvas.onpointerdown = e => {
  // Consume no part of a second gesture while a readback is pending.
  // Otherwise an ignored slice can turn into an orbit on the first move.
  if (e.button !== 0 || picking || measurement) return;
  if (fingers.size) guide.reset();
  press = fingers.size ? null : e;
  if (press && draw?.actions?.slice && guide.wants(e)) {
    press = null;
    const resume = playing;
    play(false);
    guide.begin(e, resume);
  }
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, e);
};
canvas.onlostpointercapture = e => {
  fingers.delete(e.pointerId);
  guide.end(e, tapSlop);
  if (press?.pointerId === e.pointerId) press = null;
};
canvas.onpointermove = e => {
  const old = fingers.get(e.pointerId);
  if (!old) return;
  if (fingers.size === 1 && guide.move(e)) {
    fingers.set(e.pointerId, e);
    return;
  }
  if (press && draw?.actions && distance([press,e]) < tapSlop) return;
  if (press && distance([press,e]) >= tapSlop) press = null;
  cancelPick();
  const before = [...fingers.values()];
  fingers.set(e.pointerId, e);
  if (fingers.size === 1) {
    yaw -= (e.clientX - old.clientX) * .009;
    pitch = clamp(pitch + (e.clientY - old.clientY) * .007, -1.35, 1.35);
  } else {
    zoom = clamp(zoom * distance([...fingers.values()]) / Math.max(distance(before), 1), .45, 4);
  }
  dirty = true;
};
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  cancelPick();
  zoom = clamp(zoom * Math.exp(-e.deltaY * .0015), .45, 4);
  dirty = true;
}, { passive: false });
new ResizeObserver(([entry]) => {
  maxWidth = clamp(entry.contentRect.width * devicePixelRatio, 320, 1920);
  dirty = true;
}).observe(canvas);

try {
  if (!navigator.gpu) throw new Error('WebGPU is unavailable. Open this page on HTTPS or localhost in a WebGPU browser.');
  renderer = await createRenderer(canvas);
  renderer.device.lost.then(info => fail(Error(info.message || 'GPU device lost. Reload to resume.')));
  requestAnimationFrame(tick);
} catch (error) { fail(error); }
// Source browsing also works on devices without WebGPU.
window.addEventListener('hashchange', load);
await load();
