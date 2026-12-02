export function apiFetch(
  input: string,
  init: RequestInit = {},
  token?: string | null
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}

export async function readJsonSafe<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(
      `Backend API returned an empty response (HTTP ${res.status}). Make sure your latest code is pushed to GitHub and redeployed.`
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `Backend API did not return JSON (HTTP ${res.status}). Make sure the /api backend functions are deployed.`
    );
  }
}
