import * as T from './node_modules/three/build/three.webgpu.js';
import { wgslFn, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, positionWorld,
         normalWorld, vec4 } from './node_modules/three/build/three.tsl.js';
import { primitives } from '../../dist/fields.js';

const params = new URLSearchParams(location.search);
const mode = params.get('mode') === 'mesh' ? 'mesh' : 'field';
const fixed = params.has('pose') ? Number(params.get('pose')) : null;
const width = Math.min(3840, Math.max(160, Math.round(Number(params.get('w')) || 960)));
const height = Math.round(width * 0.625);
for (const id of ['mesh', 'field']) {
  document.querySelector('#' + id).href = '?mode=' + id + '&w=' + width + (fixed == null ? '' : '&pose=' + fixed);
}
const metrics = document.querySelector('#metrics');
const renderer = new T.WebGPURenderer({ canvas: document.querySelector('canvas'), antialias: false });
await renderer.init();
if (renderer.coordinateSystem !== T.WebGPUCoordinateSystem) {
  throw new Error('Native WGSL requires a WebGPU backend. WebGL fallback is unsupported.');
}
renderer.setSize(width, height, false);
const timer = new T.GPUTimer(renderer);
const scene = new T.Scene();
scene.background = new T.Color(0x161e2b);
const camera = new T.PerspectiveCamera(36, width / height, 0.1, 30);

// Both paths use the same world-space normal shader and the same camera.
const shade = wgslFn(`
fn paintRing(n: vec3f) -> vec3f {
  let key = max(0., dot(n, normalize(vec3f(-0.6, 1., 0.4))));
  let edge = max(0., dot(n, normalize(vec3f(0.5, 0.5, -1.))));
  return vec3f(0.03, 0.52, 0.6) * (0.12 + key) + vec3f(0.5) * pow(edge, 5.);
}`);
const material = new T.NodeMaterial();
let geometry;
if (mode === 'mesh') {
  geometry = new T.TorusGeometry(1, .32, 64, 192);
  geometry.rotateX(Math.PI / 2);
  material.fragmentNode = vec4(shade(normalWorld), 1);
} else {
  // Proxy front faces give a tight ray start. Camera stays outside the proxy.
  geometry = new T.BoxGeometry(2.7, .7, 2.7);
  const sample = wgslFn(`
fn rayRing(start: vec3f, eye: vec3f, view: mat4x4f, proj: mat4x4f) -> vec4f {
  let dir = normalize(start - eye);
  var p = start;
  for (var i = 0; i < 80; i++) {
    let d = sdTorus(p, 1., .32);
    if (d < .0002) {
      let n = normalize(p - normalize(vec3f(p.x, 0., p.z)));
      let clip = proj * view * vec4f(p, 1.);
      return vec4f(n, clip.z / clip.w);
    }
    p += dir * d;
    if (abs(p.y) > .351 || dot(p,p) > 4.) { break; }
  }
  discard;
  return vec4f(0.);
}
${primitives}`);
  const hit = sample(positionWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix).toVar();
  material.depthNode = hit.w;
  material.fragmentNode = vec4(shade(hit.xyz), 1);
}
scene.add(new T.Mesh(geometry, material));

const beads = new T.InstancedMesh(new T.SphereGeometry(.14, 32, 20),
  new T.MeshStandardMaterial({ color: 0xff8736, metalness: .36, roughness: .24 }), 24);
const matrix = new T.Matrix4();
for (let i = 0; i < beads.count; ++i) {
  const a = i * Math.PI * 2 / beads.count;
  const r = 1 + .42 * Math.cos(3 * a);
  beads.setMatrixAt(i, matrix.makeTranslation(r * Math.cos(a), .35 * Math.sin(3 * a), r * Math.sin(a)));
}
scene.add(beads, new T.HemisphereLight(0xffffff, 0x535568, 1.5));
const light = new T.DirectionalLight(0xffffff, 3);
light.position.set(-3, 4, 3);
scene.add(light);

const intervals = [], submissions = [], gpu = [];
const push = (values, ms) => { values.push(ms); if (values.length > 180) values.shift(); };
function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const p = q => sorted[Math.ceil(sorted.length * q) - 1]?.toFixed(2) ?? '—';
  return p(.5) + ' / ' + p(.95) + ' ms (' + values.length + ')';
}
let last = null, frame = 0, pending = 0;
document.addEventListener('visibilitychange', () => { last = null; });
renderer.setAnimationLoop(now => {
  const t = fixed ?? now * .001;
  const measure = ++frame > 30;
  if (measure && last != null) push(intervals, now - last);
  last = now;
  const timed = measure && pending < 4;
  const start = performance.now();
  beads.rotation.y = t * .7;
  camera.position.set(3.6 * Math.sin(.32 * t), 2.3 + .8 * Math.sin(t), 3.6 * Math.cos(.32 * t));
  camera.lookAt(0, 0, 0);
  if (timed) timer.begin();
  renderer.render(scene, camera);
  if (measure) push(submissions, performance.now() - start);
  if (timed) {
    pending++;
    timer.end().then(result => {
      if (result) push(gpu, result.delta);
    }).finally(() => pending--);
  }
  if (frame % 10 === 1) {
    metrics.textContent = [
      'Three r' + T.REVISION + ' • ' + mode + ' • ' + width + ' × ' + height + ' • WebGPU',
      'p50 / p95 (samples) • 60 Hz budget 16.67 ms',
      'Frame interval     ' + stats(intervals),
      'CPU update+submit  ' + stats(submissions),
      'GPU passes         ' + stats(gpu),
    ].join('\n');
  }
});
