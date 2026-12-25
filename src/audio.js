// Plays every sound of the game with Web Audio. The sounds themselves are
// rendered in src/sound/synth.js, a few variants of each, so that no two
// steps, bounces or hits in a row are the same; here they get their loudness,
// place on the court and echo. Returns the host.audio surface plus initAudio().
//
// The MoonBit logic calls these as:
//   audio.sfxHit(speed, shot, x, z, jammed), audio.sfxBounce(speed, surfaceId, x, z),
//   audio.sfxNet(speed, tape, x), audio.sfxCrowd(i), audio.sfxCrowdReact(kind, i)
//   audio[name]()  for the no-arg cues (sfxToss, sfxFault, sfxOut, sfxMenu,
//                  sfxConfirm, sfxReachAlert, sfxPerfect)
// and render-host.js calls sfxFootstep / sfxLanding / sfxSlide from the feet.
import racketUrl from './sound/tennis-racket1.mp3?url';
import {
  SHOT_TYPES, renderHit, renderBounce, renderNet, renderStep, renderLanding, renderSqueak, renderSlide,
  renderToss, renderGrunt, renderApplause, renderCrowdVoices, renderMurmur, renderCourtEcho,
} from './sound/synth.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Every sound is rendered at three strengths; gain covers what lies between.
const LEVELS = [0.15, 0.5, 0.9];
const levelOf = (power) => (power < 0.33 ? 0 : power < 0.7 ? 1 : 2);

const EAR_Z = 13; // the camera sits behind the player's baseline

export function createAudio() {
  let ctx = null;
  let master = null;
  let echo = null; // wet bus into the court's echo
  let racket = null; // tennis-racket1.mp3 as samples: a real hit under every synthesized one
  const samples = {}; // optional decoded hit samples by shot type
  let ambientNodes = null; // continuous crowd murmur bed (immersion 03 §3.1)
  let wantAmbient = false;  // ambient requested before the audio ctx existed
  let gruntsEnabled = true; // player effort grunts on big hits (immersion 03 §3.3)
  let footstepsEnabled = true; // footstep / slide SFX (immersion 03 §3.4)

  // --------------------------------------------------------------- sound bank

  const bank = new Map(); // key -> { bufs: AudioBuffer[], last }
  let jobs = []; // renders waiting for idle moments: () => done?
  let pumping = false;

  function toBuffer(channels, rate = ctx.sampleRate) {
    const buf = ctx.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((c, i) => buf.getChannelData(i).set(c));
    return buf;
  }

  // name -> [variants, render(sr, seed)]
  function recipe(key) {
    const [kind, a, b] = key.split('/');
    const power = LEVELS[b];
    switch (kind) {
      case 'hit': return [3, (o) => renderHit(a, power, { ...o, recording: racket })];
      case 'mishit': return [3, (o) => renderHit('flat', 0.5, { ...o, recording: racket, mishit: true })];
      case 'bounce': return [4, (o) => renderBounce(a, power, o)];
      case 'net': return [2, (o) => renderNet(a === 'tape', power, o)];
      case 'step': return [6, (o) => renderStep(a, power, o)];
      case 'land': return [3, (o) => renderLanding(a, power, o)];
      case 'squeak': return [6, (o) => renderSqueak(o)];
      case 'slide': return [2, (o) => renderSlide(o)];
      case 'toss': return [2, (o) => renderToss(o)];
      default: return [3, (o) => renderGrunt(0.7, { ...o, seed: o.seed + (a === 'cpu' ? 90 : 0) })];
    }
  }

  function renderVariant(key, i) {
    const [, render] = recipe(key);
    let seed = i * 7919 + 1;
    for (let k = 0; k < key.length; k++) seed = (seed * 31 + key.charCodeAt(k)) >>> 0;
    return toBuffer([render({ sr: ctx.sampleRate, seed })]);
  }

  /** A variant of `key`, never the one heard last; rendered now if need be. */
  function take(key) {
    let e = bank.get(key);
    if (!e) bank.set(key, (e = { bufs: [], last: -1 }));
    if (!e.bufs.length) e.bufs.push(renderVariant(key, 0));
    let i = Math.floor(Math.random() * e.bufs.length);
    if (i === e.last) i = (i + 1) % e.bufs.length;
    e.last = i;
    return e.bufs[i];
  }

  function warm(keys) {
    for (const key of keys) {
      const [n] = recipe(key);
      jobs.push(() => {
        let e = bank.get(key);
        if (!e) bank.set(key, (e = { bufs: [], last: -1 }));
        if (e.bufs.length < n) e.bufs.push(renderVariant(key, e.bufs.length));
        return e.bufs.length >= n;
      });
    }
  }

  // The crowd is heavier: its renderers are generators, run a slice at a time.
  function warmCrowd(name, gen, rate) {
    const it = gen({ sr: rate, seed: name.length * 101 + 7 });
    jobs.push(() => {
      const { done, value } = it.next();
      if (done) {
        bank.set(name, { bufs: [toBuffer(value, rate)], last: -1 });
        if (name === 'murmur' && wantAmbient) ambient(true); // a match is already on
      }
      return done;
    });
  }

  function pump() {
    if (pumping) return;
    pumping = true;
    const slice = () => {
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < 5) if (jobs[0]()) jobs.shift();
      if (jobs.length) setTimeout(slice, 8); else pumping = false;
    };
    setTimeout(slice, 0);
  }

  const each = (...parts) => parts.reduce((acc, p) => acc.flatMap((a) => p.map((b) => `${a}/${b}`)));
  const hitKeys = () => [...each(['hit'], SHOT_TYPES, [0, 1, 2]), 'mishit'];

  function initAudio() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);

    // the open court: slaps from the walls and stands, a short dark tail
    const court = ctx.createConvolver();
    court.normalize = false;
    court.buffer = toBuffer(renderCourtEcho({ sr: ctx.sampleRate }));
    court.connect(master);
    echo = ctx.createGain();
    echo.gain.value = 0.2;
    echo.connect(court);

    loadSamples(); // optional per-type samples; the synth is used if absent
    loadRacket(); // the bundled racket sample, laid under every hit

    warm([
      ...hitKeys(), ...each(['bounce'], ['hard'], [0, 1, 2]), ...each(['step'], ['hard'], [0, 1, 2]),
      ...each(['land'], ['hard'], [0, 1, 2]), ...each(['net'], ['tape', 'body'], [0, 1, 2]),
      'squeak', 'toss', 'grunt/you', 'grunt/cpu',
    ]);
    warmCrowd('murmur', renderMurmur, 22050);
    warmCrowd('applause', (o) => renderApplause(1, o), 32000);
    warmCrowd('clapping', (o) => renderApplause(0.3, o), 32000);
    for (const kind of ['groan', 'cheer', 'ooh']) warmCrowd(kind, (o) => renderCrowdVoices(kind, o), 22050);
    pump();
  }

  // ----------------------------------------------------------------- playback

  /** How a sound at court position (x, z) reaches the camera. */
  function heardFrom(x = 0, z = EAR_Z) {
    const away = Math.max(0, EAR_Z - z);
    const d = Math.hypot(x, away);
    return {
      pan: clamp(x / (5.5 + 0.35 * away), -1, 1),
      near: 1 / (1 + d / 24), // softer than real, so the far side stays readable
      cutoff: 18000 * Math.exp(-d / 26), // the air and the ground take the highs
    };
  }

  /** Plays a buffer at (x, z). `wet` scales what the court echoes back. */
  function play(buf, { gain, x, z, rate = 1, wet = 1 }) {
    const { pan, near, cutoff } = heardFrom(x, z);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.min(cutoff, ctx.sampleRate * 0.45);
    const g = ctx.createGain();
    g.gain.value = gain * near;
    src.connect(air).connect(g);
    let out = g;
    if (ctx.createStereoPanner) {
      out = ctx.createStereoPanner();
      out.pan.value = pan;
      g.connect(out);
    }
    out.connect(master);
    if (wet > 0) { // the echo does not fade with distance as the sound itself does
      const send = ctx.createGain();
      send.gain.value = wet / Math.sqrt(near);
      out.connect(send).connect(echo);
    }
    src.start();
  }

  const around = (spread) => 1 + (Math.random() - 0.5) * 2 * spread;

  function env(gainNode, peak, attack, decay) {
    const t = ctx.currentTime;
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // Optional recorded hit samples. Drop {flat,topspin,slice,lob,drop,serve}.mp3
  // into src/audio/samples/ (see CREDITS.md) to use them; otherwise the
  // rendered hits are used. Kept fully offline-friendly: a missing manifest just no-ops.
  async function loadSamples() {
    try {
      const res = await fetch('audio/samples/manifest.json');
      if (!res.ok) return;
      const list = await res.json(); // { flat: "flat.mp3", ... }
      for (const [type, file] of Object.entries(list)) {
        try {
          const r = await fetch(`audio/samples/${file}`);
          const arr = await r.arrayBuffer();
          samples[type] = await ctx.decodeAudioData(arr);
        } catch { /* skip this one */ }
      }
    } catch { /* no samples bundled -> synth fallback */ }
  }

  // The bundled racket hit (self-hosted in src/sound). Once it is decoded the
  // hits are rendered again with it; until then, or if it fails, they are pure
  // synthesis.
  async function loadRacket() {
    try {
      const r = await fetch(racketUrl);
      const buf = await ctx.decodeAudioData(await r.arrayBuffer());
      racket = buf.getChannelData(0);
      for (const key of hitKeys()) bank.delete(key);
      warm(hitKeys());
      pump();
    } catch { /* decode failed -> synth only */ }
  }

  // Player effort grunt on hard contacts. (immersion 03 §3.3)
  function sfxGrunt(speed, x, z) {
    if (!ctx) return;
    const v = 0.1 + Math.min(speed / 55, 1) * 0.16;
    play(take(z < 0 ? 'grunt/cpu' : 'grunt/you'), { gain: v, x, z, rate: around(0.05), wet: 0.6 });
  }

  function setGrunts(on) { gruntsEnabled = !!on; }
  function setFootsteps(on) { footstepsEnabled = !!on; }

  // Latest 0..1 match tension (immersion 06 §6.0). Stored here so the ambient
  // crowd bed can swell with the moment (mid-rally reactions build on this).
  let tensionLevel = 0;
  function setTension(v) {
    tensionLevel = Math.max(0, Math.min(1, v || 0));
    // lift the ambient bed a touch on tense points
    if (ambientNodes) {
      ambientNodes.g.gain.setTargetAtTime(
        ambientGainTarget * (1 + tensionLevel * 0.8), ctx.currentTime, 0.6);
    }
  }
  function getTension() { return tensionLevel; }

  /** A crowd recording, everywhere around the court; silent until rendered. */
  function playCrowd(name, gain, delay = 0) {
    const e = bank.get(name);
    if (!ctx || !e) return;
    const src = ctx.createBufferSource();
    src.buffer = e.bufs[0];
    src.playbackRate.value = around(0.05);
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(master);
    src.start(ctx.currentTime + delay);
  }

  // A short crowd vocal reaction (immersion 03 §3.2): "groan" (error, falling),
  // "ooh"/gasp (near-miss, rising), "cheer" (winner, bright).
  function sfxCrowdReact(kind, intensity) {
    const v = 0.12 + clamp(intensity || 0.5, 0, 1) * 0.18;
    playCrowd(kind === 'groan' || kind === 'cheer' ? kind : 'ooh', v, 0.12);
  }

  // Briefly lift the ambient crowd bed on each hit so a long rally audibly
  // builds (it settles back toward the tension-scaled base).
  function bumpCrowd() {
    if (!ambientNodes) return;
    const now = ctx.currentTime;
    const base = ambientGainTarget * (1 + tensionLevel * 0.8);
    ambientNodes.g.gain.setTargetAtTime(base * 1.6, now, 0.12);
    ambientNodes.g.gain.setTargetAtTime(base, now + 0.25, 1.1);
  }

  // Racket impact at court position (x, z). A jammed contact is caught on the
  // frame and sounds like it.
  function sfxHit(speed, type, x, z, jammed) {
    if (!ctx) return;
    bumpCrowd(); // a rally that keeps going lifts the crowd
    const power = clamp((speed || 20) / 45, 0, 1);
    // effort grunt on hard, clean contacts (serves/smashes/big drives)
    if (gruntsEnabled && !jammed && speed > 20
        && Math.random() < 0.45 + Math.min(speed / 55, 1) * 0.4) {
      sfxGrunt(speed, x, z);
    }
    const shot = SHOT_TYPES.includes(type) ? type : 'flat';
    const buf = samples[type] || take(jammed ? 'mishit' : `hit/${shot}/${levelOf(power)}`);
    play(buf, { gain: (0.42 + 0.58 * power) * (jammed ? 0.75 : 1), x, z, rate: around(0.025) });
  }

  // Ground bounce; surfaceId 'clay' | 'grass' | 'hard'.
  function sfxBounce(speed, surfaceId, x, z) {
    if (!ctx || speed < 0.5) return;
    const power = clamp(speed / 32, 0, 1);
    play(take(`bounce/${surfaceId}/${levelOf(power)}`), {
      gain: 0.09 + 0.6 * power ** 0.8, x, z, rate: around(0.03), wet: 0.8,
    });
  }

  // One foot coming down. `turn` = how much the step changes the run, in m/s:
  // braking hard or turning makes the sole squeak on a hard court.
  function sfxFootstep(speed, surfaceId, x, z, turn = 0) {
    if (!ctx || !footstepsEnabled) return;
    const power = clamp(speed / 7, 0, 1);
    play(take(`step/${surfaceId}/${levelOf(power)}`), {
      gain: 0.06 + 0.17 * power, x, z, rate: around(0.06), wet: 0.35,
    });
    if (surfaceId === 'hard' && Math.random() < clamp((turn - 2.5) / 6, 0, 0.6)) {
      play(take('squeak'), { gain: 0.02 + 0.03 * clamp(turn / 8, 0, 1), x, z, rate: around(0.08), wet: 0.8 });
    }
  }

  // Coming down from a jump; `impact` is the falling speed in m/s.
  function sfxLanding(impact, surfaceId, x, z) {
    if (!ctx || !footstepsEnabled) return;
    const power = clamp((impact - 0.6) / 2, 0, 1);
    play(take(`land/${surfaceId}/${levelOf(power)}`), {
      gain: 0.1 + 0.32 * power, x, z, rate: around(0.05), wet: 0.5,
    });
  }

  // Clay slide: grit under the sole for a sliding stop.
  function sfxSlide(speed, x, z) {
    if (!ctx || !footstepsEnabled) return;
    play(take('slide'), { gain: Math.min(0.05 + speed * 0.018, 0.2), x, z, rate: around(0.08), wet: 0.4 });
  }

  // Ball into the net at x: `tape` = it clipped the band and hopped on.
  function sfxNet(speed = 15, tape = false, x = 0) {
    if (!ctx) return;
    const power = clamp(speed / 30, 0, 1);
    play(take(`net/${tape ? 'tape' : 'body'}/${levelOf(power)}`), {
      gain: 0.3 + 0.55 * power, x, z: 0, rate: around(0.04), wet: 0.5,
    });
  }

  // Applause at point end. intensity 0..1.
  function sfxCrowd(intensity) {
    playCrowd(intensity > 0.75 ? 'applause' : 'clapping', 0.5 * intensity, 0.25);
  }

  // Continuous ambient crowd bed: a looped murmur of distant voices through a
  // slowly-breathing lowpass, so the stadium is never dead-silent between
  // points. Started at match start, stopped at teardown. (immersion 03 §3.1)
  let ambientGainTarget = 0.045;
  function ambient(on) {
    if (!ctx) { wantAmbient = on; return; } // initAudio picks it up
    wantAmbient = on;
    if (on) {
      const bed = bank.get('murmur');
      if (ambientNodes || !bed) return; // already running / still rendering
      const src = ctx.createBufferSource();
      src.buffer = bed.bufs[0];
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 800;
      // slow LFO on the cutoff → a gentle "breathing" murmur, not a flat hiss
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 180;
      lfo.connect(lfoG).connect(lp.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.setTargetAtTime(ambientGainTarget, ctx.currentTime, 1.5); // fade in
      src.connect(lp).connect(g).connect(master);
      src.start();
      lfo.start();
      ambientNodes = { src, lp, g, lfo };
    } else {
      if (!ambientNodes) return;
      const { src, g, lfo } = ambientNodes;
      const t = ctx.currentTime;
      g.gain.setTargetAtTime(0.0001, t, 0.4); // fade out
      try { src.stop(t + 2); lfo.stop(t + 2); } catch { /* already stopped */ }
      ambientNodes = null;
    }
  }

  // Live volume control for the ambient bed (used by the settings panel and by
  // mid-rally crowd swells, immersion 03 §3.2 / 07 §7.1).
  function setAmbientLevel(v) {
    ambientGainTarget = Math.max(0, v);
    if (ambientNodes) ambientNodes.g.gain.setTargetAtTime(ambientGainTarget, ctx.currentTime, 0.3);
  }

  function beep(freq, when, dur, vol = 0.22) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    const t = ctx.currentTime + when;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.setValueAtTime(vol, t + dur - 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function sfxOut() {
    if (!ctx) return;
    beep(880, 0, 0.12);
    beep(880, 0.2, 0.12);
  }

  function sfxFault() {
    if (!ctx) return;
    beep(660, 0, 0.15);
  }

  // the ball leaving the server's hand
  function sfxToss() {
    if (!ctx) return;
    play(take('toss'), { gain: 0.09, wet: 0 });
  }

  function sfxMenu() {
    if (!ctx) return;
    beep(520, 0, 0.05, 0.1);
  }
  function sfxConfirm() {
    if (!ctx) return;
    beep(520, 0, 0.06, 0.12);
    beep(780, 0.07, 0.09, 0.12);
  }

  // Subtle alert when the ball enters the player's reach zone
  function sfxReachAlert() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, t);
    osc.frequency.exponentialRampToValueAtTime(1200, t + 0.04);
    const g = ctx.createGain();
    env(g, 0.10, 0.005, 0.06);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  // Perfect-Hit bell: a clear two-partial chime stacked on top of the hit.
  function sfxPerfect() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [f, v, d] of [[1568, 0.16, 0.28], [2349, 0.09, 0.22]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      osc.connect(g).connect(master);
      g.connect(echo);
      osc.start(t);
      osc.stop(t + d + 0.02);
    }
  }

  return {
    initAudio,
    sfxHit, sfxBounce, sfxCrowd, sfxNet, sfxOut, sfxFault,
    sfxToss, sfxMenu, sfxConfirm, sfxReachAlert, sfxPerfect,
    ambient, setAmbientLevel, sfxFootstep, sfxLanding, sfxSlide,
    sfxGrunt, setGrunts, setFootsteps, setTension, getTension,
    sfxCrowdReact,
  };
}
