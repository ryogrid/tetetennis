// Keyboard state: held keys + per-frame edge-triggered presses. PULL model:
// the MoonBit logic queries this each frame (moveX/moveZ/wasPressed/shotKey).
// Adapted from old/src/input.js; moveVec() split into moveX()/moveZ(), and
// shotKeyPressed() (null|'flat'|...) -> shotKey() ('' | 'flat' | ...).
const ALIASES = {
  KeyJ: 'KeyZ', KeyK: 'KeyX', KeyL: 'KeyC',
};

export function createInput(onFirstInput) {
  const down = new Set();
  const pressed = new Set();
  // analog movement (touch joystick): used in place of the arrow keys when active
  const axis = { x: 0, z: 0, active: false };
  // the gamepad (see gamepad.js): key codes it holds, and its stick
  let padDown = new Set();
  let padAxis = { x: 0, z: 0 };
  let hapticsEnabled = true; // contact-feel rumble/vibrate (immersion 06 §6.7)
  // Touch shot-type selection (mobile): the on-screen picker's buttons pick these
  // instead of a random choice. Serve and stroke are remembered independently
  // (defaults: stroke=flat, serve=spin/topspin). Session-only; reset on reload.
  let touchStrokeType = 'flat';
  let touchServeType = 'topspin';

  function norm(code) { return ALIASES[code] || code; }

  const held = (code) => down.has(code) || padDown.has(code);

  // Browsers let sound start only from a key, a click or a touch, and not every
  // time: ask again on each one until it runs.
  function firstInput() { if (onFirstInput) onFirstInput(); }

  window.addEventListener('pointerdown', firstInput);

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    firstInput();
    const code = norm(e.code);
    down.add(code);
    pressed.add(code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    down.delete(norm(e.code));
  });
  window.addEventListener('blur', () => down.clear());

  // movement vector in court coords for the human (+x right on screen, -z
  // toward the net): the analog joystick when active, else the arrow keys
  function moveVec() {
    if (axis.active) {
      let { x, z } = axis;
      const m = Math.hypot(x, z);
      if (m > 1) { x /= m; z /= m; }
      return { x, z };
    }
    if (padAxis.x || padAxis.z) return padAxis;
    let x = 0, z = 0;
    if (held('ArrowLeft')) x -= 1;
    if (held('ArrowRight')) x += 1;
    if (held('ArrowUp')) z -= 1;
    if (held('ArrowDown')) z += 1;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    return { x, z };
  }

  return {
    isDown: held,
    wasPressed: (code) => pressed.has(code),
    moveX() { return moveVec().x; },
    moveZ() { return moveVec().z; },
    // "" if none, else 'flat' | 'topspin' | 'slice' | 'drop' | 'lob'
    shotKey() {
      if (pressed.has('KeyZ')) return 'flat';
      if (pressed.has('KeyX')) return 'topspin';
      if (pressed.has('KeyC')) return 'slice';
      if (pressed.has('KeyV')) return 'drop';
      if (pressed.has('KeyS')) return 'lob';
      return '';
    },
    // currently-held shot key (hold-to-charge); '' if none
    shotHeld() {
      if (held('KeyZ')) return 'flat';
      if (held('KeyX')) return 'topspin';
      if (held('KeyC')) return 'slice';
      if (held('KeyV')) return 'drop';
      if (held('KeyS')) return 'lob';
      return '';
    },
    // on-screen buttons synthesize the same key codes as the keyboard
    setVirtualKey(code, isDown) {
      firstInput();
      if (isDown) {
        if (!down.has(code)) pressed.add(code);
        down.add(code);
      } else {
        down.delete(code);
      }
    },
    // touch-selected shot types (mobile picker); read by the logic in
    // place of the old random pick. Strings match shotKey(): 'flat'|'topspin'|'slice'.
    touchStroke() { return touchStrokeType; },
    touchServe() { return touchServeType; },
    setTouchStroke(t) { touchStrokeType = t; },
    setTouchServe(t) { touchServeType = t; },
    // analog movement from the touch joystick (court coords); (0,0) = released
    setMoveAxis(x, z) {
      firstInput();
      axis.x = x; axis.z = z;
      axis.active = Math.hypot(x, z) > 0.001;
    },
    // what the gamepad holds now, as key codes, and its stick
    setPad(codes, move) {
      for (const c of codes) if (!padDown.has(c)) { pressed.add(c); firstInput(); }
      padDown = codes;
      padAxis = move;
    },
    endFrame() { pressed.clear(); },
    /** Any key or button that means "go on". Escape does too, and still pauses. */
    goOn() {
      return ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyS', 'Enter', 'Space', 'Escape', 'TouchShot'].some((c) => pressed.has(c));
    },
    any() { return pressed.size > 0; },
    dropShots() { // forget every press but Escape
      for (const c of [...pressed]) if (c !== 'Escape') pressed.delete(c);
    },
    // Contact-feel haptics scaled by hit quality (0..100). Mobile vibrate +
    // any connected gamepad's rumble actuator, queried on demand. Degrades
    // silently where unsupported (e.g. iOS Safari has no navigator.vibrate).
    // (immersion 06 §6.7)
    haptic(q) {
      if (!hapticsEnabled) return;
      const inten = Math.max(0, Math.min(1, (q || 0) / 100));
      const dur = Math.round(8 + inten * 28); // 8..36 ms
      try { if (navigator.vibrate) navigator.vibrate(dur); } catch { /* unsupported */ }
      try {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (const p of pads) {
          if (!p) continue;
          const act = p.vibrationActuator || (p.hapticActuators && p.hapticActuators[0]);
          if (act && act.playEffect) {
            act.playEffect('dual-rumble', {
              duration: dur + 30,
              strongMagnitude: 0.25 + inten * 0.55,
              weakMagnitude: 0.2 + inten * 0.5,
            });
          } else if (act && act.pulse) {
            act.pulse(0.3 + inten * 0.6, dur + 30);
          }
        }
      } catch { /* no gamepad / unsupported */ }
    },
    setHaptics(on) { hapticsEnabled = !!on; },
  };
}
