// An online match, seen from the page: the two players meet by a code, then the logic
// layers of the two browsers talk to each other over a link (design_docs/online-match.md).
import { createLink } from './link.js';
import { createPeer } from './peer.js';
import { createOnlinePanel } from './panel.js';

const PROTOCOL = 1; // both sides have to speak the same version of the game
const PULSE = 25; // ms
const PATIENCE = 8000; // ms to wait for a direct connection before the match starts anyway
const GONE = 180000; // ms of silence after which the other side has left
const FRAME = 0.02; // s that a message waits for the next picture, both ways together
const ANSWER = 15000; // ms to wait for the matchmaking service
const CODE_WAIT = 30 * 60000; // ms that a code is good for (convex/rooms.js)

const REASONS = {
  none: 'There is no match with this code. Check it, or ask for a new one.',
  full: 'Somebody has already joined this match.',
  busy: 'Too many matches are being set up right now. Try again in a minute.',
  old: 'The two games are not the same version. Reload the page on both sides.',
  left: 'Your opponent has left the match.',
  lost: 'The connection to your opponent is lost.',
  broken: 'The two games no longer agree on the score, so the match cannot go on.',
  expired: 'Nobody has used the code in time. Make a new one.',
  service: 'The matchmaking service cannot be reached. Check your connection.',
};

/** The client of the service tries for ever by itself, so somebody has to lose patience. */
const inTime = (promise) => Promise.race([
  promise, new Promise((_, no) => { setTimeout(() => no(new Error('no answer')), ANSWER); }),
]);

/**
 * getLogic() -> the logic layer; makeRelay() -> Promise of a relay (see relay.js).
 * onNote(text) shows a line; onCut() is called when a match ends before its time.
 */
export function createOnline({ getLogic, makeRelay, onNote, onCut }) {
  let session = null;
  let wish = { games: 6, left: false };
  const panel = createOnlinePanel({
    onCreate: () => begin(''),
    onJoin: (code) => begin(code),
    onBack: () => { stop(false); getLogic().onlineCancel(); },
  });

  /** End the session. tell = the other side is still there and should know. */
  function stop(tell) {
    const s = session;
    if (!s) return;
    session = null;
    clearTimeout(s.expiry);
    if (tell && s.link) s.link.send('bye');
    // a moment for the last message to get out, more than once if need be
    setTimeout(async () => {
      clearInterval(s.timer);
      if (s.unwatch) s.unwatch();
      if (s.peer) s.peer.close();
      if (!s.relay) return;
      try {
        // the room may only just be on its way
        const room = s.room || (await inTime(s.asked)).room;
        if (room) await inTime(s.relay.leave(room, s.key));
      } catch { /* it is cleared away in time */ }
      s.relay.close();
    }, tell ? 400 : 0);
  }

  /** The other side is gone, or it cannot go on. */
  function end(reason) {
    if (!session) return;
    // a match that was won stays, with its statistics: only the rematch is gone
    const { playing } = session;
    const stays = playing && getLogic().onlineWasPlayed();
    stop(reason !== 'left' && reason !== 'service');
    if (playing && !stays) onCut();
    if (playing) getLogic().onlineOver();
    if (stays) onNote(REASONS[reason]);
    else panel.message(REASONS[reason]);
  }

  async function begin(code) {
    stop(false);
    const s = { host: !code, key: crypto.randomUUID(), playing: false, met: false };
    session = s;
    if (code) panel.busy('Looking for the match...');
    else panel.busy('Making a code...');
    try {
      const relay = await makeRelay();
      if (session !== s) { relay.close(); return; } // given up meanwhile
      s.relay = relay;
      s.asked = code ? relay.join(code, s.key) : relay.open(s.key);
      const answer = await inTime(s.asked);
      if (session !== s) return;
      if (answer.error) {
        stop(false);
        if (code && answer.error !== 'busy') panel.join(REASONS[answer.error] || REASONS.service, code);
        else panel.message(REASONS[answer.error] || REASONS.service);
        return;
      }
      s.room = answer.room;
      if (s.host) {
        panel.code(answer.code);
        s.expiry = setTimeout(() => { if (!s.met) end('expired'); }, CODE_WAIT);
      }
    } catch (e) {
      console.warn('online match:', e);
      if (session === s) end('service');
      return;
    }
    s.unwatch = s.relay.watch(s.room, s.key, (view) => {
      if (session !== s) return;
      if (!view) {
        // the room is cleared away in the end; a match that runs directly goes on
        s.gone = true;
        if (!(s.link && s.link.isDirect())) end(s.met ? 'left' : 'expired');
        return;
      }
      if (view.met && !s.met) meet(s);
      if (view.body && s.link) s.link.receive(view.body, 'relay');
    });
  }

  /** Both are in the room: open the line. */
  function meet(s) {
    s.met = true;
    s.metAt = performance.now();
    panel.busy('Connecting to your opponent...');
    s.link = createLink({
      now: () => performance.now(),
      direct: (text) => s.peer.send(text),
      relay: (text) => { s.relay.put(s.room, s.key, text).catch((e) => console.warn('relay:', e)); },
      onMessage: (kind, text, data) => hear(s, kind, text, data),
    });
    s.peer = createPeer({
      host: s.host,
      signal: (text) => s.link.send('rtc', text),
      onPacket: (text) => { if (session === s) s.link.receive(text, 'direct'); },
    });
    s.link.send('hello', '', [PROTOCOL, wish.left ? 1 : 0, wish.games]);
    s.timer = setInterval(() => pulse(s), PULSE);
  }

  function pulse(s) {
    s.link.pulse();
    if (session !== s) return; // only the goodbye is still to be sent
    if (s.gone && !s.link.isDirect()) { end('left'); return; }
    const way = s.link.isDirect() ? 'direct connection (WebRTC)' : 'by way of Convex';
    if (way !== s.way) { s.way = way; console.info('online match:', way); }
    s.peer.check(s.link.isDirect());
    if (s.playing) {
      const down = s.link.isDown();
      if (down !== s.down) { s.down = down; getLogic().onlineHold(down); }
    } else if (s.host && s.foe && (s.link.isDirect() || performance.now() - s.metAt > PATIENCE)) {
      const hostFirst = Math.random() < 0.5;
      s.link.send('start', '', [hostFirst ? 0 : 1, wish.games]);
      play(s, hostFirst, wish.games);
    }
    if (s.link.silence() > GONE) end('lost');
    else if (s.link.isFull()) end('broken');
  }

  function play(s, first, games) {
    s.playing = true;
    panel.hide();
    getLogic().onlineStart(first, games, s.foe.left);
  }

  function hear(s, kind, text, data) {
    if (session !== s) return;
    if (kind === 'rtc') {
      s.peer.hear(text);
    } else if (kind === 'hello') {
      if (data[0] !== PROTOCOL) { end('old'); return; }
      s.foe = { left: data[1] === 1 };
    } else if (kind === 'start') {
      if (!s.host && s.foe && !s.playing && [2, 4, 6].includes(data[1])) play(s, data[0] === 1, data[1]);
    } else if (kind === 'bye') {
      end('left');
    } else if (s.playing) {
      getLogic().onlineMessage(kind, text, data);
    }
  }

  // a page that is closed says goodbye if there is still time
  window.addEventListener('pagehide', () => { if (session && session.link) session.link.send('bye'); });

  return {
    // ---- called by the logic layer ----
    open(games, left) {
      wish = { games, left };
      panel.choose();
    },
    send(kind, text, data) {
      if (!session || !session.link) return;
      if (kind === 'place') session.link.place(data);
      else session.link.send(kind, text, data);
    },
    rtt: () => (session && session.link ? session.link.rtt() + FRAME : 0),
    note: onNote,
    leave: () => stop(true),
    broken: () => setTimeout(() => end('broken')), // not in the middle of a step
    // ---- called by the page ----
    isOn: () => !!session && session.playing,
    /** For a look behind the scenes: 'direct' or 'relay', and the round trip in ms. */
    status: () => (session && session.link
      ? { way: session.link.isDirect() ? 'direct' : 'relay', rtt: Math.round(session.link.rtt() * 1000) }
      : null),
  };
}
