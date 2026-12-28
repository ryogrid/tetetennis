// Bootstrap: renderer, scene, fixed-step loop. The MoonBit logic owns the
// game loop's brain; this layer builds the `host` object it drives via FFI and
// runs the requestAnimationFrame loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import * as logic from '../_build/js/release/build/logic/game/game.js';
import { buildLights } from './court.js';
import { createArrival } from './arrival.js';
import { createCameraRig } from './camera.js';
import { createInput } from './input.js';
import { createGamepad } from './gamepad.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createRenderHost } from './render-host.js';
import { createMinimap } from './minimap.js';
import { BONES } from './entities/player/body-model.js';
import { createReplayBuffer } from './replay-buffer.js';
import { createQuality } from './quality.js';
import { registerPWA } from './pwa.js';
import { createOnline } from './net/online.js';

// Where the two players of an online match meet; without it there is no online mode.
const CONVEX_URL = import.meta.env.VITE_CONVEX_URL || '';

const DT = 1 / 240; // fixed physics step (mirrors the MoonBit DT)

const ASSIST_KEY = 'assistLevel';
const ASSIST_LEVELS = ['off', 'on'];
const HAND_KEY = 'playingHand';
const HANDS = ['right', 'left'];
const VIEW_KEY = 'cameraView';
const SETUP_KEY = 'matchSetup';
const VIEWS = { court: 'COURT VIEW', high: 'HIGH VIEW', eye: 'EYE LEVEL' };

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
  reducedMotion: false, captions: false, postfx: false, detail: 'auto',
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
  70, window.innerWidth / window.innerHeight, 0.1, 400,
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
    case 'replays':
      replaysEnabled = val;
      replay.clear(); // no gap in the middle of a clip
      break;
    case 'reducedMotion':
      reducedMotion = val;
      ui.setReducedMotion(val);
      render.setReducedMotion(val);
      cameraRig.setReducedMotion(val);
      break;
    case 'captions': captionsEnabled = val; break;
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
  online: !!CONVEX_URL,
});
const render = createRenderHost(scene, audio, (side) => {
  if (side !== 0) return;
  input.haptic(80);
  if (!reducedMotion) cameraRig.kick(-0.7);
});
const quality = createQuality(({ pixelRatio, crowd }) => {
  const ratio = Math.min(window.devicePixelRatio, pixelRatio);
  renderer.setPixelRatio(ratio);
  if (composer) composer.setPixelRatio(ratio);
  render.setCrowdDetail(crowd);
}, window.devicePixelRatio);
const cameraRig = createCameraRig(camera, render);
const arrival = createArrival(camera);
let arrived = false; // once per visit is enough
let setup = ''; // "difficulty,style,games" of the match about to start; '' = practice
const minimap = createMinimap();

// --- instant replay (immersion 04 §4.1) + highlight reel (06 §6.8) ---
const replay = createReplayBuffer(BONES.length);
let highlights = []; // the REEL_CLIPS most dramatic clips so far, for the end-of-match reel
let replayState = null;   // {clips,ci,t,wall,speed,heard,...} while playing back
let pendingReplay = 0; // s until the point that just ended may be replayed; 0 = none
const REPLAY_DELAY = 0.8; // first let the ball reach the wall and the crowd react
const replayBadge = document.createElement('div');
replayBadge.textContent = '● REPLAY';
replayBadge.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);white-space:nowrap;'
  + 'z-index:55;display:none;color:#ff6b6b;font:700 16px sans-serif;letter-spacing:2px;'
  + 'padding:5px 12px;border-radius:8px;background:rgba(10,10,18,.7)';
document.body.appendChild(replayBadge);

// --- replay export / share (immersion 07 §7.3) ---
const CLIP_FRAMES = 190; // ~3.2 s, the last 0.8 s of it after the point
const REEL_CLIPS = 3;
const BEFORE_DIVE = 50; // rows
const DIVE_FRAMES = 300; // most of a clip that shows a dive, rows
const isNotable = (h) => h.isBreak || h.isSet || h.isMatch || h.rallyLen >= 8 || h.dive !== null;
let tapped = false; // the court was tapped (skips a replay)
renderer.domElement.addEventListener('pointerdown', () => { tapped = true; });
let mediaRecorder = null;
let recordedChunks = [];
const clipBtn = document.createElement('button');
clipBtn.textContent = '⤓ CLIP';
clipBtn.title = 'Save a highlight clip';
clipBtn.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top, 0px));right:calc(56px + env(safe-area-inset-right, 0px));z-index:60;height:38px;'
  + 'padding:0 10px;border-radius:8px;background:rgba(18,18,26,.72);color:#cfe;'
  + 'border:1px solid rgba(255,255,255,.22);font:700 12px sans-serif;cursor:pointer';
clipBtn.onclick = () => exportReplay();
document.body.appendChild(clipBtn);
const clipMsg = document.createElement('div');
clipMsg.style.cssText = 'position:fixed;top:calc(54px + env(safe-area-inset-top, 0px));right:calc(10px + env(safe-area-inset-right, 0px));z-index:60;display:none;'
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
let dive = null; // the last one of this rally: { side, at (row), met }
let clapped = ''; // the stands have clapped for a point of this game / of the match

// The sounds of the ball are noted down for the replay as they are played.
const hear = (name, args) => { if (replaysEnabled) replay.heard(name, args); };
const heardAudio = Object.create(audio);
for (const name of ['sfxHit', 'sfxBounce', 'sfxNet']) {
  heardAudio[name] = (...args) => { audio[name](...args); hear(name, args); };
}
const plainHit = heardAudio.sfxHit;
heardAudio.sfxHit = (...args) => {
  plainHit(...args);
  if (dive && !dive.met) { // it came back after all
    dive.met = true;
    audio.crowdGasp(true);
    render.crowdReact('gasp');
  }
};

// quiet stands = the ball is in play
heardAudio.crowdHush = (on) => {
  audio.crowdHush(on);
  ui.setInPlay(on);
  if (on) { render.hushCrowd(); dive = null; }
};

// (the client of the service is only loaded by those who play online)
const online = CONVEX_URL ? createOnline({
  getLogic: () => logic,
  makeRelay: () => import('./net/relay.js').then((m) => m.createRelay(CONVEX_URL)),
  onNote: (text) => ui.onlineNote(text),
  onCut: () => { if (replayState) endReplay(); },
}) : null;

let diveCueWas = 0;
const host = {
  render,
  audio: heardAudio,
  ui,
  camera: cameraRig,
  input,
  online,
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
  loadSetup() {
    try { return localStorage.getItem(SETUP_KEY) || ''; } catch { return ''; }
  },
  saveSetup(s) {
    setup = s;
    try { localStorage.setItem(SETUP_KEY, s); } catch { /* localStorage unavailable */ }
  },
  dive(side, dx, dz, x, y, z, t) {
    render.dive(side, dx, dz, x, y, z, t);
    dive = { side, at: replay.rows(), met: false };
  },
  diveCue(level) {
    render.setDiveCue(level);
    if (level > 0 && diveCueWas === 0) audio.sfxDiveCue();
    diveCueWas = level;
  },
  loadView() {
    try { return localStorage.getItem(VIEW_KEY) || ''; } catch { return ''; }
  },
  viewChanged(view) {
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* localStorage unavailable */ }
    ui.toast(VIEWS[view], 900);
  },
  // reset replay/highlight state when a fresh match starts
  onMatchStart() {
    // the other one came, or wanted a rematch, while this page was not to be seen
    if (online && online.isOn() && document.hidden) Promise.resolve().then(pauseUnseen);
    highlights = [];
    replay.clear();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    replayState = null;
    replayBadge.style.display = 'none';
    clapped = '';
    dive = null;
    diveCueWas = 0;
    if (setup && !arrived && !reducedMotion) {
      arrival.start();
      tapped = false;
      ui.arrival(setup);
    }
    arrived = arrived || !!setup;
    setup = '';
  },
  // ---- presentation / drama signals (immersion 06 §6.0), fanned out ----
  onPointSituation(kind) {
    // the next point is being set up: too late for the replay of the last one
    if (pendingReplay > 0) { pendingReplay = 0; keepHighlight(); }
    ui.pointSituation(kind);
    ui.setInPlay(false);
    render.settle();
    cameraRig.cut();
    // the first match point, and the first break point of a game
    const once = kind === 'match' ? 'match' : kind === 'break' ? `break ${ui.games()}` : '';
    const clap = !!once && !clapped.includes(`${once};`) && !reducedMotion;
    if (clap) clapped += `${once};`;
    audio.crowdReady(clap);
    if (clap) render.clapAlong();
  },
  onTension(v) {
    audio.setTension(v);
    cameraRig.setTension(v);
  },
  onCrowdReact(kind) {
    render.crowdReact(kind);
    if (captionsEnabled) {
      ui.caption(kind === 'groan' ? '(crowd groans)'
        : kind === 'cheer' ? '(crowd cheers)' : '(crowd reacts)');
    }
  },
  onPointHighlight(winner, isBreak, isSet, isMatch, rallyLen) {
    // won after a dive, not so long ago that a clip could not show both
    const recent = dive && replay.rows() - dive.at + (REPLAY_DELAY * 60) + BEFORE_DIVE <= DIVE_FRAMES;
    const saved = recent && dive.met && dive.side === winner ? dive.at : null;
    lastHighlight = { winner, isBreak, isSet, isMatch, rallyLen, dive: saved };
    pendingReplay = REPLAY_DELAY;
  },
  // ball into a wall, `speed` m/s straight into it
  onWallHit(speed, x, y, z) {
    if (speed < 1) return;
    audio.sfxWall(speed, x, z);
    hear('sfxWall', [speed, x, z]);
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

window.__online = online;
window.__host = host; // for debugging / e2e checks
window.__cam = camera;
window.__lights = lights; // lighting-mood controller (settings UI hooks this)

const gamepad = createGamepad({
  input,
  screen: () => ui.screen(),
  onUse: () => ui.setPad(true),
  onQuit: () => ui.pressQuit(),
  onIntro: () => ui.closeIntro(),
  onLost: () => { // like the app going to the background: wait for the player
    const played = ui.setPad(false); // not one lying about, asleep
    if (played && render.isActive() && !ui.isPaused()) pressEscape();
  },
});
for (const e of ['keydown', 'pointerdown']) window.addEventListener(e, () => ui.setPad(false));
/** Pause now and tell the other side: no more pictures come while the page is hidden. */
function pauseUnseen() {
  if (replayState) endReplay();
  pressEscape();
  logic.handleInput();
  input.endFrame();
}
function pressEscape() {
  input.setVirtualKey('Escape', true);
  input.setVirtualKey('Escape', false);
}

let last = performance.now();
let acc = 0;

const willReplay = () => replaysEnabled && !reducedMotion && !!lastHighlight
  && isNotable(lastHighlight) && replay.frames() >= 60;

// Keep a clip of a notable point for the end-of-match reel.
function keepHighlight() {
  if (!replaysEnabled || !lastHighlight || !isNotable(lastHighlight) || replay.frames() < 60) return;
  const h = lastHighlight;
  const rank = (h.isMatch ? 100 : h.isSet ? 80 : h.isBreak ? 50 : 0) + (h.dive === null ? 0 : 30) + h.rallyLen;
  highlights.push({ clip: clipOf(h), rank, order: highlightNo++ });
  highlights.sort((a, b) => b.rank - a.rank || b.order - a.order);
  highlights.length = Math.min(highlights.length, REEL_CLIPS);
}
// the last seconds, or, from a little before it, the dive that saved the point
function clipOf(h) {
  if (h.dive === null) return replay.snapshot(CLIP_FRAMES);
  const since = replay.rows() - h.dive;
  const clip = replay.snapshot(Math.max(CLIP_FRAMES, since + BEFORE_DIVE));
  const at = clip.frames - since;
  if (at >= 0) clip.slow = [at, at + 50];
  return clip;
}
let highlightNo = 0;
// the best moments in the order they were played
const reel = () => highlights.slice().sort((a, b) => a.order - b.order).map((h) => h.clip);

// Begin playback if the point that just ended was notable. On the match-winning
// point this plays a multi-clip HIGHLIGHT REEL (top moments by drama); otherwise
// a single slow-motion replay of the last couple of seconds. Hard caps below
// guarantee it always ends and the sim resumes.
function maybeStartReplay() {
  if (!willReplay()) return;
  if (lastHighlight.isMatch && highlights.length > 1) startPlayback(reel(), '★ MATCH HIGHLIGHTS');
  else startPlayback([clipOf(lastHighlight)], '● REPLAY');
}

function startPlayback(clips, badge, onEnd = null) {
  replayState = { clips, ci: -1, t: 0, wall: 0, speed: 0.5, heard: 0, look: null, onEnd };
  render.setCinematic(true);
  minimap.update(null, null, null, false);
  const touch = document.body.classList.contains('touch-ui');
  replayBadge.textContent = onEnd ? badge : `${badge} · ${touch ? 'tap' : 'tap or press a shot key'} to skip`;
  replayBadge.style.top = `calc(${touch && window.innerHeight > window.innerWidth ? 116 : 14}px + env(safe-area-inset-top, 0px))`;
  replayBadge.style.display = 'block';
  nextClip();
}

/** Goes to the next clip; false after the last one. */
function nextClip() {
  const rs = replayState;
  rs.ci++;
  if (rs.ci >= rs.clips.length) return false;
  rs.t = 0;
  rs.heard = 0;
  rs.look = null;
  render.breakStreak();
  return true;
}
function endReplay() {
  const cb = replayState && replayState.onEnd;
  replayState = null;
  render.setCinematic(false);
  render.breakStreak();
  cameraRig.cut();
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
  if (!render.isActive()) { flashClipMsg('Clips are saved during a match'); return; }
  if (ui.isInPlay()) { flashClipMsg('Not while the ball is in play'); return; }
  let clips;
  if (highlights.length) clips = reel();
  else if (replay.frames() >= 60) clips = [replay.snapshot(CLIP_FRAMES)];
  else { flashClipMsg('No footage to save yet'); return; }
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
  startPlayback(clips, '● REC', () => {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  });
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

// Playback is seen from the stand behind the player's end, off to the side, with
// both players in the picture (the walls let a camera behind them see through; the
// far end has its spectators there). It stands still and turns slowly: a ball
// across the whole picture is quicker than any eye likes to follow.
const REPLAY_AT = { x: 5, y: 4.2, z: 21 };
const REPLAY_FOV = 36;
const REPLAY_TURN = 0.5; // rad per s at most

function aimReplay(rs, row, dt) {
  // from the side the near player is not on, for a clear view of both
  if (!rs.look) rs.look = { yaw: null, x: (row[7] > 0 ? -1 : 1) * REPLAY_AT.x };
  camera.position.set(rs.look.x, REPLAY_AT.y, REPLAY_AT.z);
  const to = (x, z) => Math.atan2(x - camera.position.x, camera.position.z - z);
  const players = (to(row[7], row[8]) + to(row[9], row[10])) / 2;
  const yaw = players + 0.15 * (to(row[1], Math.min(row[3], 14)) - players);
  if (rs.look.yaw === null) rs.look.yaw = yaw;
  const most = REPLAY_TURN * dt;
  rs.look.yaw += THREE.MathUtils.clamp((yaw - rs.look.yaw) * Math.min(1, dt * 2), -most, most);
  camera.lookAt(
    camera.position.x + Math.sin(rs.look.yaw) * 20, 1.0, camera.position.z - Math.cos(rs.look.yaw) * 20,
  );
  const fov = Math.max(REPLAY_FOV, THREE.MathUtils.radToDeg(2 * Math.atan(0.42 / camera.aspect)));
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

// Drive one playback frame from the current clip: put the recorded picture back
// and let what was heard be heard again.
function runReplayFrame(dt) {
  const rs = replayState;
  if (!rs.onEnd && (input.goOn() || tapped)) { endReplay(); return; } // a recording runs to its end
  input.endFrame();
  tapped = false;
  rs.wall += dt;
  const slow = rs.clips[rs.ci].slow;
  rs.speed = slow && rs.t * 60 >= slow[0] && rs.t * 60 < slow[1] ? 0.3 : 0.5;
  rs.t += dt * rs.speed;
  if (rs.t * 60 >= rs.clips[rs.ci].frames && !nextClip()) { endReplay(); return; }
  if (rs.wall > 13 * rs.clips.length) { endReplay(); return; } // absolute safety cap
  const clip = rs.clips[rs.ci];
  const at = rs.t * 60;
  const row = clip.at(at);
  render.playRow(row, dt * rs.speed);
  aimReplay(rs, row, dt);
  audio.listenAt(camera.position.x, camera.position.z, rs.look.yaw, camera.position.y);
  while (rs.heard < clip.sounds.length && clip.sounds[rs.heard].at <= at) {
    const { name, args } = clip.sounds[rs.heard++];
    if (!rs.onEnd) audio.replaySound(name, args); // a saved clip has no sound anyway
  }
  render.fitBall(camera, window.innerHeight);
  renderScene();
}

function endArrival() {
  arrival.stop();
  ui.arrival('');
  input.dropShots(); // what was pressed to skip it is not a serve
  tapped = false;
  quality.restart();
}

function frame(now) {
  requestAnimationFrame(frame);
  // (not during playback: a clip being recorded must keep its size)
  if (render.isActive() && !replayState && !arrival.on) quality.frame((now - last) / 1000);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  gamepad.poll(now);

  if (replayState) { runReplayFrame(dt); return; }

  if (render.isActive()) {
    const { x, z } = render.getPlayer(0).pos;
    audio.listenAt(x, z);
  }

  arrival.release();
  if (arrival.on && (input.any() || tapped)) endArrival(); // Escape still pauses
  if (!arrival.on) logic.handleInput();
  // Approach slow-motion: scale simulated time (not the camera or physics
  // step) so the ball gives the player more real milliseconds to react.
  const sdt = dt * logic.getTimeScale(dt);
  if (!arrival.on) acc += sdt; // the match waits for the players to walk on
  while (acc >= DT) {
    logic.fixedUpdate(DT);
    acc -= DT;
  }
  logic.setBlend(acc / DT);
  logic.frameUpdate(sdt);
  if (arrival.on) {
    arrival.aim(dt);
    if (!arrival.on) endArrival();
  }
  if (arrival.on) render.holdServe(); // the ball is bounced once somebody can watch
  if (!ui.isPaused()) render.tick(sdt);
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
  // at eye level the player is in the way: dimmed, so that the ball stays visible
  const mode = cameraRig.getMode();
  const behind = render.isActive() && (mode === 'serve' || mode === 'rally');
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
    if (online && online.isOn()) pauseUnseen();
    else pressEscape();
  }
  audio.setAwake(!away);
});
