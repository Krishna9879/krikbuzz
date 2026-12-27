import { WebSocketServer, WebSocket } from 'ws';

const MAX_PAYLOAD_BYTES = 4096; // 4 KB
const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB
const PING_INTERVAL_MS = 25000; // 25 s
const UNKNOWN_MATCH_CLOSE_CODE = 4004;

/**
 * WebSocket hub attached to the shared HTTP server on pathname /ws.
 *
 * Replay guarantee:
 * Because Node is single-threaded, adding the socket to the match room AND
 * sending every retained ball with seq > since happens synchronously in one
 * tick, so no live ball can slip in between replay and joining the room.
 * Each socket also tracks lastSentSeq to prevent duplicates.
 */
export function createWsHub({ ballStore, isKnownMatch }) {
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  // matchId -> Set<WebSocket>
  const rooms = new Map();

  function getRoom(matchId) {
    let room = rooms.get(matchId);
    if (!room) {
      room = new Set();
      rooms.set(matchId, room);
    }
    return room;
  }

  function safeSendRaw(ws, raw) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      ws.terminate();
      return;
    }
    ws.send(raw);
  }

  function broadcastRaw(matchId, raw, ballSeq = null) {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const ws of room) {
      if (ws.readyState !== WebSocket.OPEN) {
        room.delete(ws);
        continue;
      }
      if (ballSeq !== null && ws.lastSentSeq >= ballSeq) {
        continue;
      }
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        room.delete(ws);
        ws.terminate();
        continue;
      }
      ws.send(raw);
      if (ballSeq !== null) {
        ws.lastSentSeq = ballSeq;
      }
    }
  }

  function broadcastBall(ballMsg) {
    // Serialize ONCE per ball for all clients in the room
    const raw = JSON.stringify(ballMsg);
    broadcastRaw(ballMsg.matchId, raw, ballMsg.seq);
  }

  function broadcastMessage(matchId, msg) {
    const raw = JSON.stringify(msg);
    broadcastRaw(matchId, raw, null);
  }

  function getClientCount(matchId) {
    if (matchId) return rooms.get(matchId)?.size || 0;
    let total = 0;
    for (const room of rooms.values()) total += room.size;
    return total;
  }

  function handleUpgrade(req, socket, head) {
    const parsedUrl = new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`
    );
    const matchId = parsedUrl.searchParams.get('matchId') || '';
    const rawSince = parsedUrl.searchParams.get('since');

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, matchId, rawSince);
    });
  }

  wss.on('connection', (ws, matchId, rawSince) => {
    const known =
      typeof isKnownMatch === 'function'
        ? isKnownMatch(matchId)
        : Boolean(matchId && ballStore && ballStore.hasMatch(matchId));

    if (!known) {
      ws.close(UNKNOWN_MATCH_CLOSE_CODE, 'Unknown matchId');
      return;
    }

    ws.isAlive = true;
    ws.matchId = matchId;
    ws.lastSentSeq = 0;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('error', () => {
      // Prevent unhandled socket error crashes
    });

    // Synchronous join + replay: zero gap, zero duplicate, zero reorder
    const room = getRoom(matchId);
    room.add(ws);

    if (rawSince !== null && rawSince !== '' && ballStore) {
      const since = Number.parseInt(rawSince, 10);
      if (Number.isFinite(since) && since >= 0) {
        ws.lastSentSeq = since;
        const missed = ballStore.getSince(matchId, since);
        for (const ballMsg of missed) {
          if (ballMsg.seq > ws.lastSentSeq) {
            safeSendRaw(ws, JSON.stringify(ballMsg));
            ws.lastSentSeq = ballMsg.seq;
          }
        }
      }
    }

    ws.on('close', () => {
      const r = rooms.get(matchId);
      if (r) {
        r.delete(ws);
        if (r.size === 0) rooms.delete(matchId);
      }
    });
  });

  // Heartbeat: ping every 25s and terminate dead sockets
  const pingTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const ws of room) {
        if (!ws.isAlive) {
          room.delete(ws);
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }
    }
  }, PING_INTERVAL_MS);
  if (pingTimer.unref) pingTimer.unref();

  function close() {
    clearInterval(pingTimer);
    for (const room of rooms.values()) {
      for (const ws of room) {
        ws.terminate();
      }
    }
    rooms.clear();
    return new Promise((resolve) => wss.close(() => resolve()));
  }

  return {
    handleUpgrade,
    broadcastBall,
    broadcastMessage,
    getClientCount,
    close,
  };
}

