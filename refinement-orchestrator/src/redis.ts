import { Redis } from 'ioredis';

/** The slice of Redis the orchestrator uses: expiring keys and pub/sub. */
export interface RedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: (message: string) => void): Promise<void>;
  close(): Promise<void>;
}

/** Adapts an ioredis connection (plus a dedicated subscriber connection) to {@link RedisClient}. */
export function createIoRedisClient(url: string): RedisClient {
  const commands = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: 2 });
  let subscriber: Redis | undefined;

  return {
    async get(key: string): Promise<string | null> {
      return commands.get(key);
    },
    async set(key: string, value: string, ttlSeconds: number): Promise<void> {
      await commands.set(key, value, 'EX', ttlSeconds);
    },
    async publish(channel: string, message: string): Promise<void> {
      await commands.publish(channel, message);
    },
    async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
      subscriber = subscriber ?? commands.duplicate();
      subscriber.on('message', (received: string, message: string) => {
        if (received === channel) handler(message);
      });
      await subscriber.subscribe(channel);
    },
    async close(): Promise<void> {
      await commands.quit();
      if (subscriber) await subscriber.quit();
    },
  };
}
