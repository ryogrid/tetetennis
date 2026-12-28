// The direct connection of the two browsers (WebRTC). The handshake goes through
// `signal`, which is the link while it still uses the relay.

// Servers that tell a browser its own address as seen from outside. Nothing of the match
// goes through them.
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const GATHER = 2500; // ms to collect addresses before the offer goes out
const TRY = 15000; // ms for one attempt
const TRIES = 4;

/** host = the side that makes the offers. signal(text) sends, onPacket(text) receives. */
export function createPeer({ host, signal, onPacket }) {
  if (typeof RTCPeerConnection === 'undefined') {
    return { hear() {}, send: () => false, check() {}, close() {} };
  }
  let pc = null;
  let channel = null;
  let attempt = 0;
  let startedAt = 0;

  const isOpen = () => !!channel && channel.readyState === 'open';

  function drop() {
    if (pc) pc.close();
    pc = null;
    channel = null;
  }

  function use(ch) {
    channel = ch;
    ch.onmessage = (e) => { if (typeof e.data === 'string') onPacket(e.data); };
  }

  function make() {
    drop();
    startedAt = performance.now();
    pc = new RTCPeerConnection({ iceServers: STUN });
    return pc;
  }

  /** Set the own description and send it once the addresses are known. */
  async function describe(mine, description, n) {
    const gathered = new Promise((done) => {
      const look = () => { if (mine.iceGatheringState === 'complete') done(); };
      mine.addEventListener('icegatheringstatechange', look);
      setTimeout(done, GATHER);
    });
    await mine.setLocalDescription(description);
    await gathered;
    const { type, sdp } = mine.localDescription;
    if (mine === pc) signal(JSON.stringify({ n, type, sdp }));
  }

  async function offer() {
    const n = ++attempt;
    const mine = make();
    // like UDP: the link puts right what gets lost
    use(mine.createDataChannel('match', { ordered: false, maxRetransmits: 0 }));
    await describe(mine, await mine.createOffer(), n);
  }

  const giveUp = (e) => { console.warn('direct connection:', e); drop(); };

  return {
    /** The other side's part of the handshake. */
    async hear(text) {
      try {
        const { n, type, sdp } = JSON.parse(text);
        if (type === 'offer' && !host) {
          const mine = make();
          mine.ondatachannel = (e) => { if (mine === pc) use(e.channel); };
          await mine.setRemoteDescription({ type, sdp });
          await describe(mine, await mine.createAnswer(), n);
        } else if (type === 'answer' && host && n === attempt && pc) {
          await pc.setRemoteDescription({ type, sdp });
        }
      } catch (e) { giveUp(e); }
    },
    send(text) {
      if (!isOpen()) return false;
      try { channel.send(text); } catch { return false; }
      return true;
    },
    /** The host tries, and tries again if it does not work or the connection is lost. */
    check(working) {
      if (!host || working) return;
      if (attempt && performance.now() - startedAt < TRY) return;
      if (attempt < TRIES) offer().catch(giveUp);
    },
    close: drop,
  };
}
