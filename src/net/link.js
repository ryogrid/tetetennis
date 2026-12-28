// The line between the two computers of an online match: messages that all arrive, once
// and in order, and the player's place, of which only the latest counts.
//
// There are two ways for a packet: the direct connection, which may lose or reorder
// packets, and the relay (Convex), which shows the other side the last packet only. Both
// are served by the same trick: a packet carries every message that the other side has not
// confirmed yet, so it never matters which packets got through or which way they came. A
// match can change from the one way to the other between two shots.
//
// No timers and no network in here: the owner calls pulse() and hands packets in and out.

const RESEND = 50; // ms until an unconfirmed message goes out again on the direct way
const ALIVE = { direct: 500, relay: 5000 }; // ms between signs of life
const DIRECT_LOST = 2500; // ms of silence after which the direct way is given up
const TURNING = 1500; // ms between signs of life on the relay when it has just taken over
const RELAY_GAP = 250; // ms between packets on the relay when nothing is urgent
const DOWN = { direct: 3500, relay: 12000 }; // ms of silence that stop the match
const MAX_PACKET = 60000; // characters
const MAX_WAITING = 300; // messages; far more than a match ever leaves unconfirmed

/**
 * now(): ms. direct(text) -> bool sends on the direct way, false = there is none.
 * relay(text) puts a packet on the relay. onMessage(kind, text, data) hands over a message.
 */
export function createLink({ now, direct, relay, onMessage }) {
  let sent = 0; // number of the last message
  let waiting = []; // [number, kind, text, data], not confirmed yet
  let heard = 0; // number of the last message of the other side
  let place = null; // [number, data]
  let placeNo = 0;
  let placeHeard = 0;
  let theirs = null; // their clock in their last packet, and when it came
  let owes = false; // something is to be confirmed
  let rtt = 0.1;
  let rttKnown = false;
  const born = now();
  const at = { sentDirect: -1e9, sentRelay: -1e9, heard: born, heardDirect: -1e9 };

  const isDirect = () => now() - at.heardDirect < DIRECT_LOST;
  const wasDirect = () => now() - at.heardDirect < DOWN.relay;

  function packet() {
    const t = now();
    return JSON.stringify({
      a: heard,
      m: waiting,
      p: place,
      t,
      e: theirs ? [theirs.t, t - theirs.at] : null,
    });
  }

  function flush(urgent) {
    const t = now();
    const text = packet();
    const went = direct(text);
    if (went) at.sentDirect = t;
    // the direct way counts as open once something came in on it
    if (!isDirect() && (urgent || t - at.sentRelay >= RELAY_GAP)) {
      relay(text);
      at.sentRelay = t;
      place = null;
      owes = false;
    } else if (went && isDirect()) {
      place = null;
      owes = false;
    }
  }

  return {
    send(kind, text = '', data = []) {
      waiting.push([++sent, kind, text, data]);
      flush(true);
    },
    /** Where the player is; an older place that has not gone out yet is forgotten. */
    place(data) {
      place = [++placeNo, data];
      flush(false);
    },
    /** A packet came in. */
    receive(text, way) {
      if (text.length > MAX_PACKET) return;
      let p;
      try { p = JSON.parse(text); } catch { return; }
      if (!p || !Array.isArray(p.m) || !Number.isFinite(p.t)) return;
      const t = now();
      at.heard = t;
      if (way === 'direct') {
        if (!isDirect()) rttKnown = false; // another way, another time
        at.heardDirect = t;
      }
      if (!theirs || p.t > theirs.t) {
        theirs = { t: p.t, at: t };
        if (Array.isArray(p.e)) {
          const trip = (t - p.e[0] - p.e[1]) / 1000;
          if (trip >= 0 && trip < 5) {
            rtt = rttKnown ? rtt + (trip - rtt) * 0.2 : trip;
            rttKnown = true;
          }
        }
      }
      waiting = waiting.filter((m) => m[0] > p.a);
      if (p.m.length) owes = true;
      for (const m of p.m) {
        if (!Array.isArray(m) || m[0] !== heard + 1) continue;
        heard = m[0];
        const [, kind, words, data] = m;
        if (typeof kind === 'string' && typeof words === 'string'
          && Array.isArray(data) && data.every(Number.isFinite)) onMessage(kind, words, data);
      }
      if (Array.isArray(p.p) && p.p[0] > placeHeard) {
        placeHeard = p.p[0];
        if (Array.isArray(p.p[1]) && p.p[1].every(Number.isFinite)) onMessage('place', '', p.p[1]);
      }
      if (owes && isDirect()) flush(false); // at once: it stops the repeats
    },
    /** To be called every few hundredths of a second. */
    pulse() {
      const t = now();
      if (isDirect()) {
        if (waiting.length ? t - at.sentDirect >= Math.max(RESEND, rtt * 1000)
          : t - at.sentDirect >= ALIVE.direct) flush(false);
        return;
      }
      // somebody has to speak first on a direct way that has just opened
      if (t - at.sentDirect >= ALIVE.direct) { if (direct(packet())) at.sentDirect = t; }
      if (place || owes ? t - at.sentRelay >= RELAY_GAP
        : t - at.sentRelay >= (wasDirect() ? TURNING : ALIVE.relay)) flush(true);
    },
    rtt: () => rtt,
    isDirect,
    silence: () => now() - at.heard,
    isDown: () => now() - at.heard > (wasDirect() ? DOWN.direct : DOWN.relay),
    isFull: () => waiting.length > MAX_WAITING,
  };
}
