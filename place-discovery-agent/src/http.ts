import { RequestTimeoutError } from './errors';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface JsonResponse {
  status: number;
  body: unknown;
}

/** Sends a request and reads the JSON body, aborting the whole exchange after timeoutMs. */
export async function fetchJson(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<JsonResponse> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RequestTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  const exchange = (async (): Promise<JsonResponse> => {
    const response = await fetchFn(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown;
    try {
      body = text === '' ? undefined : JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  })();

  try {
    return await Promise.race([exchange, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Builds the Authorization header for a service-to-service call. */
export function bearerHeaders(token: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}
