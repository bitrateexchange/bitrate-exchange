interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryStore = new Map<string, MemoryEntry<unknown>>();

export async function getCached<T>(key: string): Promise<T | null> {
  const local = memoryStore.get(key);
  if (local && local.expiresAt > Date.now()) {
    return local.value as T;
  }

  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (upstashUrl && upstashToken) {
    try {
      const res = await fetch(`${upstashUrl}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${upstashToken}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string | null };
        if (data.result) {
          const parsed = JSON.parse(data.result) as T;
          memoryStore.set(key, { value: parsed, expiresAt: Date.now() + 30_000 });
          return parsed;
        }
      }
    } catch {
      // Ignore Redis transient errors and fall back to memory cache
    }
  }

  return null;
}

export async function setCached<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  memoryStore.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });

  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (upstashUrl && upstashToken) {
    try {
      await fetch(`${upstashUrl}/set/${encodeURIComponent(key)}?EX=${ttlSeconds}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(value),
      });
    } catch {
      // Ignore Redis transient errors
    }
  }
}
