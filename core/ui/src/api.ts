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
  return {
    get: (path) => call("GET", path),
    post: (path, body) => call("POST", path, body),
    put: (path, body) => call("PUT", path, body),
  };
}
