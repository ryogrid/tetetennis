// Bootstrap: renderer, scene, fixed-step loop. The MoonBit logic owns the
// game loop's brain; this layer builds the `host` object it drives via FFI and
// runs the requestAnimationFrame loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import * as logic from '../_build/js/release/build/logic/game/game.js';
import { buildLights } from './court.js';
import { createCameraRig } from './camera.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createRenderHost } from './render-host.js';
import { createMinimap } from './minimap.js';
import { createReplayBuffer } from './replay-buffer.js';
import { createQuality } from './quality.js';
import { registerPWA } from './pwa.js';

const DT = 1 / 240; // fixed physics step (mirrors the MoonBit DT)

const ASSIST_KEY = 'assistLevel';
const ASSIST_LEVELS = ['off', 'on'];
const HAND_KEY = 'playingHand';
const HANDS = ['right', 'left'];

registerPWA();

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

// Immersion / Presentation settings (the home for every immersion toggle),
// persisted in localStorage and surfaced by the in-game gear panel.
const IMM_KEY = 'immSettings';
const prefersReduced = window.matchMedia
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const IMM_DEFAULTS = {
  lightMood: 'day', crowd: 1, grunts: true, footsteps: true, haptics: true, replays: true,
  reducedMotion: false, captions: false, broadcast: false, postfx: false,
  detail: 'auto',
};
function loadImmSettings() {
  // reduced-motion defaults to the OS preference unless the user has chosen
  try {
    return { ...IMM_DEFAULTS, reducedMotion: !!prefersReduced,
      ...JSON.parse(localStorage.getItem(IMM_KEY) || '{}') };
  } catch { return { ...IMM_DEFAULTS, reducedMotion: !!prefersReduced }; }
}
const immSettings = loadImmSettings();

const scene = new THREE.Scene();
const lights = buildLights(scene, immSettings.lightMood); // { setMood }

const camera = new THREE.PerspectiveCamera(
  70, window.innerWidth / window.innerHeight, 0.1, 200,
);
camera.position.set(0, 1.62, 12.5);
camera.lookAt(0, 0.9, -6);

// --- optional post-processing (immersion 05 §5.7): restrained bloom for a TV
// look, behind a quality toggle (off by default; lazy-created on first enable). ---
let composer = null;
let postfxEnabled = false;
function ensureComposer() {
  if (composer) return;
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.35, // strength — restrained
    0.4,  // radius
    0.85, // threshold — only bright highlights bloom
  ));
  composer.setSize(window.innerWidth, window.innerHeight);
}
function renderScene() {
  if (postfxEnabled && composer) composer.render();
  else renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
});

const audio = createAudio();
const input = createInput(audio.initAudio);

let replaysEnabled = true; // instant replays on notable points (immersion 04 §4.1)
let reducedMotion = false; // accessibility: suppress cinematics (immersion 07 §7.4)
let captionsEnabled = false; // captions for audio-only events

// Apply (and persist) one immersion setting by routing it to the right system.
function applyImmSetting(key, val) {
  immSettings[key] = val;
  try { localStorage.setItem(IMM_KEY, JSON.stringify(immSettings)); } catch { /* ignore */ }
  switch (key) {
    case 'lightMood': lights.setMood(val); break;
    case 'crowd':
      audio.setCrowdLevel(val / 2);
      break;
    case 'grunts': audio.setGrunts(val); break;
    case 'footsteps': audio.setFootsteps(val); break;
    case 'haptics': input.setHaptics(val); break;
    case 'replays': replaysEnabled = val; break;
    case 'reducedMotion':
      reducedMotion = val;
      ui.setReducedMotion(val);
      render.setReducedMotion(val);
      break;
    case 'captions': captionsEnabled = val; break;
    case 'broadcast': cameraRig.setBroadcast(val); break;
    case 'detail': quality.setMode(val); break;
    case 'postfx': postfxEnabled = val; if (val) ensureComposer(); break;
  }
}
const ui = createUI({
  onVirtualKey: (c, d) => input.setVirtualKey(c, d),
  onMoveAxis: (x, z) => input.setMoveAxis(x, z),
  onSelectShot: (ctx, type) => (ctx === 'serve' ? input.setTouchServe(type) : input.setTouchStroke(type)),
  settings: immSettings,
  onSetting: applyImmSetting,
});
const render = createRenderHost(scene, audio);
const quality = createQuality(({ pixelRatio, crowd }) => {
  const ratio = Math.min(window.devicePixelRatio, pixelRatio);
  renderer.setPixelRatio(ratio);
  if (composer) composer.setPixelRatio(ratio);
  render.setCrowdDetail(crowd);
}, window.devicePixelRatio);
const cameraRig = createCameraRig(camera, render);
const minimap = createMinimap();

// --- instant replay (immersion 04 §4.1) + highlight reel (06 §6.8) ---
const replay = createReplayBuffer();
const highlights = []; // captured clips ranked by drama, for the end-of-match reel
let replayState = null;   // {clips,ci,t,wall,speed} while playing back
let pendingReplay = 0; // s until the point that just ended may be replayed; 0 = none
const REPLAY_DELAY = 0.8; // first let the ball reach the wall and the crowd react
const _rTarget = new THREE.Vector3();
const _rCam = new THREE.Vector3();
const replayBadge = document.createElement('div');
replayBadge.textContent = '● REPLAY';
replayBadge.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);'
  + 'z-index:55;display:none;color:#ff5a5a;font:700 16px sans-serif;letter-spacing:2px;'
  + 'text-shadow:0 1px 4px #000';
document.body.appendChild(replayBadge);

// --- replay export / share (immersion 07 §7.3) ---
const CLIP_FRAMES = 190; // ~3.2 s, the last 0.8 s of it after the point
const REEL_CLIPS = 3;
const isNotable = (h) => h.isBreak || h.isSet || h.isMatch || h.rallyLen >= 8;
let tapped = false; // the court was tapped (skips a replay)
renderer.domElement.addEventListener('pointerdown', () => { tapped = true; });
let mediaRecorder = null;
let recordedChunks = [];
const clipBtn = document.createElement('button');
clipBtn.textContent = '⤓ CLIP';
clipBtn.title = 'Save a highlight clip';
clipBtn.style.cssText = 'position:fixed;top:10px;right:56px;z-index:60;height:38px;'
  + 'padding:0 10px;border-radius:8px;background:rgba(18,18,26,.72);color:#cfe;'
  + 'border:1px solid rgba(255,255,255,.22);font:700 12px sans-serif;cursor:pointer';
clipBtn.onclick = () => exportReplay();
document.body.appendChild(clipBtn);
const clipMsg = document.createElement('div');
clipMsg.style.cssText = 'position:fixed;top:54px;right:10px;z-index:60;display:none;'
  + 'padding:6px 10px;border-radius:6px;background:rgba(18,18,26,.85);color:#dde;'
  + 'font:12px sans-serif';
document.body.appendChild(clipMsg);
let clipMsgTimer = null;
function flashClipMsg(text) {
  clipMsg.textContent = text;
  clipMsg.style.display = 'block';
  if (clipMsgTimer) clearTimeout(clipMsgTimer);
  clipMsgTimer = setTimeout(() => { clipMsg.style.display = 'none'; }, 2200);
}

// latest notable-point descriptor (consumed by replay / highlight features)
let lastHighlight = null;

const host = {
  render,
  audio,
  ui,
  camera: cameraRig,
  input,
  loadAssist() {
    try {
      const v = localStorage.getItem(ASSIST_KEY);
      return v && ASSIST_LEVELS.includes(v) ? v : '';
    } catch { return ''; }
  },
  saveAssist(level) {
    try {
      if (ASSIST_LEVELS.includes(level)) localStorage.setItem(ASSIST_KEY, level);
    } catch { /* localStorage unavailable */ }
  },
  loadHand() {
    try {
      const v = localStorage.getItem(HAND_KEY);
      return v && HANDS.includes(v) ? v : '';
    } catch { return ''; }
  },
  saveHand(hand) {
    try {
      if (HANDS.includes(hand)) localStorage.setItem(HAND_KEY, hand);
    } catch { /* localStorage unavailable */ }
  },
  // reset replay/highlight state when a fresh match starts
  onMatchStart() {
    highlights.length = 0;
    replay.clear();
    replayState = null;
    replayBadge.style.display = 'none';
  },
  // ---- presentation / drama signals (immersion 06 §6.0), fanned out ----
  onPointSituation(kind) {
    // the next point is being set up: too late for the replay of the last one
    if (pendingReplay > 0) { pendingReplay = 0; keepHighlight(); }
    ui.pointSituation(kind);
  },
  onTension(v) {
    audio.setTension(v);
    if (cameraRig.setTension) cameraRig.setTension(v);
  },
  onCrowdReact(kind) {
    render.crowdReact(kind);
    if (captionsEnabled) {
      ui.caption(kind === 'groan' ? '(crowd groans)'
        : kind === 'cheer' ? '(crowd cheers)' : '(crowd reacts)');
    }
  },
  onPointHighlight(winner, isBreak, isSet, isMatch, rallyLen) {
    lastHighlight = { winner, isBreak, isSet, isMatch, rallyLen };
    pendingReplay = REPLAY_DELAY;
  },
  // ball into a wall, `speed` m/s straight into it
  onWallHit(speed, x, y, z) {
    if (speed < 1) return;
    audio.sfxWall(speed, x, z);
    render.wallFx(x, y, z, speed);
    if (captionsEnabled && Math.abs(z) > 18) ui.caption('(ball hits the back wall)');
  },
  onSwing(side, type) {
    if (side === 0) ui.swung(type);
  },
  // the player's own stroke: pace (km/h) and quality (0..100)
  onContact(kmh, q) {
    input.haptic(q);
    if (!reducedMotion) cameraRig.kick(Math.min(1, kmh / 150) * (0.35 + 0.65 * (q / 100)));
  },
};

// apply saved immersion settings at boot, now that every target system exists
// (lightMood was already applied by buildLights)
for (const k of Object.keys(immSettings)) {
  if (k !== 'lightMood') applyImmSetting(k, immSettings[k]);
}

const seed = (Math.random() * 0x7fffffff) | 0;
logic.init(host, seed);
ui.setMenuTapHandler((action, a, b) => logic.menuCmd(action, a, b));

window.__host = host; // for debugging / e2e checks
window.__cam = camera;
window.__lights = lights; // lighting-mood controller (settings UI hooks this)

let last = performance.now();
let acc = 0;

// Keep a clip of a notable point for the end-of-match reel.
function keepHighlight() {
  if (!replaysEnabled || !lastHighlight || !isNotable(lastHighlight) || replay.frames() < 60) return;
  const h = lastHighlight;
  const rank = (h.isMatch ? 100 : h.isSet ? 80 : h.isBreak ? 50 : 0) + h.rallyLen;
  highlights.push({ clip: replay.snapshot(CLIP_FRAMES), rank });
  if (highlights.length > 16) highlights.shift();
}

// Begin playback if the point that just ended was notable. On the match-winning
// point this plays a multi-clip HIGHLIGHT REEL (top moments by drama); otherwise
// a single slow-motion replay of the last couple of seconds. Hard caps below
// guarantee it always ends and the sim resumes.
function maybeStartReplay() {
  if (!replaysEnabled || reducedMotion || !lastHighlight) return; // a11y: no auto cinematics
  const h = lastHighlight;
  if (!isNotable(h)) return;
  if (replay.frames() < 60) return; // not enough footage yet
  let clips;
  let badge = '● REPLAY';
  if (h.isMatch && highlights.length > 1) {
    // end-of-match reel: top moments by rank, oldest→newest for a narrative
    clips = highlights.slice().sort((a, b) => b.rank - a.rank).slice(0, REEL_CLIPS)
      .map((x) => x.clip).reverse();
    badge = '★ MATCH HIGHLIGHTS';
  } else {
    clips = [replay.snapshot(CLIP_FRAMES)];
  }
  if (!clips.length || !clips[0].length) return;
  replayState = { clips, ci: 0, t: 0, wall: 0, speed: 0.5 };
  render.setReplayMode(true);
  render.setHumanTransparent(false);
  replayBadge.textContent = `${badge} · tap or press a shot key to skip`;
  replayBadge.style.display = 'block';
}

function endReplay() {
  const cb = replayState && replayState.onEnd;
  replayState = null;
  render.setReplayMode(false);
  replayBadge.style.display = 'none';
  input.dropShots(); // what was pressed to skip is not a stroke
  if (cb) cb();
  else logic.replayShown(); // it was the pause after the point
}

// Record a highlight clip of the canvas during playback and offer it for
// download / share. Feature-detected; degrades silently where unsupported
// (MediaRecorder / captureStream are absent on parts of iOS Safari).
function exportReplay() {
  const canvas = renderer.domElement;
  if (!canvas.captureStream || typeof MediaRecorder === 'undefined') {
    flashClipMsg('Clip capture not supported here'); return;
  }
  if (replayState) return; // already playing something back
  let clips;
  if (highlights.length) {
    clips = highlights.slice().sort((a, b) => b.rank - a.rank).slice(0, REEL_CLIPS)
      .map((x) => x.clip).reverse();
  } else if (replay.frames() >= 60) {
    clips = [replay.snapshot(CLIP_FRAMES)];
  } else { flashClipMsg('No footage to save yet'); return; }
  recordedChunks = [];
  let mime = 'video/webm;codecs=vp9';
  if (!MediaRecorder.isTypeSupported || !MediaRecorder.isTypeSupported(mime)) mime = 'video/webm';
  try {
    const stream = canvas.captureStream(30);
    mediaRecorder = new MediaRecorder(stream, { mimeType: mime });
  } catch { flashClipMsg('Clip capture failed'); return; }
  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) recordedChunks.push(e.data); };
  mediaRecorder.onstop = finishClip;
  mediaRecorder.start();
  replayState = {
    clips, ci: 0, t: 0, wall: 0, speed: 0.5,
    onEnd: () => { if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop(); },
  };
  render.setReplayMode(true);
  render.setHumanTransparent(false);
  replayBadge.textContent = '● REC';
  replayBadge.style.display = 'block';
}

function finishClip() {
  const blob = new Blob(recordedChunks, { type: 'video/webm' });
  const url = URL.createObjectURL(blob);
  let file = null;
  try { file = new File([blob], 'tetetennis-highlight.webm', { type: 'video/webm' }); } catch { /* no File ctor */ }
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: 'tetetennis highlight' })
      .catch(() => {}).finally(() => URL.revokeObjectURL(url));
    flashClipMsg('Sharing highlight…');
  } else {
    const a = document.createElement('a');
    a.href = url; a.download = 'tetetennis-highlight.webm';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    flashClipMsg('Highlight saved');
  }
}

// Drive one playback frame from the current clip: push a recorded row into the
// renderer and frame it with a cinematic side angle.
function runReplayFrame(dt) {
  const rs = replayState;
  if (!rs.onEnd && (input.goOn() || tapped)) { endReplay(); return; } // a recording runs to its end
  input.endFrame();
  tapped = false;
  rs.wall += dt;
  rs.t += dt * rs.speed;
  let clip = rs.clips[rs.ci];
  let fi = Math.floor(rs.t * 60);
  if (fi >= clip.length) { // advance to the next clip in the reel
    rs.ci++; rs.t = 0; fi = 0;
    if (rs.ci >= rs.clips.length) { endReplay(); return; }
    clip = rs.clips[rs.ci];
  }
  if (rs.wall > 24) { endReplay(); return; } // absolute safety cap
  const r = clip[fi];
  render.setBall(r.active, r.bx, r.by, r.bz, r.sx, r.sy, r.sz);
  render.setPlayer(0, r.p0x, r.p0z, 0, 0);
  render.setPlayer(1, r.p1x, r.p1z, 0, 0);
  render.tick(dt);
  _rTarget.set(r.bx, r.by, r.bz);
  _rCam.set(13, 7, r.bz * 0.4); // elevated broadcast side angle
  camera.position.lerp(_rCam, 0.12);
  camera.lookAt(_rTarget);
  render.fitBall(camera, window.innerHeight);
  renderScene();
}

function frame(now) {
  requestAnimationFrame(frame);
  // (not during playback: a clip being recorded must keep its size)
  if (render.isActive() && !replayState) quality.frame((now - last) / 1000);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (replayState) { runReplayFrame(dt); return; }

  logic.handleInput();
  // Approach slow-motion: scale simulated time (not the camera or physics
  // step) so the ball gives the player more real milliseconds to react.
  const sdt = dt * logic.getTimeScale(dt);
  acc += sdt;
  while (acc >= DT) {
    logic.fixedUpdate(DT);
    acc -= DT;
  }
  logic.frameUpdate(sdt);
  render.tick(sdt);
  input.endFrame();
  // record render state for instant replay (skipped while replaying or paused)
  if (replaysEnabled && render.isActive() && !ui.isPaused()) {
    replay.record(render.getBall(), render.getPlayer(0), render.getPlayer(1), sdt);
  }
  // a notable point just ended → maybe kick off a replay (sim freezes meanwhile)
  if (pendingReplay > 0 && !ui.isPaused()) {
    pendingReplay -= dt;
    if (pendingReplay <= 0) {
      pendingReplay = 0;
      tapped = false;
      keepHighlight();
      if (render.isActive()) maybeStartReplay();
    }
  }
  render.fitBall(camera, window.innerHeight);
  // behind-player view → dim the human so the incoming ball stays visible
  const behind = render.isActive() && cameraRig.getMode() !== 'overhead';
  render.setHumanTransparent(behind);
  renderScene();
  minimap.update(
    render.getBall(),
    render.getPlayer(0),
    render.getPlayer(1),
    behind,
  );
}
requestAnimationFrame(frame);

// Another app or tab in front: pause the match and be quiet until it is back.
document.addEventListener('visibilitychange', () => {
  const away = document.hidden;
  if (away && render.isActive() && !ui.isPaused()) {
    input.setVirtualKey('Escape', true);
    input.setVirtualKey('Escape', false);
  }
  audio.setAwake(!away);
});
