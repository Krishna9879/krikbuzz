'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

const MAX_FEED_BALLS = 60;
const MAX_BACKOFF_MS = 10000;

/**
 * Connects to /ws?matchId=<id>&since=<lastSeq> with automatic catch-up replay.
 * - Ignores duplicate/old seq <= lastSeq
 * - Reconnects with since=lastSeq if a sequence gap is detected
 * - Exponential backoff + random jitter (max 10s)
 * - Immediate reconnect on `online` or tab becoming visible
 */
export function useMatchStream(matchId = 'demo', initialLastSeq = 0, handlers = {}) {
  const [status, setStatus] = useState('connecting'); // 'connecting' | 'live' | 'reconnecting' | 'offline'
  const [balls, setBalls] = useState([]);
  const [score, setScore] = useState(null);
  const lastSeqRef = useRef(initialLastSeq);
  const retriedGapForSeqRef = useRef(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const seedInitialBalls = useCallback((initialBalls, seq) => {
    const safeSeq = Number.isFinite(seq) ? seq : 0;
    if (safeSeq > lastSeqRef.current) {
      lastSeqRef.current = safeSeq;
    }
    if (Array.isArray(initialBalls) && initialBalls.length > 0) {
      const sorted = [...initialBalls].sort((a, b) => a.seq - b.seq);
      const maxSeq = sorted[sorted.length - 1].seq;
      if (maxSeq > lastSeqRef.current) lastSeqRef.current = maxSeq;
      setBalls(sorted.slice(-MAX_FEED_BALLS).reverse()); // newest first for UI
      const latest = sorted[sorted.length - 1];
      if (latest?.scoreAfter) setScore(latest.scoreAfter);
    }
  }, []);

  useEffect(() => {
    if (!matchId || typeof window === 'undefined') return undefined;

    let ws = null;
    let reconnectTimer = null;
    let attempt = 0;
    let unmounted = false;

    function buildWsUrl() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const base = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}`;
      if (lastSeqRef.current > 0) {
        return `${base}&since=${lastSeqRef.current}`;
      }
      return base;
    }

    function clearReconnect() {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    function scheduleReconnect(immediate = false) {
      if (unmounted) return;
      clearReconnect();
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }
      setStatus('reconnecting');
      const delay = immediate
        ? 0
        : Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt) + Math.floor(Math.random() * 400);
      attempt = Math.min(attempt + 1, 6);
      reconnectTimer = setTimeout(connect, delay);
    }

    function connect() {
      if (unmounted) return;
      clearReconnect();
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }

      const socket = new WebSocket(buildWsUrl());
      ws = socket;

      socket.onopen = () => {
        if (unmounted || ws !== socket) return;
        attempt = 0;
        setStatus('live');
      };

      socket.onmessage = (event) => {
        if (unmounted || ws !== socket) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          const seq = Number(msg.seq);
          if (!Number.isFinite(seq)) return;
          // Ignore duplicate or old balls
          if (seq <= lastSeqRef.current) return;
          // Gap detected: reconnect once for this lastSeq; if gap remains, accept and continue
          if (lastSeqRef.current > 0 && seq > lastSeqRef.current + 1) {
            if (retriedGapForSeqRef.current !== lastSeqRef.current) {
              retriedGapForSeqRef.current = lastSeqRef.current;
              socket.close();
              scheduleReconnect(true);
              return;
            }
          }
          retriedGapForSeqRef.current = null;
          lastSeqRef.current = seq;
          if (msg.scoreAfter) setScore(msg.scoreAfter);
          setBalls((prev) => [msg, ...prev].slice(0, MAX_FEED_BALLS));
          handlersRef.current.onBall?.(msg);
        } else if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.ballSeq ? { ...b, commentary: msg.text } : b
            )
          );
          handlersRef.current.onCommentary?.(msg);
        } else if (msg.type === 'chat') {
          handlersRef.current.onChat?.(msg);
        } else if (msg.type === 'leaderboard') {
          handlersRef.current.onLeaderboard?.(msg);
        } else if (msg.type === 'summary') {
          handlersRef.current.onSummary?.(msg);
        }
      };

      socket.onclose = (ev) => {
        if (unmounted || ws !== socket) return;
        if (ev.code === 4004) {
          setStatus('offline');
          return;
        }
        scheduleReconnect(false);
      };

      socket.onerror = () => {
        // onclose will handle reconnect
      };
    }

    const onOnline = () => scheduleReconnect(true);
    const onOffline = () => setStatus('offline');
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          scheduleReconnect(true);
        }
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);

    connect();

    return () => {
      unmounted = true;
      clearReconnect();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [matchId]);

  return {
    status,
    balls,
    score,
    lastSeqRef,
    seedInitialBalls,
  };
}

