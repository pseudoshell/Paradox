import { createClient, type RedisClientType } from 'redis';

let publisherClient: RedisClientType | null = null;
let subscriberClient: RedisClientType | null = null;
let connectionPromise: Promise<RedisStreamClients | null> | null = null;

export interface RedisStreamClients {
  publisher: RedisClientType;
  subscriber: RedisClientType;
}

function createSingleClient(redisUrl: string, role: 'Publisher' | 'Subscriber'): RedisClientType {
  const client = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy: (retries: number) => {
        const maxRetries = process.env.REDIS_MAX_RECONNECT_RETRIES !== undefined
          ? Math.max(0, Number(process.env.REDIS_MAX_RECONNECT_RETRIES))
          : 10;
        if (retries > maxRetries) {
          console.warn(`[Paradox Redis] Maximum reconnection attempts exceeded for ${role}.`);
          return false;
        }
        return Math.min(retries * 100, 3000);
      },
    },
  });

  client.on('error', (err: Error) => {
    console.warn(`[Paradox Redis ${role} Warning]:`, err.message);
  });

  client.on('end', () => {
    console.warn(`[Paradox Redis ${role} End]: Connection ended, clearing client reference.`);
    if (role === 'Publisher') {
      if (publisherClient === client) publisherClient = null;
    } else {
      if (subscriberClient === client) subscriberClient = null;
    }
  });

  return client;
}

/**
 * Resolves singleton Redis publisher and subscriber clients for Paradox streaming.
 * Returns null if REDIS_URL is not configured or if connection fails.
 */
export async function getRedisStreamClients(): Promise<RedisStreamClients | null> {
  let redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    return null;
  }

  // Upstash endpoints on port 6379 strictly require TLS (rediss://)
  if (redisUrl.startsWith('redis://') && redisUrl.includes('upstash.io')) {
    redisUrl = redisUrl.replace('redis://', 'rediss://');
  }

  // 1. If a connection attempt is already in flight, all callers await the shared mutex promise
  if (connectionPromise) {
    return connectionPromise;
  }

  // 2. Fast path: both clients already connected and active
  if (publisherClient?.isOpen && subscriberClient?.isOpen) {
    return { publisher: publisherClient, subscriber: subscriberClient };
  }

  // 3. Initiate atomic connection handshake with mutex
  connectionPromise = (async (): Promise<RedisStreamClients | null> => {
    let pub = publisherClient;
    let sub = subscriberClient;

    try {
      // Recreate publisher if absent or closed
      if (!pub || !pub.isOpen) {
        if (pub) {
          try { pub.destroy(); } catch {}
        }
        pub = createSingleClient(redisUrl, 'Publisher');
      }

      // Recreate subscriber if absent or closed
      if (!sub || !sub.isOpen) {
        if (sub) {
          try { sub.destroy(); } catch {}
        }
        sub = createSingleClient(redisUrl, 'Subscriber');
      }

      // Connect un-opened clients concurrently
      const connectTasks: Promise<unknown>[] = [];
      if (!pub.isOpen) {
        connectTasks.push(pub.connect());
      }
      if (!sub.isOpen) {
        connectTasks.push(sub.connect());
      }

      if (connectTasks.length > 0) {
        await Promise.all(connectTasks);
      }

      if (pub.isOpen && sub.isOpen) {
        publisherClient = pub;
        subscriberClient = sub;
        return { publisher: pub, subscriber: sub };
      }

      return null;
    } catch (error) {
      console.warn('[Paradox Redis Connection Error]:', error instanceof Error ? error.message : error);
      // Clean up failed clients instantaneously so next request starts fresh
      try { pub?.destroy(); } catch {}
      try { sub?.destroy(); } catch {}
      publisherClient = null;
      subscriberClient = null;
      return null;
    } finally {
      connectionPromise = null;
    }
  })();

  return connectionPromise;
}

/**
 * Resets existing Redis client singletons (primarily for tests and graceful restart).
 */
export async function resetRedisStreamClients(): Promise<void> {
  const pub = publisherClient;
  const sub = subscriberClient;
  publisherClient = null;
  subscriberClient = null;
  connectionPromise = null;
  try { pub?.destroy(); } catch {}
  try { sub?.destroy(); } catch {}
}

/**
 * Checks if Cloud Redis is configured and reachable for streaming.
 */
export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}

