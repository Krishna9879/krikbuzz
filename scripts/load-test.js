import WebSocket from 'ws';

/**
 * WebSocket load test script.
 * Usage: npm run loadtest -- <baseUrl> [clientCount=100] [durationSeconds=60]
 *
 * Example:
 *   npm run loadtest -- https://krikbuzz-live.onrender.com 100
 *   npm run loadtest -- ws://localhost:3000 100 20
 *
 * Pass criteria:
 *   - 0 missed balls
 *   - 0 duplicate balls
 *   - max spread (delay between first and last client receiving a ball) < 1000 ms
 */

const rawUrl = process.argv[2] || 'http://localhost:3000';
const clientCount = Number.parseInt(process.argv[3] || '100', 10);
const durationSec = Number.parseInt(process.argv[4] || '60', 10);
const dropCount = Math.min(20, Math.max(1, Math.floor(clientCount * 0.2)));

function toWsBase(input) {
  const cleaned = input.replace(/\/$/, '');
  if (cleaned.startsWith('ws://') || cleaned.startsWith('wss://')) return cleaned;
  if (cleaned.startsWith('https://')) return cleaned.replace(/^https:\/\//, 'wss://');
  return cleaned.replace(/^http:\/\//, 'ws://');
}

const wsBase = toWsBase(rawUrl);
const matchId = 'demo';

console.log(
  `[loadtest] Target: ${wsBase}/ws?matchId=${matchId} | clients=${clientCount} | duration=${durationSec}s | reconnectDrop=${dropCount}`
);

const clients = [];
const ballTimes = new Map(); // seq -> Array<number> (timestamps received across clients)
const allSeenSeqs = new Set();

let totalDuplicates = 0;
let totalOutOfOrder = 0;
let droppedOnce = false;

function connectClient(idx, since = null) {
  const state = clients[idx] || {
    idx,
    seen: new Set(),
    lastSeq: 0,
    firstSeq: null,
    ws: null,
    closedManually: false,
    duplicates: 0,
    outOfOrder: 0,
    reconnected: false,
  };
  clients[idx] = state;

  const url =
    since !== null
      ? `${wsBase}/ws?matchId=${matchId}&since=${since}`
      : `${wsBase}/ws?matchId=${matchId}`;

  const ws = new WebSocket(url);
  state.ws = ws;
  state.closedManually = false;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.type !== 'ball') return;

    const seq = Number(msg.seq);
    const now = Date.now();

    if (state.firstSeq === null) state.firstSeq = seq;
    if (state.seen.has(seq)) {
      state.duplicates += 1;
      totalDuplicates += 1;
      return;
    }
    if (state.lastSeq > 0 && seq <= state.lastSeq) {
      state.outOfOrder += 1;
      totalOutOfOrder += 1;
    }

    state.seen.add(seq);
    state.lastSeq = Math.max(state.lastSeq, seq);
    allSeenSeqs.add(seq);

    let times = ballTimes.get(seq);
    if (!times) {
      times = [];
      ballTimes.set(seq, times);
    }
    if (idx >= dropCount) times.push(now);
  });

  ws.on('error', (err) => {
    if (!state.closedManually) {
      console.error(`[loadtest] Client #${idx} error:`, err.message);
    }
  });
}

async function main() {
  for (let i = 0; i < clientCount; i++) {
    connectClient(i);
  }

  // Mid-run drop & reconnect with since=<lastSeq>
  const dropTimer = setTimeout(() => {
    if (droppedOnce) return;
    droppedOnce = true;
    console.log(`[loadtest] Dropping ${dropCount} clients for 4s then reconnecting with since=<lastSeq>...`);
    for (let i = 0; i < dropCount; i++) {
      const c = clients[i];
      c.closedManually = true;
      c.ws?.terminate();
    }
    setTimeout(() => {
      for (let i = 0; i < dropCount; i++) {
        const c = clients[i];
        c.reconnected = true;
        connectClient(i, c.lastSeq > 0 ? c.lastSeq : null);
      }
    }, 4000);
  }, Math.max(3000, Math.floor(durationSec * 400)));

  await new Promise((resolve) => setTimeout(resolve, durationSec * 1000));
  clearTimeout(dropTimer);

  for (const c of clients) {
    c.closedManually = true;
    c.ws?.close();
  }

  // Analyze results
  const sortedSeqs = [...allSeenSeqs].sort((a, b) => a - b);
  let maxSpreadMs = 0;
  let spreadSeq = null;
  for (const [seq, times] of ballTimes.entries()) {
    if (times.length < 2) continue;
    const minT = Math.min(...times);
    const maxT = Math.max(...times);
    const spread = maxT - minT;
    if (spread > maxSpreadMs) {
      maxSpreadMs = spread;
      spreadSeq = seq;
    }
  }

  let totalMissed = 0;
  if (sortedSeqs.length > 0) {
    const globalMax = sortedSeqs[sortedSeqs.length - 1];
    for (const c of clients) {
      if (c.firstSeq === null) {
        totalMissed += sortedSeqs.length;
        continue;
      }
      for (const seq of sortedSeqs) {
        if (seq >= c.firstSeq && seq <= globalMax && !c.seen.has(seq)) {
          totalMissed += 1;
        }
      }
    }
  }

  console.log('\n[loadtest] ===== RESULTS =====');
  console.log(`Balls observed:    ${sortedSeqs.length} (${sortedSeqs[0] ?? '-'}..${sortedSeqs[sortedSeqs.length - 1] ?? '-'})`);
  console.log(`Missed balls:      ${totalMissed}`);
  console.log(`Duplicate balls:   ${totalDuplicates}`);
  console.log(`Out-of-order:      ${totalOutOfOrder}`);
  console.log(`Max spread (ms):   ${maxSpreadMs} ms${spreadSeq ? ` (on seq #${spreadSeq})` : ''}`);

  const passed =
    sortedSeqs.length > 0 &&
    totalMissed === 0 &&
    totalDuplicates === 0 &&
    totalOutOfOrder === 0 &&
    maxSpreadMs < 1000;

  console.log(`Status:            ${passed ? 'PASS' : 'FAIL'}`);
  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.error('[loadtest] Fatal:', err);
  process.exit(1);
});

