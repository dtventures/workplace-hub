/** Small fetch wrapper for provider APIs: bearer auth, JSON, readable errors. */
export async function api<T = unknown>(
  url: string,
  token: string,
  init: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${new URL(url).host} ${res.status}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
export const hoursAhead = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
