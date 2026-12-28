// DOM overlay: HUD + menu screens. Holds no game state; the MoonBit logic
// drives it via the host.ui surface. Adapted from old/src/ui.js into a factory.
//
// Two contract changes from the old module:
//  - Menus now receive only a selected INDEX; the display data (cards) lives
//    here, keyed by index in the same order as the MoonBit lists.
//  - The three separate gauges (toss / timing / height) are unified behind a
//    single name-keyed gauge(name, frac, lo, hi, good) / hideGauge(name).
import { SURFACE_THEMES } from './court.js';
import { SHIRTS } from './characters.js';

// Difficulty display table (order: easy, normal, hard). From old ai.js.
const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', desc: 'Slow reads, late reactions, soft serves.' },
  { id: 'normal', name: 'Normal', desc: 'A solid club player. Fair fight.' },
  { id: 'hard', name: 'Hard', desc: 'Sharp anticipation, big serves, few gifts.' },
];

// How the CPU plays, at any difficulty (order: Play in logic/ai/tactics.mbt).
const CPU_STYLES = [
  { id: 'baseliner', name: 'Baseliner', desc: 'Trades strokes from the baseline all day.' },
  { id: 'allrounder', name: 'All-Rounder', desc: 'Comes to the net when it sees a chance.' },
  { id: 'servevolley', name: 'Serve & Volley', desc: 'Flat first serve, then a dash to the net.' },
];

// Player-side assist axis (order: off, on). From old game.js.
const ASSIST_OPTIONS = [
  { id: 'off',  name: 'Off',  desc: 'Classic challenge. No player-side help.' },
  { id: 'on',   name: 'On',   desc: 'Slow-motion approach, easier pace, forgiving contact.' },
];
// Which hand the human plays with (order: right, left).
const HAND_OPTIONS = [
  { id: 'right', name: 'Right', desc: 'Forehand on the right. Slice serves bend left.' },
  { id: 'left', name: 'Left', desc: 'Forehand on the left. Slice serves bend right.' },
];
// must match games_options in logic/game/game.js.mbt
const GAMES_OPTIONS = [
  { name: '2 Games', desc: 'Quick set: first to 2 games (win by 2, tiebreak at 2-2).' },
  { name: '4 Games', desc: 'Short set: first to 4 games (win by 2, tiebreak at 4-4).' },
  { name: '6 Games', desc: 'Full set: first to 6 games (win by 2, tiebreak at 6-6).' },
];

// Practice-mode option tables (design/practice-mode). Order must match the
// MoonBit index mappings in logic/game/game.js.mbt + logic/shots.
const MODE_OPTIONS = [
  { name: 'Match', desc: 'A scored singles match vs. the CPU. Win the set.' },
  { name: 'Practice', desc: 'The CPU feeds you balls on your terms. No score — just rally.' },
];
const ONLINE_MODE = { name: 'Online', desc: 'A match against another person, who joins with a code.' };
const FEED_OPTIONS = [
  { name: 'Stroke', desc: 'The CPU feeds groundstrokes from the baseline.' },
  { name: 'Serve', desc: 'The CPU serves to you; practice your return.' },
];
// must match @shots.practice_stroke_type (0..4)
const STROKE_SHOTS = [
  { name: 'Flat', desc: 'Driving, low-spin pace.' },
  { name: 'Topspin', desc: 'Heavy, dipping, kicks up.' },
  { name: 'Slice', desc: 'Floating backspin, stays low.' },
  { name: 'Lob', desc: 'High and deep over your head.' },
  { name: 'Drop', desc: 'Soft touch that dies near the net.' },
];
// must match @shots.practice_serve_type (0..2)
const SERVE_SHOTS = [
  { name: 'Flat', desc: 'Fast, flat first serve.' },
  { name: 'Slice', desc: 'Curving slice that pulls you wide.' },
  { name: 'Kick', desc: 'Topspin kick that jumps up high.' },
];
// must match Practice.depth (0 shallow, 1 deep, 2 random)
const DEPTH_OPTIONS = [
  { name: 'Shallow', desc: 'Bounces in the forecourt — move up.' },
  { name: 'Deep', desc: 'Bounces near the baseline — back up.' },
  { name: 'Random', desc: 'Mixes shallow and deep each feed.' },
];

const css = `
/* everything keeps clear of a phone's notch and rounded corners */
#hud { inset: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px) !important; }
#hud * { box-sizing: border-box; }
.screen {
  position: fixed; inset: 0; display: flex; flex-direction: column;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  align-items: center; justify-content: center; gap: 24px;
  background: rgba(8, 8, 16, 0.88); pointer-events: auto;
}
.card { cursor: pointer; }
.title { font-size: 44px; font-weight: 800; letter-spacing: 4px; color: #e8f24b; }
.subtitle { font-size: 18px; color: #aaa; letter-spacing: 2px; }
.cards { display: flex; gap: 16px; }
.card {
  width: 170px; padding: 14px; border-radius: 10px; border: 3px solid #333;
  background: #15151f; transition: transform .12s, border-color .12s;
}
.card.sel { border-color: #e8f24b; transform: translateY(-8px) scale(1.05); }
.card h3 { margin: 2px 0 1px; font-size: 20px; }
.card .arch { font-size: 12px; color: #e8f24b; margin-bottom: 6px; }
.card .desc { font-size: 11px; color: #999; min-height: 44px; margin-bottom: 8px; }
.statrow { display: flex; align-items: center; font-size: 10px; margin: 2px 0; }
.statrow span { width: 30px; color: #888; }
.statbar { flex: 1; height: 5px; background: #2a2a36; border-radius: 3px; }
.statbar i { display: block; height: 100%; border-radius: 3px; background: #e8f24b; }
.swatch { width: 150px; height: 100px; border-radius: 10px; border: 3px solid #333; }
.swatch-label { text-align: center; margin-top: 8px; font-size: 16px; }
.hint { font-size: 13px; color: #777; }
/* screen 1: setup rows */
/* width reserved for the PRACTICE layout's widest row (BALL TYPE, 5 chips) so
   the box and its buttons don't resize when toggling MATCH/PRACTICE */
.setup { display: flex; flex-direction: column; gap: 8px; width: 660px; max-width: 94vw; }
.srow {
  display: grid; grid-template-columns: 120px 1fr; align-items: center;
  column-gap: 14px; padding: 8px 14px; border-radius: 10px;
  border: 3px solid #333; background: #15151f; cursor: pointer;
  transition: border-color .12s, background .12s;
}
.srow.sel { border-color: #e8f24b; background: #1d1d2a; }
.srow-label { font-size: 13px; font-weight: 700; letter-spacing: 1px; color: #aab; }
.srow-val {
  display: flex; align-items: center; justify-content: center; gap: 12px;
  font-size: 17px; font-weight: 700; color: #fff;
}
.srow-desc { grid-column: 2; font-size: 11px; color: #999; min-height: 13px; text-align: center; }
.sarrow { color: #888; font-size: 14px; cursor: pointer; padding: 0 4px; user-select: none; }
.srow.sel .sarrow { color: #e8f24b; }
.sval { min-width: 150px; text-align: center; }
/* desktop: lay a row's options out horizontally */
.srow.chips { grid-template-columns: 120px 1fr; }
.srow.chips .srow-val { flex-wrap: wrap; gap: 8px; }
.dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; margin-right: 7px; vertical-align: middle; }
.mchip {
  padding: 3px 14px; border-radius: 7px; border: 2px solid #333; color: #888;
  font-size: 14px; cursor: pointer;
}
.mchip.on { border-color: #50e678; background: rgba(80,230,120,.18); color: #e8ffe8; }
.startbtn {
  pointer-events: auto; margin-top: 4px; padding: 9px 26px; border-radius: 8px;
  background: rgba(80,230,120,.18); border: 1px solid rgba(80,230,120,.7);
  color: #e8ffe8; font-size: 15px; letter-spacing: 1px; cursor: pointer;
}
.startrow { display: flex; gap: 14px; }
.startbtn.back { background: rgba(255,255,255,.06); border-color: #555; color: #bbb; }
.psection {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 8px 12px; border-radius: 12px; border: 2px solid transparent;
}
.psection.focused { border-color: #e8f24b; background: rgba(232,242,75,.05); }
.psection-label { font-size: 13px; font-weight: 700; letter-spacing: 2px; color: #aab; }
.cards.compact .card { width: 132px; padding: 9px; }
.cards.compact .card .desc { min-height: 30px; font-size: 10px; }
.cards.compact .statradar { width: 120px; height: 110px; }
/* phones: compact both setup screens so everything (incl. START) fits with no
   vertical scroll, and let the character rows scroll horizontally if needed */
@media (pointer: coarse) {
  .screen { justify-content: flex-start; gap: 8px; padding-top: calc(10px + env(safe-area-inset-top, 0px)); padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); overflow-y: auto; }
  .title { font-size: 26px; letter-spacing: 2px; }
  .setup { gap: 6px; min-width: 0; width: 92vw; max-width: 460px; }
  .srow { padding: 6px 12px; }
  .srow-desc { min-height: 0; }
  .psection { padding: 4px 8px; gap: 2px; max-width: 100vw; }
  .psection .cards { overflow-x: auto; max-width: 100vw; padding: 6px 0; }
  .cards.compact .card { width: 108px; padding: 7px; flex: 0 0 auto; }
  .cards.compact .card h3 { font-size: 16px; }
  .cards.compact .card .desc { display: none; }
  .cards.compact .statradar { width: 92px; height: 86px; }
  .startbtn { margin-top: 0; padding: 8px 22px; }
}
.matchstats { border-collapse: collapse; margin: 6px 0; font-size: 14px; color: #cdd; }
.matchstats th, .matchstats td { padding: 3px 14px; text-align: center; }
.matchstats th { color: #888; font-weight: 600; font-size: 12px; }
.matchstats td:first-child { text-align: left; color: #9aa; }
.menubtn {
  pointer-events: auto; margin: 8px 0 4px; padding: 8px 22px; border-radius: 8px;
  background: rgba(80,230,120,.18); border: 1px solid rgba(80,230,120,.7);
  color: #e8ffe8; font-size: 15px; letter-spacing: 1px; cursor: pointer;
}
.menubtn.quit { background: rgba(230,90,90,.16); border-color: rgba(230,90,90,.7); color: #ffecec; }
#scoreboard {
  position: absolute; top: 14px; left: 14px; background: rgba(10,10,18,.78);
  border-radius: 8px; padding: 10px 14px; font-size: 15px; min-width: 170px;
}
#scoreboard .row { display: flex; justify-content: space-between; gap: 14px; padding: 2px 0; }
#scoreboard .serve { color: #e8f24b; }
#scoreboard .shirt { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 7px; vertical-align: 1px; }
#banner {
  position: absolute; top: 32%; left: 0; right: 0; text-align: center;
  font-size: 46px; font-weight: 800; letter-spacing: 6px; color: #fff;
  text-shadow: 0 2px 12px #000; opacity: 0; transition: opacity .15s;
}
#toast {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); text-align: center;
  width: max-content; max-width: 92vw; padding: 5px 16px 6px; border-radius: 12px;
  background: rgba(10,10,18,.66); /* the sky behind it is bright */
  font-size: 20px; color: #e8f24b; opacity: 0; transition: opacity .3s;
}
#toast .note { display: block; margin-top: 2px; font-size: 15px; font-weight: 700; letter-spacing: 1px; color: #ffb454; }
#toast .note.good { color: #7dff8a; }
#shotbar {
  position: absolute; bottom: 14px; left: 14px; display: flex; gap: 8px;
  font-size: 13px;
}
#shotbar div {
  padding: 6px 10px; border-radius: 6px; background: rgba(10,10,18,.7);
  border: 1px solid #333;
}
#shotbar div.flash { background: #e8f24b; color: #111; }
#shotbar div.recommend { border-color: #50e678; box-shadow: 0 0 8px rgba(80,230,120,.85); }
#controls {
  position: absolute; bottom: 44px; right: 14px; font-size: 12px; line-height: 1.5; color: #b4b9c2;
  background: rgba(10,10,18,.74); padding: 8px 12px; border-radius: 6px;
  width: 33vw; max-width: 420px; /* beside the player, never over them */
  transition: opacity .2s;
}
#controls b { color: #fff; }
/* only between points: the court belongs to the ball while it is in play */
body.in-play #controls, body.no-guide #controls { opacity: 0; }
#guide-hint {
  position: absolute; bottom: 14px; right: 96px; font-size: 11px; color: #cfe0ee;
  background: rgba(14,22,36,.6); padding: 4px 8px; border-radius: 4px;
}
/* source-code link: sits just below the controls box, right-aligned so its
   text's right edge meets the controls box's right edge. Muted teal on a faint
   bluish panel so it reads as distinct from the (grey) instructions. */
#src-link {
  position: absolute; bottom: 14px; right: 6px; font-size: 11px; color: #8fd0e8;
  background: rgba(14,22,36,.6); padding: 4px 8px; border-radius: 4px;
  text-decoration: none; pointer-events: auto; transition: color .2s; letter-spacing: .3px;
}
#src-link:hover { color: #aee6ff; }
#touchui { position: absolute; inset: 0; pointer-events: none; display: none; }
#stick {
  position: absolute; left: 22px; bottom: 22px; width: 176px; height: 176px;
  border-radius: 50%; background: rgba(18,18,28,.32);
  border: 1px solid rgba(255,255,255,.18);
  pointer-events: auto; touch-action: none;
}
#stick-knob {
  position: absolute; left: 50%; top: 50%; width: 76px; height: 76px;
  margin-left: -38px; margin-top: -38px; border-radius: 50%;
  background: rgba(92,92,124,.55); border: 2px solid rgba(255,255,255,.4);
  transform: translate(0,0); transition: transform .04s linear;
  box-shadow: 0 2px 8px rgba(0,0,0,.4);
}
#stick-knob.active { background: rgba(126,126,168,.7); transition: none; }
.tbtn {
  position: absolute; pointer-events: auto; touch-action: none;
  width: 86px; height: 86px; border-radius: 50%;
  background: rgba(18,18,28,.55); border: 2px solid rgba(255,255,255,.3);
  color: #eee; font-weight: 700; font-size: 14px; letter-spacing: 1px;
  display: flex; align-items: center; justify-content: center;
}
.tbtn.pressed, .tbtn.flash { background: #e8f24b; color: #111; border-color: #e8f24b; }
.tbtn.recommend { box-shadow: 0 0 12px 2px rgba(80,230,120,.9); border-color: #50e678; }
#tb-shot {
  right: 40px; bottom: 40px; width: 124px; height: 124px; font-size: 16px;
  background: rgba(44,64,30,.6);
}
/* shot-type picker (mobile): small chips above the SHOT button. The
   highlighted chip follows the current context — serve while you're serving,
   stroke during a rally. (球種選択) */
#tb-shottype {
  position: absolute; right: 40px; bottom: 172px; display: flex; gap: 6px;
  pointer-events: auto; touch-action: none;
}
#tb-shottype button {
  pointer-events: auto; touch-action: none; width: 42px; height: 34px;
  border-radius: 7px; font-size: 11px; font-weight: 700; letter-spacing: 1px;
  background: rgba(18,18,28,.6); color: #ccc; border: 1px solid rgba(255,255,255,.25);
}
#tb-shottype button.sel {
  background: #2f9c6a; color: #fff; border-color: #50e678;
}
/* the suggested shot: a dot above the button, since green means "selected" */
#tb-shottype button { position: relative; }
#tb-shottype button.hint::before {
  content: ''; position: absolute; top: -11px; left: 50%; width: 8px; height: 8px; margin-left: -4px;
  border-radius: 50%; background: #ffd33b; box-shadow: 0 0 6px rgba(0,0,0,.8);
}
#tb-shottype button.away { visibility: hidden; }
/* phone in landscape: thumbs at both bottom corners, so what is only read moves up */
body.touch-ui #hitquality { display: none; }
@media (orientation: landscape) {
  body.touch-ui #hawkeye { left: 280px; top: 14px; bottom: auto; zoom: .72; }
  body.touch-ui #minimap { top: 10px !important; right: 172px !important; height: 40vh; }
}
@media (orientation: landscape) and (max-width: 760px) {
  body.touch-ui #hawkeye { left: 20px; top: 180px; zoom: .6; }
}
@media (orientation: portrait) {
  body.touch-ui #toast { top: 112px; }
  body.touch-ui #powermeter { bottom: 55%; left: 50%; } /* the thumbs are below, the toss is above the head */
  body.touch-ui #powermeter .pm-label { left: 50%; top: -20px; margin: 0; transform: translateX(-50%); }
  #tb-shottype { bottom: 208px; } /* the chips would lie over the stick */
  body.touch-ui #hawkeye { top: 220px; bottom: auto; zoom: .72; }
  body.touch-ui #minimap { top: 160px !important; height: 30vh; }
}
#tossgauge {
  position: absolute; right: 22%; top: 50%; transform: translateY(-50%);
  width: 26px; height: 190px; display: none;
  background: rgba(10,10,18,.55); border: 1px solid rgba(255,255,255,.3);
  border-radius: 13px;
}
#tossgauge .tg-band {
  position: absolute; left: 0; right: 0;
  background: rgba(80,230,120,.30);
  border-top: 1px solid rgba(80,230,120,.9);
  border-bottom: 1px solid rgba(80,230,120,.9);
}
#tossgauge .tg-dot {
  position: absolute; left: 50%; width: 16px; height: 16px;
  margin-left: -8px; margin-bottom: -8px; border-radius: 50%;
  background: #d8f24b; box-shadow: 0 0 6px rgba(0,0,0,.5);
}
#tossgauge .tg-dot.sweet { background: #50e678; box-shadow: 0 0 12px #50e678; }
#tossgauge .tg-label {
  position: absolute; top: -22px; left: 50%; transform: translateX(-50%);
  font-size: 11px; color: #aaa; letter-spacing: 1px; white-space: nowrap;
}
#powermeter {
  position: absolute; bottom: 8px; left: 52%; transform: translateX(-50%); /* below the player's feet */
  width: 230px; height: 18px; display: none;
  background: rgba(10,10,18,.55); border: 1px solid rgba(255,255,255,.3);
  border-radius: 9px;
}
#powermeter .pm-band {
  position: absolute; top: 0; bottom: 0;
  background: rgba(80,230,120,.30);
  border-left: 1px solid rgba(80,230,120,.9);
  border-right: 1px solid rgba(80,230,120,.9);
}
#powermeter .pm-dot {
  position: absolute; top: 50%; width: 16px; height: 16px;
  margin-top: -8px; margin-left: -8px; border-radius: 50%;
  background: #d8f24b; box-shadow: 0 0 6px rgba(0,0,0,.5);
}
#powermeter .pm-dot.good { background: #50e678; box-shadow: 0 0 12px #50e678; }
#powermeter .pm-label {
  position: absolute; left: 100%; top: 0; margin-left: 8px; line-height: 16px;
  font-size: 11px; font-weight: 700; color: #fff; text-shadow: 0 1px 3px #000; letter-spacing: 1px; white-space: nowrap;
}
/* second row, below the fixed ⚙ gear + ⤓ CLIP buttons (both top:10, z-index:60)
   so the toolbar is no longer buried behind them; kept right-aligned to avoid
   the top-left scoreboard. */
#tc-bar { position: absolute; top: 56px; right: 12px; z-index: 55; display: none; gap: 8px; }
#tc-bar button {
  pointer-events: auto; width: 44px; height: 38px; border-radius: 8px;
  background: rgba(18,18,28,.6); color: #ccc;
  border: 1px solid rgba(255,255,255,.25); font-size: 17px;
}
/* the camera/view button carries a visible caption + a one-time attract pulse
   so its role is discoverable */
#tc-cam {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: 44px; line-height: 1; gap: 1px; padding: 2px 0; font-size: 16px;
}
#tc-cam .tc-cap { font-size: 8px; letter-spacing: 1px; color: #bcd; font-weight: 700; }
#tc-cam.attract {
  border-color: #50e678; color: #eaffea;
  animation: cam-pulse 1s ease-in-out infinite;
}
@keyframes cam-pulse {
  from { box-shadow: 0 0 4px rgba(80,230,120,.4); }
  to   { box-shadow: 0 0 16px 3px rgba(80,230,120,.9); }
}
/* hitting-point quality (0..100) — vertical gauge on the left, non-serve hits */
#hitquality {
  position: absolute; left: 18px; top: 50%; transform: translateY(-50%);
  width: 56px; display: flex; flex-direction: column; align-items: center; gap: 4px;
  opacity: 0; transition: opacity .25s; text-align: center;
}
#hitquality .hq-label { font-size: 10px; letter-spacing: 1px; color: #9aa; }
#hitquality .hq-num { font-size: 26px; font-weight: 800; color: #fff; line-height: 1; }
#hitquality .hq-bar {
  width: 12px; height: 90px; border-radius: 6px; overflow: hidden; position: relative;
  background: rgba(10,10,18,.55); border: 1px solid rgba(255,255,255,.35);
}
#hitquality .hq-fill {
  position: absolute; left: 0; right: 0; bottom: 0; height: 0%;
  background: #50e678; transition: height .2s, background .2s;
}
/* desktop: anchor the setup screen to the top so PRACTICE's extra rows extend
   downward (scrolling if the window is short) instead of recentering/overflowing */
@media (hover: hover) and (pointer: fine) {
  .screen[data-screen="setup"] {
    justify-content: flex-start; padding-top: 6vh; overflow-y: auto;
  }
}
/* ---- AFTER improvements: scoreboard card · results bars · court preview · practice ---- */
#scoreboard { border: 1px solid rgba(255,255,255,.18); box-shadow: 0 4px 16px rgba(0,0,0,.4); }
#scoreboard .sb-head { display:flex; justify-content:flex-end; gap:14px; padding:0 0 4px; margin-bottom:4px;
  border-bottom:1px solid rgba(255,255,255,.08); font:700 10px sans-serif; letter-spacing:1px; color:#888; }
#scoreboard .sb-head span:first-child { width:18px; text-align:center; }
#scoreboard .sb-head span:last-child  { width:24px; text-align:center; }
#scoreboard .sb-g { display:inline-block; width:18px; text-align:center; }
#scoreboard .sb-p { display:inline-block; width:24px; text-align:center; font-weight:700; }
/* broadcast-style score-change animations (immersion 06 §6.1) */
#scoreboard .sb-pop { animation: sbPop .45s ease; }
#scoreboard .sb-flash { animation: sbFlash .85s ease; }
@keyframes sbPop {
  0% { transform: scale(1); color:#fff; }
  28% { transform: scale(1.55); color:#e8f24b; }
  100% { transform: scale(1); }
}
@keyframes sbFlash {
  0% { transform: scale(1); color:#fff; text-shadow:none; }
  22% { transform: scale(1.7); color:#ffd33b; text-shadow:0 0 10px rgba(255,211,59,.9); }
  100% { transform: scale(1); text-shadow:none; }
}
/* BREAK / MATCH POINT moment overlay (immersion 06 §6.2) */
#arrival { position:fixed; left:50%; bottom:13%; transform:translateX(-50%); display:none; z-index:41; width:max-content; max-width:92vw;
  padding:12px 26px; border-radius:12px; background:rgba(10,16,30,.78); color:#fff; font-size:22px; text-align:center; }
#arrival b { font-weight:800; letter-spacing:1px; }
#arrival em { font-style:normal; margin:0 14px; color:#9fb4c8; font-size:16px; }
#arrival span { display:block; margin-top:4px; font-size:14px; color:#bcd; letter-spacing:.5px; }
#arrival .shirt { display:inline-block; width:12px; height:12px; border-radius:3px; margin-right:8px; }
body.arriving #arrival { display:block; }
body.arriving #scoreboard, body.arriving #controls, body.arriving #shotbar, body.arriving #touchui, body.arriving #guide-hint { visibility:hidden; }
#bigmoment { position:fixed; top:23%; left:50%; transform:translateX(-50%); z-index:40;
  font:800 40px sans-serif; letter-spacing:3px; pointer-events:none; display:none;
  text-shadow:0 2px 12px rgba(0,0,0,.8); animation: bmIn 2.2s ease forwards; }
#bigmoment.bm-break { color:#ff9b3d; }
#bigmoment.bm-match { color:#ff4b4b; }
@keyframes bmIn {
  0% { opacity:0; transform:translateX(-50%) scale(.6); }
  12% { opacity:1; transform:translateX(-50%) scale(1.12); }
  20% { transform:translateX(-50%) scale(1); }
  80% { opacity:1; }
  100% { opacity:0; transform:translateX(-50%) scale(1); }
}
/* Hawk-Eye close-call review inset (immersion 06 §6.6) */
#hawkeye { position:absolute; top:124px; left:14px; z-index:45; display:none; width:140px;
  padding:8px; border-radius:8px; background:rgba(10,10,16,.9);
  border:1px solid rgba(255,255,255,.18); text-align:center; font:13px sans-serif;
  color:#dde; animation: heIn .35s ease; }
#hawkeye .he-head { font:700 11px sans-serif; letter-spacing:2px; color:#7fd; margin-bottom:4px; }
#hawkeye svg { border-radius:4px; }
#hawkeye .he-verdict { margin-top:5px; font-weight:800; letter-spacing:1px; }
#hawkeye .he-in { color:#5dff7a; }
#hawkeye .he-out { color:#ff5a5a; }
@keyframes heIn { 0% { opacity:0; transform:scale(.7); } 100% { opacity:1; transform:scale(1); } }
/* accessibility: honour reduced-motion (auto + manual toggle) (immersion 07 §7.4) */
@media (prefers-reduced-motion: reduce) {
  #bigmoment, #hawkeye, #scoreboard .sb-pop, #scoreboard .sb-flash { animation-duration:.001s !important; }
}
body.reduced-motion #bigmoment, body.reduced-motion #hawkeye,
body.reduced-motion #scoreboard .sb-pop, body.reduced-motion #scoreboard .sb-flash {
  animation-duration:.001s !important;
}
/* what the other side of an online match is doing */
#online-note { position:fixed; top:22%; left:50%; transform:translateX(-50%); z-index:65; display:none;
  padding:10px 20px; border-radius:10px; background:rgba(8,12,24,.86); color:#fff; font:700 16px sans-serif;
  max-width:88vw; text-align:center; pointer-events:none; }
/* captions for audio-only events */
#caption { position:fixed; bottom:54px; left:50%; transform:translateX(-50%); z-index:46;
  display:none; padding:4px 12px; border-radius:6px; background:rgba(0,0,0,.6); color:#eee;
  font:600 14px sans-serif; letter-spacing:1px; pointer-events:none; }
/* first-run onboarding card */
#intro { position:fixed; inset:0; z-index:70; display:none; align-items:center; justify-content:center;
  background:rgba(6,6,10,.72); pointer-events:auto; }
#intro .card { width:300px; max-width:88vw; padding:18px 20px; border-radius:12px;
  background:rgba(18,18,26,.96); border:1px solid rgba(255,255,255,.18); color:#e8eef2;
  font:14px sans-serif; text-align:center; }
#intro h2 { margin:0 0 8px; color:#7fd; font-size:20px; letter-spacing:1px; }
#intro p { margin:6px 0; line-height:1.5; color:#cdd; }
#intro button { margin-top:12px; padding:8px 18px; border-radius:8px; border:none;
  background:#2f9c6a; color:#fff; font:700 14px sans-serif; cursor:pointer; }
/* results: diverging head-to-head stat bars */
.sbar-head { display:flex; justify-content:space-between; width:540px; max-width:92vw; margin:4px auto 6px; font:700 12px sans-serif; letter-spacing:1px; }
.sbars { display:flex; flex-direction:column; gap:9px; margin:6px 0; }
.sbar { display:grid; grid-template-columns:54px 1fr 130px 1fr 54px; align-items:center; gap:10px; width:540px; max-width:92vw; }
.sbar-n { font:700 15px sans-serif; color:#888; }
.sbar-n.l { text-align:right; } .sbar-n.r { text-align:left; }
.sbar-t { height:12px; position:relative; background:#2a2a36; border-radius:3px; }
.sbar-t i { position:absolute; top:0; bottom:0; right:0; border-radius:3px; }
.sbar-t.r i { right:auto; left:0; }
.sbar-k { text-align:center; font:600 12px sans-serif; letter-spacing:.5px; color:#9aa; }
/* setup: live court preview of the chosen surface */
.setup-wrap { display:flex; gap:18px; align-items:flex-start; }
.court-preview { display:flex; flex-direction:column; align-items:center; gap:8px; padding-top:30px; }
.cp-label { font:700 11px sans-serif; letter-spacing:2px; color:#888; }
.cp-court { width:132px; height:84px; position:relative; border-radius:8px; overflow:hidden; }
.cp-name { font:700 14px sans-serif; }
.cp-line { position:absolute; background:rgba(255,255,255,.85); }
.cp-top{left:8px;right:8px;top:8px;height:2px} .cp-bot{left:8px;right:8px;bottom:8px;height:2px}
.cp-left{left:8px;top:8px;bottom:8px;width:2px} .cp-right{right:8px;top:8px;bottom:8px;width:2px}
.cp-mid{left:50%;top:8px;bottom:8px;width:2px;margin-left:-1px}
.cp-net{left:8px;right:8px;top:50%;height:3px;margin-top:-1.5px;background:rgba(255,255,255,.95)}
/* practice: distinct "no score" header badge */
.practice-badge { display:inline-flex; align-items:center; gap:8px; padding:4px 14px; border-radius:999px;
  background:rgba(80,230,120,.12); border:1px solid rgba(80,230,120,.5); color:#50e678; font:600 12px sans-serif; letter-spacing:1px; }
.practice-badge i { width:7px; height:7px; border-radius:50%; background:#50e678; }
@media (pointer: coarse) { .setup-wrap { flex-direction:column; align-items:center; } .court-preview { padding-top:0; } .sbar, .sbar-head { width:92vw; } }
/* a phone held sideways is low and wide: START matters more than the picture,
   and the rows go in two columns */
@media (pointer: coarse) and (orientation: landscape) {
  .court-preview { display:none; }
  .setup { display:grid; grid-template-columns:1fr 1fr; width:94vw; max-width:780px; }
  .srow, .srow.chips { grid-template-columns:88px 1fr; column-gap:8px; }
  .sval { min-width:120px; }
}
/* title screen (option b) */
.title-screen { position:absolute; inset:0; display:flex; flex-direction:column;
  align-items:center; justify-content:center; gap:16px; overflow:hidden;
  background:radial-gradient(130% 90% at 50% 12%, #1a2230 0%, #0d0d14 60%); }
.ts-court { position:absolute; left:50%; bottom:-8%; width:150%; height:60%;
  transform:translateX(-50%) perspective(620px) rotateX(60deg); transform-origin:bottom center; opacity:.22;
  background:
    linear-gradient(90deg, transparent calc(18% - 2px), rgba(255,255,255,.5) 18%, transparent calc(18% + 2px)),
    linear-gradient(90deg, transparent calc(82% - 2px), rgba(255,255,255,.5) 82%, transparent calc(82% + 2px)),
    linear-gradient(0deg,  transparent calc(50% - 2px), rgba(255,255,255,.6) 50%, transparent calc(50% + 2px)); }
.ts-logo { border-radius:24px; box-shadow:0 0 40px rgba(232,242,75,.35); position:relative; }
.ts-word { font:800 56px sans-serif; letter-spacing:2px; color:#e8f24b; text-shadow:0 0 30px rgba(232,242,75,.4); margin:2px 0 -4px; }
.ts-tag { font:600 13px sans-serif; letter-spacing:6px; color:#aaa; }
.ts-hint { font:600 12px sans-serif; letter-spacing:3px; color:#888; animation:ts-pulse 1.6s ease-in-out infinite; }
@keyframes ts-pulse { 0%,100%{opacity:.45} 50%{opacity:1} }
@media (pointer: coarse) { .ts-word { font-size:40px; } }
`;

export function createUI({ onVirtualKey, onMoveAxis, onSelectShot, settings, onSetting, online = false } = {}) {
  const els = {};
  let bannerTimer = null;
  let toastTimer = null;
  const flashTimers = {};
  let menuTapHandler = null;
  let hudShown = false;
  let touchVisible = false;
  // Mouse-class device? Used to pick the setup-screen layout: desktops lay every
  // option out horizontally (click to pick); phones keep the ◂ value ▸ toggle.
  const isDesktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  // per-name gauge "shown" state (toss / timing / height)
  const gaugeShown = { toss: false };
  let recommendedShot = '';

  function div(id, parent, cls) {
    const d = document.createElement('div');
    if (id) d.id = id;
    if (cls) d.className = cls;
    (parent || document.getElementById('hud')).appendChild(d);
    return d;
  }

  // Radar chart of the eight 0-100 persona stats, drawn as inline SVG.
  function statBars(stats, color = '#50e678') {
    const axes = ['POW', 'SPN', 'SLC', 'SRV', 'SPD', 'CTL', 'REA', 'NET'];
    const n = axes.length;
    const cx = 90, cy = 80, R = 60;
    const pt = (i, r) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    // concentric grid rings + axis spokes
    let grid = '';
    for (const f of [0.25, 0.5, 0.75, 1]) {
      grid += `<polygon points="${axes.map((_, i) => pt(i, R * f).map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="rgba(255,255,255,.12)"/>`;
    }
    let spokes = '', labels = '';
    axes.forEach((k, i) => {
      const [ex, ey] = pt(i, R);
      spokes += `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="rgba(255,255,255,.12)"/>`;
      const [lx, ly] = pt(i, R + 12);
      labels += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="#9aa" font-size="9" text-anchor="middle" dominant-baseline="middle">${k}</text>`;
    });
    const poly = axes.map((k, i) => pt(i, R * (stats[k] || 0) / 100).map((v) => v.toFixed(1)).join(',')).join(' ');
    return `<svg class="statradar" viewBox="0 0 180 165" width="180" height="165">${grid}${spokes}` +
      `<polygon points="${poly}" fill="${color}" fill-opacity="0.26" stroke="${color}" stroke-width="1.5"/>${labels}</svg>`;
  }

  // ---------- init ----------

  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  const hud = document.getElementById('hud');
  hud.innerHTML = '';
  hud.addEventListener('contextmenu', (e) => e.preventDefault());
  els.menu = div('menu', hud, 'screen');
  els.scoreboard = div('scoreboard', hud);
  els.banner = div('banner', hud);
  els.bigmoment = div('bigmoment', hud);
  els.arrival = div('arrival', hud);
  els.hawkeye = div('hawkeye', hud);
  els.caption = div('caption', hud);
  els.onlineNote = div('online-note', document.body);
  els.onlineNote.setAttribute('role', 'status');
  els.intro = div('intro', hud);
  els.toast = div('toast', hud);
  els.shotbar = div('shotbar', hud);
  els.controls = div('controls', hud);
  els.tossgauge = div('tossgauge', hud);
  els.tossgauge.innerHTML =
    '<div class="tg-label">TOSS</div><div class="tg-band"></div><div class="tg-dot"></div>';
  els.tgBand = els.tossgauge.querySelector('.tg-band');
  els.tgDot = els.tossgauge.querySelector('.tg-dot');
  els.powermeter = div('powermeter', hud);
  els.powermeter.innerHTML =
    '<span class="pm-label">SERVE POWER</span><div class="pm-band"></div><div class="pm-dot"></div>';
  els.pmBand = els.powermeter.querySelector('.pm-band');
  els.pmDot = els.powermeter.querySelector('.pm-dot');
  els.hitquality = div('hitquality', hud);
  els.hitquality.innerHTML =
    '<div class="hq-label">CONTACT</div><div class="hq-num">0</div>' +
    '<div class="hq-bar"><i class="hq-fill"></i></div>';
  els.hqNum = els.hitquality.querySelector('.hq-num');
  els.hqFill = els.hitquality.querySelector('.hq-fill');
  els.guideHint = div('guide-hint', hud);
  // The shot bar and the guide speak of the device in use: keys or a gamepad.
  const SHOT_NAMES = { flat: 'Flat', topspin: 'Topspin', slice: 'Slice', drop: 'Drop', lob: 'Lob' };
  const KEYS = { flat: 'Z', topspin: 'X', slice: 'C', drop: 'V', lob: 'S' };
  const PAD_BUTTONS = { flat: 'A', topspin: 'B', slice: 'X', drop: 'RB', lob: 'Y' };
  let padMode = null;
  /** Returns whether a gamepad was in use until now. */
  function setPad(on) {
    const was = !!padMode;
    if (on === padMode) return was;
    padMode = on;
    const b = on ? PAD_BUTTONS : KEYS;
    for (const [type, name] of Object.entries(SHOT_NAMES)) {
      const id = `sb-${type}`;
      const el = document.getElementById(id) || div(id, els.shotbar);
      el.textContent = `${b[type]} ${name}`;
    }
    els.controls.innerHTML =
      `<b>Move</b>: ${on ? 'left stick or cross' : 'arrow keys'}<br>` +
      `<b>Dive</b>: press a shot while running at a ball you will not reach<br>` +
      `<b>Hit</b>: hold a shot ${on ? 'button' : 'key'}, release when the ball is beside you. Holding longer adds pace<br>` +
      `<b>Aim</b>: push ${on ? 'the stick' : 'an arrow key'} the way the ball should go as you release<br>` +
      `<b>Serve</b>: press ${b.flat}, ${b.topspin} or ${b.slice} to toss, again when the meter is green<br>` +
      `<b>View</b>: ${on ? 'Back' : 'B'} &middot; <b>Pause</b>: ${on ? 'Start' : 'Esc'}` +
      (on ? '' : ' &middot; <b>Hide this</b>: H');
    els.guideHint.textContent = 'H: keys';
    applyGuide();
    return was;
  }

  // The guide is there until the first game is over, then on demand.
  const GUIDE = 'keyGuide';
  let guideOn = true;
  let guideChosen = false; // by the player, with H: it stays that way
  try {
    guideOn = localStorage.getItem(GUIDE) !== 'off';
    guideChosen = localStorage.getItem(GUIDE) === 'on';
  } catch { /* ignore */ }
  function applyGuide() {
    document.body.classList.toggle('no-guide', !guideOn);
    els.guideHint.style.display = hudShown && !touchVisible && !padMode && !guideOn ? 'block' : 'none';
  }
  function setGuide(on) {
    guideOn = on;
    try { localStorage.setItem(GUIDE, on ? 'on' : 'off'); } catch { /* ignore */ }
    applyGuide();
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.repeat && hudShown && !touchVisible) { guideChosen = !guideOn; setGuide(!guideOn); }
  });
  let inPlay = false;
  function setInPlay(on) {
    if (on === inPlay) return;
    inPlay = on;
    document.body.classList.toggle('in-play', on);
  }

  // ---------- immersion / presentation settings panel (immersion 07 §7.1) ----------
  // A gear button + overlay that is the single home for every immersion toggle.
  // Reads/writes the `settings` object handed in by main.js and routes changes
  // through onSetting(key, value) (which applies + persists them).
  function buildSettingsPanel() {
    if (!settings) return;
    const gear = document.createElement('button');
    gear.id = 'imm-gear';
    gear.textContent = '⚙';
    gear.title = 'Immersion settings';
    gear.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top, 0px));right:calc(10px + env(safe-area-inset-right, 0px));z-index:60;width:38px;'
      + 'height:38px;border-radius:8px;background:rgba(18,18,26,.72);color:#cfe;'
      + 'border:1px solid rgba(255,255,255,.22);font-size:19px;cursor:pointer';
    document.body.appendChild(gear);

    const panel = document.createElement('div');
    panel.id = 'imm-panel';
    panel.style.cssText = 'position:fixed;top:calc(56px + env(safe-area-inset-top, 0px));right:calc(10px + env(safe-area-inset-right, 0px));z-index:60;display:none;'
      + 'width:236px;padding:12px 14px;border-radius:10px;background:rgba(13,13,20,.93);'
      + 'color:#e8eef2;border:1px solid rgba(255,255,255,.18);'
      + 'box-shadow:0 6px 24px rgba(0,0,0,.5);font:13px sans-serif';
    document.body.appendChild(panel);

    const ROWS = [
      { key: 'lightMood', label: 'Lighting', opts: [['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']] },
      { key: 'crowd', label: 'Crowd vol', opts: [[0, 'Off'], [1, 'Low'], [2, 'High']] },
      { key: 'grunts', label: 'Grunts', opts: [[true, 'On'], [false, 'Off']] },
      { key: 'footsteps', label: 'Footsteps', opts: [[true, 'On'], [false, 'Off']] },
      { key: 'haptics', label: 'Haptics', opts: [[true, 'On'], [false, 'Off']] },
      { key: 'replays', label: 'Replays', opts: [[true, 'On'], [false, 'Off']] },
      { key: 'reducedMotion', label: 'Reduced motion', opts: [[false, 'Off'], [true, 'On']] },
      { key: 'captions', label: 'Captions', opts: [[false, 'Off'], [true, 'On']] },
      { key: 'detail', label: 'Detail', opts: [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']] },
      { key: 'postfx', label: 'Bloom (HQ)', opts: [[false, 'Off'], [true, 'On']] },
    ];
    function render() {
      panel.innerHTML = '<div style="font-weight:700;letter-spacing:1px;margin-bottom:8px;'
        + 'color:#9fd">IMMERSION</div>';
      for (const row of ROWS) {
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;justify-content:space-between;align-items:center;'
          + 'margin:7px 0;gap:8px';
        const lab = document.createElement('span');
        lab.textContent = row.label; lab.style.color = '#aab';
        const grp = document.createElement('span');
        grp.style.cssText = 'display:flex;gap:4px';
        for (const [val, txt] of row.opts) {
          const b = document.createElement('button');
          b.textContent = txt;
          const active = settings[row.key] === val;
          b.style.cssText = 'padding:3px 8px;border-radius:6px;cursor:pointer;font-size:12px;'
            + 'border:1px solid rgba(255,255,255,.18);'
            + (active ? 'background:#2f9c6a;color:#fff' : 'background:rgba(255,255,255,.06);color:#bcd');
          b.onclick = () => {
            settings[row.key] = val;
            if (onSetting) onSetting(row.key, val);
            render();
          };
          grp.appendChild(b);
        }
        r.appendChild(lab); r.appendChild(grp); panel.appendChild(r);
      }
    }
    gear.onclick = () => {
      const show = panel.style.display === 'none';
      panel.style.display = show ? 'block' : 'none';
      if (show) render();
    };
    render();
  }
  buildSettingsPanel();

  // source-code link (bottom-right, just below the controls box)
  const srcLink = document.createElement('a');
  srcLink.id = 'src-link';
  srcLink.href = 'https://github.com/ryogrid/tetetennis';
  srcLink.target = '_blank';
  srcLink.rel = 'noopener';
  srcLink.textContent = 'source code';
  hud.appendChild(srcLink);

  // menu tap support: each interactive element carries a string `data-cmd` and
  // an integer `data-arg` (a row/character index, or 0). The logic layer (via
  // menu_cmd) decides what each command does per screen. Results screen taps
  // send a no-arg command to dismiss.
  els.menu.addEventListener('pointerdown', (e) => {
    if (!menuTapHandler) return;
    const el = e.target.closest('[data-cmd]');
    if (el) menuTapHandler(el.dataset.cmd, parseInt(el.dataset.arg || '0', 10), parseInt(el.dataset.arg2 || '0', 10));
    else if (els.menu.dataset.screen === 'results') menuTapHandler('results', 0, 0);
  });

  // ---------- on-screen controls (two-handed phone grip) ----------

  const onKey = onVirtualKey || (() => {});
  const onAxis = onMoveAxis || (() => {});
  els.touchui = div('touchui', hud);

  // analog stick, bottom-left (left thumb): PS-style, knob follows the thumb
  // and returns to centre, feeding a continuous movement vector
  const stick = div('stick', els.touchui);
  const knob = document.createElement('div');
  knob.id = 'stick-knob';
  stick.appendChild(knob);
  let stickPointer = null;
  function stickFromEvent(e) {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const maxR = r.width / 2 - 10;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const dead = maxR * 0.12;
    if (d <= dead) { onAxis(0, 0); return; }
    // +x = screen right, +z = screen down (= backward), matching the old D-pad
    onAxis(dx / maxR, dy / maxR);
  }
  function stickRecenter() {
    knob.style.transform = 'translate(0,0)';
    knob.classList.remove('active');
    onAxis(0, 0);
  }
  stick.addEventListener('pointerdown', (e) => {
    if (stickPointer !== null) return;
    stickPointer = e.pointerId;
    try { stick.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    knob.classList.add('active');
    stickFromEvent(e);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickPointer) stickFromEvent(e);
  });
  const stickRelease = (e) => {
    if (e.pointerId !== stickPointer) return;
    stickPointer = null;
    stickRecenter();
  };
  stick.addEventListener('pointerup', stickRelease);
  stick.addEventListener('pointercancel', stickRelease);

  // single shot button, bottom-right (right thumb): tosses + serves and hits;
  // the shot type used is the one selected in the #tb-shottype picker below
  const shotBtn = div('tb-shot', els.touchui, 'tbtn');
  shotBtn.textContent = 'SHOT';
  shotBtn.addEventListener('pointerdown', (e) => {
    try { shotBtn.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    shotBtn.classList.add('pressed');
    onKey('TouchShot', true);
    e.preventDefault();
  });
  const shotUp = () => { shotBtn.classList.remove('pressed'); onKey('TouchShot', false); };
  shotBtn.addEventListener('pointerup', shotUp);
  shotBtn.addEventListener('pointercancel', shotUp);

  // shot-type picker (mobile): chips just above SHOT. The selection is
  // remembered separately for serve vs stroke (defaults: stroke=flat,
  // serve=topspin/spin); shotCtx (pushed by the logic via setShotContext)
  // decides which one a tap edits and which chip is highlighted.
  const shotSel = { stroke: 'flat', serve: 'topspin' };
  // Shots for the odd moment: used once, then the picker is back at the shot
  // before. There is no serve of these types.
  const ONCE = ['lob', 'drop'];
  let beforeOnce = 'flat';
  let shotCtx = 'stroke';
  const shotTypeBar = div('tb-shottype', els.touchui);
  const shotTypeBtns = {};
  function refreshShotType() {
    const active = shotSel[shotCtx];
    for (const [type, btn] of Object.entries(shotTypeBtns)) {
      btn.classList.toggle('sel', type === active);
    }
    for (const type of ONCE) shotTypeBtns[type].classList.toggle('away', shotCtx === 'serve');
  }
  function selectShot(ctx, type) {
    if (ONCE.includes(type) && !ONCE.includes(shotSel[ctx])) beforeOnce = shotSel[ctx];
    shotSel[ctx] = type;
    if (onSelectShot) onSelectShot(ctx, type);
    refreshShotType();
  }
  function swung(type) {
    if (ONCE.includes(type) && shotSel.stroke === type) selectShot('stroke', beforeOnce);
  }
  for (const [type, label] of [['lob', 'LOB'], ['drop', 'DROP'], ['flat', 'FLAT'], ['topspin', 'TOP'], ['slice', 'SLICE']]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      selectShot(shotCtx, type);
    });
    shotTypeBtns[type] = b;
    shotTypeBar.appendChild(b);
  }
  refreshShotType();
  // The logic calls this each frame with 'serve' (your serve is pending) or
  // 'stroke' (rally); we only touch the DOM when it actually changes.
  function setShotContext(ctx) {
    if (ctx === shotCtx) return;
    shotCtx = ctx;
    refreshShotType();
  }

  // camera + toggle + quit, top-right
  els.tcBar = div('tc-bar', hud);
  const cam = document.createElement('button');
  cam.id = 'tc-cam';
  cam.title = 'Next view: court, high, eye level (B)';
  cam.innerHTML = '<span class="tc-ico">&#127909;</span><span class="tc-cap">VIEW</span>'; // 🎥
  els.cam = cam;
  const toggle = document.createElement('button');
  toggle.id = 'tc-toggle';
  const quit = document.createElement('button');
  quit.id = 'tc-quit';
  quit.innerHTML = '&#10005;';
  els.tcBar.append(cam, toggle, quit);
  els.tcToggle = toggle;

  const stored = localStorage.getItem('touchControls');
  touchVisible = stored !== null
    ? stored === 'on'
    : window.matchMedia('(pointer: coarse)').matches;
  setPad(false);

  function applyTouchVisibility() {
    els.touchui.style.display = hudShown && touchVisible ? 'block' : 'none';
    document.body.classList.toggle('touch-ui', !!touchVisible);
    els.tcBar.style.display = hudShown ? 'flex' : 'none';
    // keyboard-oriented HUD boxes collide with the touch buttons; swap them
    els.shotbar.style.display = hudShown && !touchVisible ? 'flex' : 'none';
    els.controls.style.display = hudShown && !touchVisible ? 'block' : 'none';
    applyGuide();
    if (els.tcToggle) els.tcToggle.innerHTML = touchVisible ? '&#9000;' : '&#127918;';
  }

  toggle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    touchVisible = !touchVisible;
    localStorage.setItem('touchControls', touchVisible ? 'on' : 'off');
    applyTouchVisibility();
  });
  cam.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dismissCamHint();
    onKey('KeyB', true);
    onKey('KeyB', false);
  });
  quit.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onKey('Escape', true);
    onKey('Escape', false);
  });

  // ----- screen 1: consolidated setup (mode + mode-dependent settings) -----
  // Row indices below MUST match Game::setup_rows in logic/game/game.js.mbt.

  // top-down court swatch for the chosen surface (review: setup preview)
  function courtPreview() {
    const t = SURFACE_THEMES.hard;
    const col = '#' + t.court.toString(16).padStart(6, '0');
    return `<div class="court-preview"><div class="cp-label">COURT</div>` +
      `<div class="cp-court" style="background:${col};box-shadow:0 0 0 1px rgba(255,255,255,.12),0 6px 18px ${col}44">` +
      `<i class="cp-line cp-top"></i><i class="cp-line cp-bot"></i><i class="cp-line cp-left"></i>` +
      `<i class="cp-line cp-right"></i><i class="cp-line cp-mid"></i><i class="cp-line cp-net"></i></div>` +
      `<div class="cp-name" style="color:${col}">${t.label}</div></div>`;
  }

  // one selectable option chip (desktop layout / the MODE row): tapping it sets
  // row `rowIdx` to value `optIdx` directly.
  function optChip(rowIdx, optIdx, label, active) {
    return `<span class="mchip${active ? ' on' : ''}" data-cmd="set" data-arg="${rowIdx}" data-arg2="${optIdx}">${label}</span>`;
  }

  // a setup row. `options` is [{name, desc}] (name may be HTML). When `chips`,
  // every option is laid out horizontally (click to pick); otherwise the value
  // is shown between ◂ ▸ arrows that step through the options.
  function optRow(label, rowIdx, focusedRow, options, sel, chips) {
    const selRow = rowIdx === focusedRow;
    const desc = options[sel] ? (options[sel].desc || '') : '';
    const val = chips
      ? options.map((o, i) => optChip(rowIdx, i, o.name, i === sel)).join('')
      : `<span class="sarrow" data-cmd="dec" data-arg="${rowIdx}">&#9666;</span>` +
        `<span class="sval">${options[sel].name}</span>` +
        `<span class="sarrow" data-cmd="inc" data-arg="${rowIdx}">&#9656;</span>`;
    return `<div class="srow${selRow ? ' sel' : ''}${chips ? ' chips' : ''}" data-cmd="row" data-arg="${rowIdx}">
      <div class="srow-label">${label}</div>
      <div class="srow-val">${val}</div>
      <div class="srow-desc">${selRow ? desc : ''}</div>
    </div>`;
  }

  // ----- title screen (option b): branded entry, driven by the MoonBit
  // MenuTitle state. PLAY taps route through the existing menu pointerdown
  // handler (data-cmd="play" -> menuCmd); Enter/Space go through host.input. -----
  function showTitle() {
    els.menu.style.display = 'flex';
    els.menu.dataset.screen = 'title';
    els.menu.innerHTML =
      `<div class="title-screen">` +
      `<div class="ts-court"></div>` +
      `<img class="ts-logo" src="icon-192.png" alt="" width="108" height="108"/>` +
      `<div class="ts-word">tetetennis</div>` +
      `<div class="ts-tag">ARCADE TENNIS</div>` +
      `<div class="startbtn" data-cmd="play" data-arg="0">&#9654; PLAY</div>` +
      `<div class="ts-hint">PRESS ENTER OR TAP</div>` +
      `</div>`;
  }

  function showSetup(mode, row, surface, difficulty, cpuStyle, gamesIdx, assist, hand, feed, shot, depth) {
    els.menu.style.display = 'flex';
    els.menu.dataset.screen = 'setup';
    const isPractice = mode === 1;
    const isOnline = mode === 2;
    // Rows common to all modes come first in the same order (MODE, ASSIST, HAND) so
    // going from one to another doesn't move them; mode-specific rows
    // follow. Indices must match the MoonBit setup_rows() order exactly.
    const rows = [
      // MODE is always chips (reads as a clear choice on any device)
      optRow('MODE', 0, row, online ? [...MODE_OPTIONS, ONLINE_MODE] : MODE_OPTIONS, mode, true),
      optRow('ASSIST', 1, row, ASSIST_OPTIONS, assist, isDesktop),
      optRow('HAND', 2, row, HAND_OPTIONS, hand, isDesktop),
    ];
    if (isPractice) {
      rows.push(optRow('FEED', 3, row, FEED_OPTIONS, feed, isDesktop));
      rows.push(optRow('BALL TYPE', 4, row, feed === 1 ? SERVE_SHOTS : STROKE_SHOTS, shot, isDesktop));
      if (feed === 0) {
        rows.push(optRow('FEED DEPTH', 5, row, DEPTH_OPTIONS, depth, isDesktop));
      }
    } else if (isOnline) {
      rows.push(optRow('GAMES', 3, row, GAMES_OPTIONS, gamesIdx, isDesktop));
    } else {
      rows.push(optRow('DIFFICULTY', 3, row, DIFFICULTIES, difficulty, isDesktop));
      rows.push(optRow('CPU STYLE', 4, row, CPU_STYLES, cpuStyle, isDesktop));
      rows.push(optRow('GAMES', 5, row, GAMES_OPTIONS, gamesIdx, isDesktop));
    }
    const nav = isDesktop
      ? '&uarr;/&darr; row &middot; &larr;/&rarr; or click an option &middot; Enter &rarr; start'
      : '&uarr;/&darr; row &middot; &larr;/&rarr; change &middot; Enter &rarr; start &middot; or tap';
    const badge = isPractice
      ? `<div class="practice-badge"><i></i>NO SCORE &middot; ENDLESS FEED &middot; QUIT ANYTIME</div>`
      : '';
    els.menu.innerHTML =
      `<div class="title">GAME SETUP</div>` + badge +
      `<div class="setup-wrap"><div class="setup">${rows.join('')}</div>` +
      courtPreview() +
      `</div>` +
      `<div class="startbtn" data-cmd="go" data-arg="0">ENTER &rarr; ${isOnline ? 'MAKE OR ENTER A CODE' : 'START'}</div>` +
      `<div class="hint">${nav}</div>`;
  }

  function showResults(win, lose, games, playerWon, difficulty, stats) {
    els.menu.style.display = 'flex';
    els.menu.dataset.screen = 'results';
    // stats: ';'-separated "Label\tYou\tOpp" rows → diverging head-to-head bars
    const youCol = '#e8f24b', oppCol = '#50e678';
    const youName = (win.includes('(You)') ? win : lose.includes('(You)') ? lose : 'You').replace(' (You)', '');
    const oppName = win.includes('(You)') ? lose : win;
    const bars = (stats || '').split(';').filter(Boolean).map((r) => {
      const [label, youRaw, oppRaw] = r.split('\t');
      const yn = parseFloat(youRaw), on = parseFloat(oppRaw);
      const valid = isFinite(yn) && isFinite(on);
      const pct = /%/.test(youRaw + oppRaw);
      const lower = /error|fault/i.test(label);
      const youWins = valid && (lower ? yn < on : yn > on);
      const oppWins = valid && (lower ? on < yn : on > yn);
      const scale = pct ? 100 : Math.max(isFinite(yn) ? yn : 0, isFinite(on) ? on : 0, 1) * 1.15;
      const lw = isFinite(yn) ? Math.min(100, yn / scale * 100) : 0;
      const rw = isFinite(on) ? Math.min(100, on / scale * 100) : 0;
      return `<div class="sbar">` +
        `<div class="sbar-n l${youWins ? ' win' : ''}" style="${youWins ? `color:${youCol}` : ''}">${youRaw}</div>` +
        `<div class="sbar-t"><i style="width:${lw}%;background:${youCol};opacity:${youWins ? 1 : .45}"></i></div>` +
        `<div class="sbar-k">${label}</div>` +
        `<div class="sbar-t r"><i style="width:${rw}%;background:${oppCol};opacity:${oppWins ? 1 : .45}"></i></div>` +
        `<div class="sbar-n r${oppWins ? ' win' : ''}" style="${oppWins ? `color:${oppCol}` : ''}">${oppRaw}</div>` +
      `</div>`;
    }).join('');
    const table = bars
      ? `<div class="sbar-head"><span style="color:${youCol}">${youName} (you)</span>` +
        `<span style="color:${oppCol}">${oppName}</span></div><div class="sbars">${bars}</div>`
      : '';
    els.menu.innerHTML =
      `<div class="title">${playerWon ? 'YOU WIN!' : 'YOU LOSE'}</div>` +
      `<div class="subtitle">${win} d. ${lose} &nbsp; ${games}` +
      `${difficulty ? ` &middot; ${difficulty}` : ''}</div>` +
      table +
      `<button id="rematch-btn" class="menubtn">Rematch (R)</button>` +
      `<div class="hint">Enter or tap: back to menu</div>`;
    const rb = document.getElementById('rematch-btn');
    if (rb) {
      const fire = (e) => {
        e.stopPropagation();
        if (onVirtualKey) { onVirtualKey('KeyR', true); onVirtualKey('KeyR', false); }
      };
      rb.addEventListener('pointerdown', fire);
    }
  }

  function hideMenu() {
    els.menu.style.display = 'none';
  }

  function fireKey(code) {
    if (onVirtualKey) { onVirtualKey(code, true); onVirtualKey(code, false); }
  }

  function showPause() {
    els.menu.style.display = 'flex';
    els.menu.dataset.screen = 'pause';
    els.menu.innerHTML =
      `<div class="title">PAUSED</div>` +
      `<button id="resume-btn" class="menubtn">Resume (Esc)</button>` +
      `<button id="quit-btn" class="menubtn quit">Quit match (Q)</button>` +
      `<div class="hint">Esc or P to resume &middot; Q to quit</div>`;
    const rb = document.getElementById('resume-btn');
    if (rb) rb.addEventListener('pointerdown', (e) => { e.stopPropagation(); fireKey('Escape'); });
    const qb = document.getElementById('quit-btn');
    let armed = false; // require a confirming second click to avoid mis-quits
    if (qb) qb.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (!armed) { armed = true; qb.textContent = 'Click again to quit'; return; }
      fireKey('KeyQ');
    });
  }

  function hidePause() {
    els.menu.style.display = 'none';
  }
  function isPaused() {
    return els.menu.dataset.screen === 'pause' && els.menu.style.display !== 'none';
  }

  // ---------- hud ----------

  // one-time discoverability nudge for the camera/view button: a pulse + a
  // short toast on the first match, until the user finds it (persisted).
  let camHintTimer = null;
  function dismissCamHint() {
    if (els.cam) els.cam.classList.remove('attract');
    if (camHintTimer) { clearTimeout(camHintTimer); camHintTimer = null; }
    try { localStorage.setItem('camHintSeen', '1'); } catch { /* ignore */ }
  }
  function maybeShowCamHint() {
    let seen = false;
    try { seen = localStorage.getItem('camHintSeen') === '1'; } catch { /* ignore */ }
    if (seen || !els.cam) return;
    els.cam.classList.add('attract');
    toast('🎥 VIEW (B): change camera angle', 2600);
    camHintTimer = setTimeout(dismissCamHint, 6000);
  }

  function showHUD() {
    hudShown = true;
    prevScore.shown = false; // don't animate the opening 0-0 of a new match
    els.scoreboard.style.display = 'block';
    applyTouchVisibility();
    if (!document.body.classList.contains('arriving')) maybeShowCamHint();
  }

  function hideHUD() {
    hudShown = false;
    els.scoreboard.style.display = 'none';
    els.banner.style.opacity = 0;
    els.toast.style.opacity = 0;
    hideGauge('toss');
    hideGauge('height');
    hideHitQuality();
    hideMoveHint();
    setRecommendedShot('');
    applyTouchVisibility();
  }

  // games/points are preformatted COMBINED strings from the logic
  // (games "2-1", points "40-0" | "Deuce" | "Ad P" | "TB 3-2"); p/c are the
  // player/cpu names. serveNo is 1 or 2. The logic owns all score formatting,
  // so we split the combined "a-b" strings back onto the two name rows for the
  // familiar two-line scoreboard (deuce/ad/tiebreak fold into both columns).
  // previous split score values, for the broadcast change-animation
  let prevScore = { gp: '', gc: '', pp: '', pc: '', shown: false };

  function splitPair(s) {
    let body = s, prefix = '';
    if (s === 'Deuce') return ['40', '40'];
    if (s === 'Ad P') return ['Ad', '40'];
    if (s === 'Ad C') return ['40', 'Ad'];
    if (s.startsWith('TB ')) { prefix = 'TB'; body = s.slice(3); }
    const [a, b] = body.split('-');
    return [a, b, prefix];
  }
  function updateScore(games, points, p, c, serveNo) {
    const [gp, gc] = splitPair(games);
    const [pp, pc, tb] = splitPair(points);
    els.scoreboard.innerHTML =
      `<div class="sb-head"><span>GMS</span><span>PTS</span></div>` +
      `<div class="row"><b><i class="shirt" style="background:${SHIRTS[0]}"></i>${p}</b><span><i class="sb-g">${gp}</i><i class="sb-p">${pp}</i></span></div>` +
      `<div class="row"><b><i class="shirt" style="background:${SHIRTS[1]}"></i>${c}</b><span><i class="sb-g">${gc}</i><i class="sb-p">${pc}</i></span></div>` +
      (serveNo === 2 ? '<div class="row" style="color:#e8a04b;font-size:12px">2nd serve</div>' : '') +
      (tb === 'TB' ? '<div class="row" style="color:#e8f24b;font-size:12px">Tiebreak</div>' : '');
    if (prevScore.shown && (gp !== prevScore.gp || gc !== prevScore.gc) && guideOn && !guideChosen) setGuide(false);
    // broadcast feel: pop the changed point, flash a won game
    if (prevScore.shown) {
      const gEls = els.scoreboard.querySelectorAll('.sb-g');
      const pEls = els.scoreboard.querySelectorAll('.sb-p');
      if (gp !== prevScore.gp && gEls[0]) gEls[0].classList.add('sb-flash');
      if (gc !== prevScore.gc && gEls[1]) gEls[1].classList.add('sb-flash');
      if (pp !== prevScore.pp && pEls[0]) pEls[0].classList.add('sb-pop');
      if (pc !== prevScore.pc && pEls[1]) pEls[1].classList.add('sb-pop');
    }
    prevScore = { gp, gc, pp, pc, shown: true };
  }

  // Latest dramatic situation of the upcoming point ("match"|"break"|"deuce"|
  // "normal"). Drives the BREAK/SET/MATCH-POINT moment overlay, shown briefly at
  // serve setup so it never occludes the live rally. (immersion 06 §6.2)
  let currentSituation = 'normal';
  let bigMomentTimer = null;
  function pointSituation(kind) {
    currentSituation = kind || 'normal';
    if (kind === 'match' || kind === 'break') {
      els.bigmoment.textContent = kind === 'match' ? 'MATCH POINT' : 'BREAK POINT';
      els.bigmoment.className = kind === 'match' ? 'bm-match' : 'bm-break';
      els.bigmoment.style.display = 'block';
      els.bigmoment.style.animation = 'none';
      void els.bigmoment.offsetWidth; // reflow to retrigger the animation
      els.bigmoment.style.animation = '';
      if (bigMomentTimer) clearTimeout(bigMomentTimer);
      bigMomentTimer = setTimeout(() => { els.bigmoment.style.display = 'none'; }, 2200);
    } else {
      els.bigmoment.style.display = 'none';
    }
  }
  // The strip shown while the picture comes down into the stadium; '' takes it away.
  function arrival(setup) {
    document.body.classList.toggle('arriving', !!setup);
    if (!setup) { maybeShowCamHint(); return; }
    dismissToast();
    const [difficulty, style, games] = setup.split(',').map(Number);
    els.arrival.innerHTML = `<b><i class="shirt" style="background:${SHIRTS[0]}"></i>Player</b><em>vs</em>`
      + `<b><i class="shirt" style="background:${SHIRTS[1]}"></i>Opponent</b>`
      + `<span>${[DIFFICULTIES[difficulty].name, CPU_STYLES[style].name].join(' &middot; ')} &middot; first to ${[2, 4, 6][games]} games</span>`;
  }
  const dismissToast = () => { els.toast.style.opacity = 0; };
  function getSituation() { return currentSituation; }

  // Accessibility: reduced-motion toggle + brief captions for audio-only events,
  // and a one-time first-run onboarding card. (immersion 07 §7.2 / §7.4)
  function setReducedMotion(on) { document.body.classList.toggle('reduced-motion', !!on); }
  /** A line about the other side of an online match, until it changes; '' = none. */
  function onlineNote(text) {
    els.onlineNote.textContent = text;
    els.onlineNote.style.display = text ? 'block' : 'none';
  }
  let captionTimer = null;
  function caption(text) {
    els.caption.textContent = text;
    els.caption.style.display = 'block';
    if (captionTimer) clearTimeout(captionTimer);
    captionTimer = setTimeout(() => { els.caption.style.display = 'none'; }, 1400);
  }
  let closeIntro = () => {};
  /** What is asking for input: 'intro', a menu ('title' | 'setup' | 'pause' | 'results'), or '' in play. */
  function screen() {
    if (els.intro.style.display === 'flex') return 'intro';
    return els.menu.style.display !== 'none' ? els.menu.dataset.screen || '' : '';
  }
  function pressQuit() {
    const qb = document.getElementById('quit-btn');
    if (qb) qb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  }
  function maybeShowIntro() {
    let seen = false;
    try { seen = localStorage.getItem('seenIntro') === '1'; } catch { /* ignore */ }
    if (seen) return;
    els.intro.innerHTML = '<div class="card"><h2>Welcome</h2>'
      + (touchVisible
        ? '<p>Left thumb: move. Right thumb: hold SHOT to charge, release to hit. Pick the shot above it.</p>'
        + '<p>Keep the stick pushed when you release: that is where the ball goes.</p>'
        : '<p>Arrow keys to move. Hold Z / X / C / V to charge a shot, release to hit.</p>'
        + '<p>Hold an arrow key when you release: that is where the ball goes.</p>')
      + '<p>A gamepad works too.</p>'
      + '<p>Tap ⚙ (top-right) for immersion settings, ⤓ CLIP to save a highlight.</p>'
      + '<button id="intro-ok">Got it</button></div>';
    els.intro.style.display = 'flex';
    const dismiss = () => {
      closeIntro = () => {};
      els.intro.style.display = 'none';
      els.intro.onclick = null;
      window.removeEventListener('keydown', onKey, true);
      try { localStorage.setItem('seenIntro', '1'); } catch { /* ignore */ }
    };
    function onKey(e) { e.preventDefault(); e.stopImmediatePropagation(); dismiss(); }
    // dismiss on the button, on clicking anywhere in the overlay, or any key
    els.intro.querySelector('#intro-ok').onclick = (e) => { e.stopPropagation(); dismiss(); };
    els.intro.onclick = dismiss;
    closeIntro = dismiss;
    window.addEventListener('keydown', onKey, true);
  }

  // Hawk-Eye close-call inset: a zoomed top-down view of the nearest line with
  // the ball mark offset by its true margin, plus an IN/OUT verdict. Driven by
  // host_close_call when a bounce lands within ~10 cm of a boundary. (06 §6.6)
  let hawkTimer = null;
  function hawkEye(x, z, isIn) {
    const SL = 4.115, BL = 11.885;
    const dxs = Math.abs(x) - SL; // signed dist to sideline (+ outside)
    const dzs = Math.abs(z) - BL; // signed dist to baseline
    const vertical = Math.abs(dxs) <= Math.abs(dzs); // nearest = sideline?
    const margin = vertical ? dxs : dzs;
    const off = Math.max(-55, Math.min(55, margin * 700)); // px per metre, clamped
    const cm = (Math.abs(margin) * 100).toFixed(1);
    const dot = `<circle r="9" fill="#e9f24a" stroke="#222" stroke-width="1.5"`;
    const svg = vertical
      ? `<svg viewBox="0 0 120 120" width="120" height="120"><rect width="120" height="120" fill="#0a3a18"/>`
        + `<line x1="60" y1="6" x2="60" y2="114" stroke="#fff" stroke-width="6"/>`
        + `${dot} cx="${(60 + off).toFixed(1)}" cy="60"/></svg>`
      : `<svg viewBox="0 0 120 120" width="120" height="120"><rect width="120" height="120" fill="#0a3a18"/>`
        + `<line x1="6" y1="60" x2="114" y2="60" stroke="#fff" stroke-width="6"/>`
        + `${dot} cx="60" cy="${(60 + off).toFixed(1)}"/></svg>`;
    els.hawkeye.innerHTML = `<div class="he-head">HAWK-EYE</div>${svg}`
      + `<div class="he-verdict ${isIn ? 'he-in' : 'he-out'}">${isIn ? 'IN' : 'OUT'} · ${cm} cm</div>`;
    els.hawkeye.style.display = 'block';
    els.hawkeye.style.animation = 'none';
    void els.hawkeye.offsetWidth;
    els.hawkeye.style.animation = '';
    if (hawkTimer) clearTimeout(hawkTimer);
    hawkTimer = setTimeout(() => { els.hawkeye.style.display = 'none'; }, 2600);
  }

  // practice HUD: replace the scoreboard with a single feed-settings read-out
  function practiceHud(label) {
    els.scoreboard.innerHTML =
      `<div class="row"><b>PRACTICE</b></div>` +
      `<div class="row" style="color:#e8f24b;font-size:13px">${label}</div>`;
  }

  function banner(text) {
    const ms = 1300;
    els.banner.textContent = text;
    els.banner.style.opacity = 1;
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { els.banner.style.opacity = 0; }, ms);
  }

  let noteEl = null; // what was wrong with the last contact; outlives the next toast
  let noteUntil = 0;

  function toast(text, ms = 1600) {
    els.toast.textContent = text;
    if (noteEl && performance.now() < noteUntil) els.toast.appendChild(noteEl);
    els.toast.style.opacity = 1;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.style.opacity = 0; }, ms);
  }

  // The player's own stroke: name and pace, below it what cost the contact most
  // (note; '' = nothing) and, where there is no gauge, the quality q (0..100, -1 =
  // the ball was not met).
  const pressedEarly = 'WAIT FOR THE BOUNCE';
  function contact(label, kmh, note, q) {
    noteEl = null;
    toast(q < 0 ? label : `${label} · ${Math.round(kmh)} km/h`, 1300);
    const words = [];
    if (q >= 0 && touchVisible) words.push(`CONTACT ${q}`);
    if (note) words.push(note);
    if (!label) words.push(pressedEarly);
    if (words.length) {
      const n = document.createElement('span');
      n.className = note === '' || note === 'PERFECT' ? 'note good' : 'note';
      n.textContent = words.join(' · ');
      els.toast.appendChild(n);
      noteEl = n;
      noteUntil = performance.now() + 1300;
    }
    if (q >= 0) hitQuality(q);
  }

  function flashShot(type) {
    // keyboard shot bar shows the type; touch has a single shot button
    const ids = ['sb-' + type, 'tb-shot'];
    for (const id of ids) {
      const el = id && document.getElementById(id);
      if (!el) continue;
      el.classList.add('flash');
      if (flashTimers[id]) clearTimeout(flashTimers[id]);
      flashTimers[id] = setTimeout(() => el.classList.remove('flash'), 350);
    }
  }

  // Highlight the suggested shot on the keyboard shot bar. type '' clears.
  const RECOMMEND_IDS = {
    flat: ['sb-flat'],
    topspin: ['sb-topspin'],
    slice: ['sb-slice'],
    drop: ['sb-drop'],
    lob: ['sb-lob'],
  };
  function setRecommendedShot(type) {
    if (type === recommendedShot) return;
    recommendedShot = type;
    for (const key of Object.keys(RECOMMEND_IDS)) {
      const on = key === type;
      for (const id of RECOMMEND_IDS[key]) {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('recommend', on);
      }
      shotTypeBtns[key].classList.toggle('hint', on);
    }
  }

  function serveSpeedToast(kmh) {
    toast(`Serve: ${Math.round(kmh)} km/h`, 1600);
  }

  // serve type + speed combined, shown when the user serves
  function serveInfo(ty, kmh) {
    toast(`${ty} SERVE · ${Math.round(kmh)} km/h`, 1700);
  }

  // hitting-point quality 0..100 on the left, on non-serve hits. Colour ramps
  // red → amber → green; auto-hides shortly after the hit.
  let hqTimer = null;
  function hitQuality(q) {
    const v = Math.max(0, Math.min(100, Math.round(q)));
    const hue = 120 * (v / 100); // 0 = red, 120 = green
    const col = `hsl(${hue}, 85%, 55%)`;
    els.hqNum.textContent = v;
    els.hqNum.style.color = col;
    els.hqFill.style.height = `${v}%`;
    els.hqFill.style.background = col;
    els.hitquality.style.opacity = 1;
    if (hqTimer) clearTimeout(hqTimer);
    hqTimer = setTimeout(() => { els.hitquality.style.opacity = 0; }, 1100);
  }
  function hideHitQuality() {
    if (hqTimer) clearTimeout(hqTimer);
    els.hitquality.style.opacity = 0;
  }

  // ---------- unified gauges (toss / timing / height) ----------
  // frac/lo/hi in [0,1]. toss + height are VERTICAL (measured from the bottom);
  // timing is the HORIZONTAL meter (left-to-right). good => the dot snaps green.

  function gauge(name, frac, lo, hi, good) {
    const f = Math.max(0, Math.min(1, frac));
    if (name === 'toss') {
      if (!gaugeShown.toss) { els.tossgauge.style.display = 'block'; gaugeShown.toss = true; }
      els.tgBand.style.bottom = `${(lo * 100).toFixed(1)}%`;
      els.tgBand.style.height = `${((hi - lo) * 100).toFixed(1)}%`;
      els.tgDot.style.bottom = `${(f * 100).toFixed(1)}%`;
      els.tgDot.classList.toggle('sweet', !!good);
    } else if (name === 'power') {
      if (!gaugeShown.power) { els.powermeter.style.display = 'block'; gaugeShown.power = true; }
      els.pmBand.style.left = `${(lo * 100).toFixed(1)}%`;
      els.pmBand.style.width = `${((hi - lo) * 100).toFixed(1)}%`;
      els.pmDot.style.left = `${(f * 100).toFixed(1)}%`;
      els.pmDot.classList.toggle('good', !!good);
    }
  }

  function hideGauge(name) {
    if (!gaugeShown[name]) return;
    gaugeShown[name] = false;
    if (name === 'toss') els.tossgauge.style.display = 'none';
    else if (name === 'power') els.powermeter.style.display = 'none';
  }

  // The on-screen move-assist arrow has been removed; keep no-op stubs so any
  // stale FFI binding stays harmless.
  function moveHint() {}
  function hideMoveHint() {}

  applyTouchVisibility();
  hideHUD();

  // Last, when everything above is there: its words depend on the controls in use.
  maybeShowIntro();

  return {
    setMenuTapHandler(fn) { menuTapHandler = fn; },
    showTitle,
    showSetup,
    showPause, hidePause, isPaused, onlineNote,
    showResults, hideMenu,
    showHUD, hideHUD, updateScore, practiceHud,
    banner, toast, contact, swung, flashShot, serveSpeedToast, serveInfo, setRecommendedShot,
    setShotContext,
    gauge, hideGauge,
    hitQuality, hideHitQuality,
    moveHint, hideMoveHint,
    arrival, games: () => `${prevScore.gp}-${prevScore.gc}`,
    pointSituation, getSituation, hawkEye,
    setReducedMotion, caption,
    setPad, setInPlay, isInPlay: () => inPlay, screen, pressQuit, closeIntro: () => closeIntro(),
  };
}
