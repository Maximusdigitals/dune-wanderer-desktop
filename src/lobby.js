// Online lobby presence + match requests for Dune Wanderer racing.
//
// Route: a free public MQTT broker over secure WebSocket (HiveMQ public
// broker first, EMQX public broker as fallback). No account, no paid
// server, works from a static GitHub Pages build. This is a tiny
// hand-rolled MQTT 3.1.1 client (CONNECT / SUBSCRIBE / PUBLISH QoS 0 /
// PING) so the game needs no extra dependency.
//
// Presence: every open game heartbeats {id, name, track, status} every
// 5 s on dune-wanderer/lobby/presence/<id>; entries older than 15 s are
// dropped, and a last-will message marks a closed tab offline at once.
// Match requests are published to dune-wanderer/lobby/req/<targetId>.
// The requester creates a PeerJS room first and sends the code with the
// request; on accept the other player joins that room and replies.
//
// Honest limits: the lobby is public. Names are self-chosen, there are
// no accounts and no anti-cheat, and anyone can see who is online. If
// the public brokers are down, the online list just stays empty: solo
// racing and room-code multiplayer keep working.

const BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
];
const TOPIC = 'dune-wanderer/lobby';
const HEARTBEAT_MS = 5000;
const STALE_MS = 15000;
const REQUEST_TIMEOUT_MS = 30000;

const cleanName = (name) => String(name || 'Wanderer').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Wanderer';
const makeId = () => Math.random().toString(36).slice(2, 8);

// --- minimal MQTT 3.1.1 encoding (QoS 0 only) ---
const encStr = (s) => {
  const bytes = new TextEncoder().encode(s);
  return [bytes.length >> 8, bytes.length & 255, ...bytes];
};
const encRemaining = (len) => {
  const out = [];
  do { let b = len % 128; len = Math.floor(len / 128); if (len > 0) b |= 0x80; out.push(b); } while (len > 0);
  return out;
};
const packet = (header, body) => new Uint8Array([header, ...encRemaining(body.length), ...body]);

function connectPacket(clientId, willTopic, willPayload) {
  const body = [
    ...encStr('MQTT'), 4, // protocol level 3.1.1
    0x06, // clean session + will flag, will QoS 0
    0, 30, // keepalive 30 s
    ...encStr(clientId),
    ...encStr(willTopic),
    ...encStr(willPayload),
  ];
  return packet(0x10, body);
}
const subscribePacket = (id, topic) => packet(0x82, [id >> 8, id & 255, ...encStr(topic), 0]);
const publishPacket = (topic, payload) => packet(0x30, [...encStr(topic), ...new TextEncoder().encode(payload)]);
const pingPacket = () => new Uint8Array([0xc0, 0x00]);

// Parse a buffer that may hold several MQTT packets. Returns the
// complete publish messages found and any leftover bytes.
function parsePackets(buffer) {
  const messages = [];
  let offset = 0;
  while (offset < buffer.length) {
    const start = offset;
    const header = buffer[offset++];
    let remaining = 0; let multiplier = 1; let complete = false;
    while (offset < buffer.length) {
      const b = buffer[offset++];
      remaining += (b & 127) * multiplier;
      multiplier *= 128;
      if (!(b & 128)) { complete = true; break; }
    }
    if (!complete || offset + remaining > buffer.length) { offset = start; break; }
    const body = buffer.slice(offset, offset + remaining);
    offset += remaining;
    const type = header >> 4;
    if (type === 3 && body.length >= 2) { // PUBLISH
      const topicLen = (body[0] << 8) | body[1];
      const topic = new TextDecoder().decode(body.slice(2, 2 + topicLen));
      const payload = new TextDecoder().decode(body.slice(2 + topicLen));
      messages.push({ topic, payload });
    } else if (type === 2) {
      messages.push({ topic: '__connack__', payload: '' });
    }
  }
  return { messages, rest: buffer.slice(offset) };
}

export function initLobby(api) {
  const myId = makeId();
  const online = new Map(); // id -> {id, name, track, status, ts}
  let ws = null;
  let connected = false;
  let brokerIndex = 0;
  let heartbeatTimer = null;
  let pingTimer = null;
  let pruneTimer = null;
  let reconnectTimer = null;
  let leftover = new Uint8Array(0);
  let pendingRequest = null; // {reqId, targets:Set, timer, code}
  let incomingRequest = null; // {reqId, fromId, fromName, code, track, timer}
  // Test seam: headless checks swap the socket for a capture stub and
  // inject broker messages, so presence/request logic is provable even
  // where the sandbox blocks public sockets.
  let transport = null;

  const status = (msg) => api.onStatus?.(msg);
  const emitOnline = () => {
    const list = [...online.values()].filter((p) => p.id !== myId)
      .sort((a, b) => a.name.localeCompare(b.name));
    // Duplicate names get a short id suffix so players can tell apart.
    const counts = {};
    for (const p of list) counts[p.name] = (counts[p.name] || 0) + 1;
    for (const p of list) p.displayName = counts[p.name] > 1 ? `${p.name} #${p.id.slice(0, 3)}` : p.name;
    api.onOnline?.(list);
  };

  function sendRaw(bytes) {
    if (transport) { transport.send(bytes); return true; }
    if (ws && ws.readyState === WebSocket.OPEN) { ws.send(bytes); return true; }
    return false;
  }
  function publish(topic, payload) {
    return sendRaw(publishPacket(topic, typeof payload === 'string' ? payload : JSON.stringify(payload)));
  }
  const presencePayload = (offline = false) => ({
    id: myId,
    name: cleanName(api.getName?.()),
    track: api.getTrack?.() || '',
    status: offline ? 'offline' : (api.getStatus?.() || 'online'),
    ts: Date.now(),
  });
  function heartbeat() { if (connected || transport) publish(`${TOPIC}/presence/${myId}`, presencePayload()); }

  function handleMessage(topic, payload) {
    let msg;
    try { msg = JSON.parse(payload); } catch { return; }
    if (topic.startsWith(`${TOPIC}/presence/`)) {
      if (!msg.id || msg.id === myId) return;
      if (msg.status === 'offline') online.delete(msg.id);
      else online.set(msg.id, { id: msg.id, name: cleanName(msg.name), track: msg.track || '', status: msg.status || 'online', ts: Date.now() });
      emitOnline();
      return;
    }
    if (topic === `${TOPIC}/req/${myId}`) {
      if (msg.type === 'request') {
        if (incomingRequest || api.busy?.()) {
          publish(`${TOPIC}/req/${msg.fromId}`, { type: 'decline', reqId: msg.reqId, fromId: myId, fromName: cleanName(api.getName?.()), reason: 'busy' });
          return;
        }
        incomingRequest = { ...msg };
        incomingRequest.timer = setTimeout(() => {
          incomingRequest = null;
          api.onIncomingRequest?.(null);
        }, REQUEST_TIMEOUT_MS);
        api.onIncomingRequest?.(incomingRequest);
      } else if (msg.type === 'accept' || msg.type === 'decline') {
        if (!pendingRequest || msg.reqId !== pendingRequest.reqId) return;
        if (msg.type === 'accept') {
          clearTimeout(pendingRequest.timer);
          const done = pendingRequest;
          pendingRequest = null;
          api.onRequestAccepted?.({ ...msg, code: done.code, track: done.track });
        } else {
          pendingRequest.targets.delete(msg.fromId);
          api.onRequestDeclined?.(msg);
          if (pendingRequest.targets.size === 0) {
            clearTimeout(pendingRequest.timer);
            pendingRequest = null;
            api.onRequestExpired?.('declined');
          }
        }
      }
    }
  }

  function connect() {
    if (transport) { connected = true; return; }
    const url = BROKERS[brokerIndex % BROKERS.length];
    status('Connecting to the free online lobby…');
    try { ws = new WebSocket(url, 'mqtt'); } catch { scheduleReconnect(); return; }
    ws.binaryType = 'arraybuffer';
    const openTimeout = setTimeout(() => { try { ws.close(); } catch { /* gone */ } }, 8000);
    ws.onopen = () => {
      sendRaw(connectPacket(`dune-${myId}`, `${TOPIC}/presence/${myId}`, JSON.stringify(presencePayload(true))));
    };
    ws.onmessage = (event) => {
      const chunk = new Uint8Array(event.data);
      const merged = new Uint8Array(leftover.length + chunk.length);
      merged.set(leftover); merged.set(chunk, leftover.length);
      const { messages, rest } = parsePackets(merged);
      leftover = rest;
      for (const m of messages) {
        if (m.topic === '__connack__') {
          clearTimeout(openTimeout);
          connected = true;
          sendRaw(subscribePacket(1, `${TOPIC}/presence/+`));
          sendRaw(subscribePacket(2, `${TOPIC}/req/${myId}`));
          heartbeat();
          status('Online lobby connected. Players who open the game show up here.');
          api.onConnected?.(true);
        } else {
          handleMessage(m.topic, m.payload);
        }
      }
    };
    ws.onclose = () => {
      clearTimeout(openTimeout);
      const wasConnected = connected;
      connected = false;
      api.onConnected?.(false);
      if (wasConnected) status('Online lobby disconnected. Solo and room codes still work.');
      scheduleReconnect();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* gone */ } };
  }
  function scheduleReconnect() {
    if (reconnectTimer || transport) return;
    brokerIndex++;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 6000);
  }

  heartbeatTimer = setInterval(heartbeat, HEARTBEAT_MS);
  pingTimer = setInterval(() => { if (connected) sendRaw(pingPacket()); }, 20000);
  pruneTimer = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of online) {
      if (now - p.ts > STALE_MS) { online.delete(id); changed = true; }
    }
    if (changed) emitOnline();
  }, 3000);
  connect();

  return {
    get myId() { return myId; },
    get connected() { return connected; },
    get online() { return [...online.values()].filter((p) => p.id !== myId); },
    get pendingRequest() { return pendingRequest; },
    get incomingRequest() { return incomingRequest; },
    refreshName: heartbeat,
    // Request a match: caller creates the PeerJS room first, then hands
    // the code here. targets = array of online player ids.
    sendRequest(targets, code, track) {
      const reqId = makeId();
      pendingRequest = { reqId, targets: new Set(targets), code, track, timer: null };
      pendingRequest.timer = setTimeout(() => {
        if (!pendingRequest || pendingRequest.reqId !== reqId) return;
        pendingRequest = null;
        api.onRequestExpired?.('timeout');
      }, REQUEST_TIMEOUT_MS);
      for (const target of targets) {
        publish(`${TOPIC}/req/${target}`, {
          type: 'request', reqId, fromId: myId,
          fromName: cleanName(api.getName?.()), code, track,
        });
      }
      return reqId;
    },
    cancelRequest() {
      if (pendingRequest) { clearTimeout(pendingRequest.timer); pendingRequest = null; }
    },
    async acceptIncoming(joinRoom) {
      if (!incomingRequest) return false;
      const req = incomingRequest;
      clearTimeout(req.timer);
      incomingRequest = null;
      api.onIncomingRequest?.(null);
      await joinRoom(req.code, req.track);
      publish(`${TOPIC}/req/${req.fromId}`, {
        type: 'accept', reqId: req.reqId, fromId: myId,
        fromName: cleanName(api.getName?.()),
      });
      return true;
    },
    declineIncoming() {
      if (!incomingRequest) return;
      const req = incomingRequest;
      clearTimeout(req.timer);
      incomingRequest = null;
      api.onIncomingRequest?.(null);
      publish(`${TOPIC}/req/${req.fromId}`, {
        type: 'decline', reqId: req.reqId, fromId: myId,
        fromName: cleanName(api.getName?.()),
      });
    },
    // --- test seams (headless verify only) ---
    _setTransportForTest(stub) {
      transport = stub;
      connected = true;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      try { ws?.close(); } catch { /* gone */ }
      heartbeat();
    },
    _inject(topic, payload) {
      handleMessage(topic, typeof payload === 'string' ? payload : JSON.stringify(payload));
    },
    _pruneNow() {
      const now = Date.now();
      for (const [id, p] of online) if (now - p.ts > STALE_MS) online.delete(id);
      emitOnline();
    },
    _agePresence(id, ms) { const p = online.get(id); if (p) p.ts -= ms; },
    _timers: () => ({ heartbeat: !!heartbeatTimer, prune: !!pruneTimer }),
  };
}
