/** A failed zone API call: HTTP status (0 = network) and the server's error code. */
export class ZoneApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

/**
 * Authorised calls to the API for zone screens and pages. The shell builds it with the logged-in
 * user's token, so zones never handle tokens or URLs. Paths start at the API root, e.g. "/zone-a/responses".
 */
export interface ZoneApi {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  /**
   * Listens to a server-sent-events route. `onEvent` gets each event; after a reconnection it also gets
   * `{ type: "reconnected" }` (refetch what may have been missed). Where the platform cannot stream
   * (React Native on phones), it gets `{ type: "poll" }` every `pollMs` instead. Returns `stop`.
   */
  events(path: string, onEvent: (event: ZoneEvent) => void, opts?: { pollMs?: number }): () => void;
}

export interface ZoneEvent {
  type: string;
  data?: unknown;
}

/** Splits a server-sent-events buffer into complete events; returns them and the unfinished rest. */
export function parseSse(buffer: string): { events: ZoneEvent[]; rest: string } {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  const events: ZoneEvent[] = [];
  for (const block of blocks) {
    let type = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) continue; // comment / heartbeat
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    if (!data.length && type === "message") continue;
    const raw = data.join("\n");
    let parsed: unknown = raw;
    try {
      parsed = raw ? JSON.parse(raw) : undefined;
    } catch {
      /* plain text */
    }
    events.push({ type, data: parsed });
  }
  return { events, rest };
}

export function createZoneApi(
  baseUrl: string,
  getToken: () => string | null | Promise<string | null>,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): ZoneApi {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await getToken();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ZoneApiError(0, "network");
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ZoneApiError(res.status, (json as { error?: string }).error ?? "error");
    return json as T;
  }
  function events(path: string, onEvent: (e: ZoneEvent) => void, { pollMs = 20_000 } = {}) {
    let stopped = false;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    let connectedOnce = false;

    const schedule = (fn: () => void, ms: number) => {
      if (!stopped) timer = setTimeout(fn, ms);
    };
    const poll = () => {
      onEvent({ type: "poll" });
      schedule(poll, pollMs);
    };

    async function connect() {
      if (stopped) return;
      controller = new AbortController();
      try {
        const token = await getToken();
        const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${path}`, {
          headers: { accept: "text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
          signal: controller.signal,
        });
        const reader = res.ok ? res.body?.getReader?.() : undefined;
        if (!reader) {
          if (res.ok) return poll(); // no streaming here: fall back to polling
          throw new Error(`events ${res.status}`);
        }
        if (connectedOnce) onEvent({ type: "reconnected" });
        connectedOnce = true;
        delay = 1000;
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSse(buffer);
          buffer = parsed.rest;
          parsed.events.forEach(onEvent);
        }
      } catch {
        /* network error or stopped: retry below */
      }
      schedule(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    }

    void connect();
    return () => {
      stopped = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
    };
  }

  return {
    get: (path) => call("GET", path),
    post: (path, body) => call("POST", path, body),
    put: (path, body) => call("PUT", path, body),
    events,
  };
}
