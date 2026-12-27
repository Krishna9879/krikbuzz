import * as webpush from 'web-push';
import { PushSubscription } from '../models/index.js';

const MIN_PUSH_INTERVAL_MS = 60000; // at most one wicket push per 60s

export function createPushService({
  vapidPublicKey = '',
  vapidPrivateKey = '',
  vapidSubject = 'mailto:admin@krikbuzz.local',
} = {}) {
  const enabled = Boolean(vapidPublicKey && vapidPrivateKey);
  if (enabled) {
    try {
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    } catch (err) {
      console.warn('[push] Invalid VAPID keys, disabling push:', err?.message || err);
      return {
        enabled: false,
        getPublicKey: () => null,
        subscribe: async () => null,
        unsubscribe: async () => 0,
        notifyWicket: async () => ({ sent: 0, skipped: true }),
      };
    }
  }

  let lastSentAt = 0;

  async function subscribe({ userId, subscription }) {
    const doc = await PushSubscription.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      {
        $set: {
          userId,
          keys: {
            p256dh: subscription.keys.p256dh,
            auth: subscription.keys.auth,
          },
        },
      },
      { upsert: true, new: true }
    ).lean();
    return doc;
  }

  async function unsubscribe({ userId, endpoint }) {
    const filter = endpoint ? { userId, endpoint } : { userId };
    const res = await PushSubscription.deleteMany(filter);
    return res.deletedCount || 0;
  }

  /**
   * Sends wicket alerts in the background from the simulator leader only.
   * Rate-limited to at most once every 60s. Removes expired (404/410) subs.
   */
  async function notifyWicket(ball) {
    if (!enabled) return { sent: 0, skipped: true };
    const now = Date.now();
    if (now - lastSentAt < MIN_PUSH_INTERVAL_MS) {
      return { sent: 0, throttled: true };
    }
    lastSentAt = now;

    const subs = await PushSubscription.find({}).lean();
    if (subs.length === 0) return { sent: 0 };

    const payload = JSON.stringify({
      title: `WICKET! ${ball.scoreAfter?.battingCode || ''} ${ball.scoreAfter?.runs}/${ball.scoreAfter?.wickets}`,
      body: `${ball.wicket?.playerOut || ball.batter} (${ball.wicket?.kind}) off ${ball.bowler} in Over ${ball.over}.${ball.ball}`,
      url: '/',
    });

    let sent = 0;
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            payload
          );
          sent += 1;
        } catch (err) {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await PushSubscription.deleteOne({ _id: sub._id });
          }
        }
      })
    );

    return { sent };
  }

  return {
    enabled,
    getPublicKey: () => (enabled ? vapidPublicKey : null),
    subscribe,
    unsubscribe,
    notifyWicket,
  };
}

