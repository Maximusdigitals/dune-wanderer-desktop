// Online multiplayer for Dune Wanderer racing.
//
// Route: peer-to-peer WebRTC data channels through the free PeerJS cloud
// (0.peerjs.com, no account, no paid server). The whole game is a static
// build, so there is no game server: one player hosts a room with a short
// 4-letter code, guests join with the code, and the host relays state
// between guests (star topology) and is the authority for the start
// countdown. State syncs at 10 Hz; remote racers are interpolated locally.
// AI rivals fill every slot a real player does not take, and take over a
// slot again if that player drops out, so a race always works.
//
// Depends on: the PeerJS cloud signalling service (free, run by the
// PeerJS project). If it is down, room create/join fails and the game
// falls back to solo racing with AI rivals.
import { Peer } from 'peerjs';

const PREFIX = 'dune-wanderer-race-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_GUESTS = 4;
const LABEL = 'race';

const cleanName = (name) => String(name || 'Wanderer').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Wanderer';
const makeCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

// Test override: ?peerHost=127.0.0.1&peerPort=9000 points the client at a
// local PeerServer instead of the PeerJS cloud. Used by the headless
// verify, where the sandbox proxy blocks the cloud WebSocket. Production
// (no params) always uses the free cloud.
const peerParams = new URLSearchParams(location.search);
const peerOptions = peerParams.has('peerHost')
  ? { host: peerParams.get('peerHost'), port: Number(peerParams.get('peerPort') || 9000), path: peerParams.get('peerPath') || '/', secure: peerParams.get('peerSecure') === '1' }
  : {};
const serverLabel = peerParams.has('peerHost') ? 'lobby server' : 'free lobby server (PeerJS cloud)';

export function initMultiplayer(api) {
  let peer = null;
  let isHost = false;
  let connected = false;
  let roomCode = '';
  // players: [{id, name, isHost, slot}] — slot is a stable global slot:
  // host 0, guests 1..4 in join order. Each client maps remote players to
  // its own 4 rival slots with rivalSlot(slot, ownSlot).
  let players = [];
  let hostConn = null; // guest -> host connection
  const guestConns = new Map(); // host: peer id -> connection

  const ownId = () => peer?.id || '';
  const ownSlot = () => players.find((p) => p.id === ownId())?.slot ?? -1;
  const rivalSlot = (slot) => (slot < ownSlot() ? slot : slot - 1);
  const lobbyForClients = () => players.map((p) => ({ ...p, rivalSlot: p.id === ownId() ? -1 : rivalSlot(p.slot) }));
  const emitLobby = () => api.onLobby?.(lobbyForClients(), isHost);
  const sendLobbyToAll = () => {
    const msg = { t: 'lobby', players: lobbyForClients() };
    for (const conn of guestConns.values()) { try { conn.send(msg); } catch { /* peer gone */ } }
  };
  const freeGuestSlot = () => {
    for (let slot = 1; slot <= MAX_GUESTS; slot++) {
      if (!players.some((p) => p.slot === slot)) return slot;
    }
    return -1;
  };

  function handlePeerError(err) {
    const type = err?.type || '';
    if (type === 'peer-unavailable') api.onError?.('Room code not found. Check the code and try again.');
    else if (type === 'network' || type === 'server-error' || type === 'socket-error') api.onError?.(`Could not reach the ${serverLabel}. Solo race still works — try multiplayer again later.`);
    else api.onError?.(`Multiplayer error (${type || 'unknown'}). Solo race still works.`);
  }

  function attachHostConnection(conn) {
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        const slot = freeGuestSlot();
        if (slot < 0) { try { conn.send({ t: 'rejected', reason: 'Room is full (5 racers max).' }); } catch { /* gone */ } setTimeout(() => { try { conn.close(); } catch { /* gone */ } }, 300); return; }
        const name = cleanName(msg.name);
        players.push({ id: conn.peer, name, isHost: false, slot });
        guestConns.set(conn.peer, conn);
        sendLobbyToAll();
        emitLobby();
      } else if (msg.t === 'state') {
        // Relay to the other guests, and apply locally.
        api.onRemoteState?.(conn.peer, msg.state);
        for (const [id, other] of guestConns) {
          if (id === conn.peer) continue;
          try { other.send({ t: 'state', from: conn.peer, state: msg.state }); } catch { /* gone */ }
        }
      } else if (msg.t === 'bye') {
        removeGuest(conn.peer);
      }
    });
    conn.on('close', () => removeGuest(conn.peer));
    conn.on('error', () => removeGuest(conn.peer));
  }

  function removeGuest(id) {
    if (!guestConns.has(id) && !players.some((p) => p.id === id)) return;
    guestConns.delete(id);
    players = players.filter((p) => p.id !== id);
    sendLobbyToAll();
    emitLobby();
  }

  function createRoom() {
    return new Promise((resolve, reject) => {
      if (peer) peer.destroy();
      const code = makeCode();
      peer = new Peer(PREFIX + code, peerOptions);
      peer.on('open', () => {
        isHost = true;
        connected = true;
        roomCode = code;
        players = [{ id: peer.id, name: cleanName(api.getName?.()), isHost: true, slot: 0 }];
        emitLobby();
        resolve(code);
      });
      peer.on('connection', (conn) => {
        if (conn.label !== LABEL) return;
        // Mid-race joins are refused: a late joiner would start a lap down.
        if (api.raceStarted?.()) {
          conn.on('open', () => {
            try { conn.send({ t: 'rejected', reason: 'Race already started — wait for the next one.' }); } catch { /* gone */ }
            setTimeout(() => { try { conn.close(); } catch { /* gone */ } }, 300);
          });
          return;
        }
        attachHostConnection(conn);
      });
      peer.on('error', (err) => { handlePeerError(err); reject(err); });
    });
  }

  function joinRoom(code) {
    return new Promise((resolve, reject) => {
      if (peer) peer.destroy();
      const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (clean.length !== 4) { api.onError?.('Room code is 4 letters.'); reject(new Error('bad code')); return; }
      peer = new Peer(peerOptions);
      let settled = false;
      peer.on('open', () => {
        roomCode = clean;
        hostConn = peer.connect(PREFIX + clean, { label: LABEL, reliable: true });
        hostConn.on('open', () => {
          try { hostConn.send({ t: 'hello', name: cleanName(api.getName?.()) }); } catch { /* host gone */ }
        });
        hostConn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.t === 'lobby') {
            players = msg.players.map((p) => ({ id: p.id, name: p.name, isHost: p.isHost, slot: p.slot ?? -1 }));
            if (!connected) { connected = true; settled = true; resolve(clean); }
            emitLobby();
          } else if (msg.t === 'start') {
            api.onStart?.(msg.at, msg.track);
          } else if (msg.t === 'state') {
            if (msg.from && msg.from !== ownId()) api.onRemoteState?.(msg.from, msg.state);
          } else if (msg.t === 'rejected') {
            api.onError?.(msg.reason || 'Could not join this room.');
            leave();
            if (!settled) { settled = true; reject(new Error(msg.reason || 'rejected')); }
          }
        });
        hostConn.on('close', () => {
          if (!connected) return;
          // Host left: the race continues with AI filling the empty slots.
          api.onError?.('Host left. AI rivals took over — the race goes on.');
          players = players.filter((p) => p.id === ownId());
          connected = false;
          hostConn = null;
          emitLobby();
        });
        hostConn.on('error', () => { if (!settled) { settled = true; reject(new Error('host connection failed')); } });
      });
      peer.on('error', (err) => { handlePeerError(err); if (!settled) { settled = true; reject(err); } });
    });
  }

  function sendState() {
    if (!connected || !peer) return;
    const state = api.getLocalState?.();
    if (!state) return;
    if (isHost) {
      for (const conn of guestConns.values()) {
        try { conn.send({ t: 'state', from: ownId(), state }); } catch { /* gone */ }
      }
    } else if (hostConn?.open) {
      try { hostConn.send({ t: 'state', state }); } catch { /* host gone */ }
    }
  }

  function sendFinish() {
    // Finish rides in the regular state message; send one immediately so
    // the other clients learn the result without waiting for the next tick.
    sendState();
  }

  function startRace(track) {
    if (!isHost) return;
    const at = Date.now() + 3500;
    for (const conn of guestConns.values()) {
      try { conn.send({ t: 'start', at, track }); } catch { /* gone */ }
    }
    api.onStart?.(at, track);
  }

  function leave() {
    try { if (hostConn) hostConn.send({ t: 'bye' }); } catch { /* gone */ }
    try { peer?.destroy(); } catch { /* already gone */ }
    peer = null;
    hostConn = null;
    guestConns.clear();
    players = [];
    connected = false;
    isHost = false;
    roomCode = '';
    emitLobby();
  }

  return {
    createRoom,
    joinRoom,
    leave,
    sendState,
    sendFinish,
    startRace,
    get connected() { return connected; },
    get isHost() { return isHost; },
    get roomCode() { return roomCode; },
    get players() { return lobbyForClients(); },
    // Debug hooks: signalling + data-channel state for room diagnosis.
    get peerId() { return peer?.id || ''; },
    get peerOpen() { return !!peer?.open; },
    get hostConnOpen() { return !!hostConn?.open; },
    get guestConnIds() { return [...guestConns.keys()]; },
  };
}
