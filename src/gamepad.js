// Gamepad: turns the buttons and the stick of a standard pad into the same key
// codes and movement as the keyboard, so nothing behind it knows the difference.
//
//   match  stick or cross: move and aim · A flat · B topspin · X slice · Y lob ·
//          right shoulder: drop · Back: view · Start: pause
//   menus  cross or stick: choose · A or Start: go · results: Y rematch ·
//          pause: X twice quits
const DEAD = 0.15; // stick drift
const TILT = 0.55; // the stick counts as a press of the cross in a menu from here on

const ARROWS = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
const MATCH = { 0: 'KeyZ', 1: 'KeyX', 2: 'KeyC', 3: 'KeyS', 5: 'KeyV', 7: 'KeyV', 8: 'KeyB', 9: 'Escape', ...ARROWS };
const MENU = {
  title: { 0: 'Enter', 9: 'Enter' },
  setup: { 0: 'Enter', 9: 'Enter', ...ARROWS },
  results: { 0: 'Enter', 9: 'Enter', 3: 'KeyR' },
  pause: { 0: 'Escape', 9: 'Escape', 2: 'quit' },
  intro: { 0: 'ok', 1: 'ok', 2: 'ok', 3: 'ok', 9: 'ok' },
};
const SETTLE = 800; // ms before the results listen, so that skipping a replay does not skip them

/** The stick without its dead zone, 0..1 in length. */
export function stick(x, y) {
  const n = Math.hypot(x, y);
  if (!(n > DEAD)) return { x: 0, z: 0 };
  const k = Math.min(1, (n - DEAD) / (0.95 - DEAD)) / n;
  return { x: x * k, z: y * k };
}

export function createGamepad({ input, screen, onUse, onQuit, onIntro, onLost, pads = () => navigator.getGamepads() }) {
  let where = null; // the screen the buttons were last read for
  let since = 0;
  let index = -1; // the pad in use
  const down = new Set(); // buttons (and stick directions) held
  let ignore = new Set(); // held since another screen: not meant for this one

  function release() {
    input.setPad(new Set(), { x: 0, z: 0 });
    ignore = new Set([...down]);
  }

  function find() {
    let list = [];
    try { list = [...pads()].filter((p) => p && p.connected && p.mapping === 'standard'); } catch { /* not supported */ }
    // the one last used, unless somebody picks up another
    const busy = list.find((p) => p.buttons.some((b) => b.pressed) || Math.hypot(p.axes[0], p.axes[1]) > TILT);
    return list.find((p) => p.index === index) && !(busy && busy.index !== index)
      ? list.find((p) => p.index === index) : busy || null;
  }

  window.addEventListener('blur', release);

  return {
    /** Read the pad once per frame, before anything asks the input. */
    poll(now) {
      const pad = find();
      if (!pad) {
        if (index >= 0) { // unplugged, or out of battery
          index = -1;
          down.clear();
          release();
          onLost();
        }
        return;
      }
      index = pad.index;
      const at = screen();
      if (at !== where) { where = at; since = now; release(); }
      const held = new Set();
      pad.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) held.add(i); });
      const move = stick(pad.axes[0] || 0, pad.axes[1] || 0);
      if (at) { // in a menu the stick is another cross
        if (move.z < -TILT) held.add(12);
        else if (move.z > TILT) held.add(13);
        else if (move.x < -TILT) held.add(14);
        else if (move.x > TILT) held.add(15);
      }
      const fresh = [...held].filter((i) => !down.has(i));
      down.clear();
      for (const i of held) down.add(i);
      for (const i of [...ignore]) if (!held.has(i)) ignore.delete(i);
      if (fresh.length || (!at && (move.x || move.z))) onUse();
      if (at === 'results' && now - since < SETTLE) {
        for (const i of held) ignore.add(i);
        return;
      }
      const map = at ? MENU[at] || {} : MATCH;
      const codes = new Set();
      for (const i of held) {
        if (ignore.has(i) || !map[i]) continue;
        if (map[i] === 'quit') { if (fresh.includes(i)) onQuit(); } else if (map[i] === 'ok') {
          if (fresh.includes(i)) onIntro();
        } else codes.add(map[i]);
      }
      input.setPad(codes, at ? { x: 0, z: 0 } : move);
    },
  };
}
