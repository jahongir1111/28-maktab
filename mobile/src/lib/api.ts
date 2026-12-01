import { apiConfigured, apiUrl } from './config';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

/** The bearer token used for every request (kept in memory; persisted by the auth layer). */
export function setApiToken(t: string | null) {
  token = t;
}
export function getApiToken() {
  return token;
}
/** Called once when the server says the session is no longer valid. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export function authHeaders(method: string): Record<string, string> {
  return {
    Accept: 'application/json',
    // Same CSRF header the web client sends; harmless for bearer auth and required by the server.
    ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  if (!apiConfigured()) throw new ApiError(0, 'config', 'Server manzili kiritilmagan — kirish oynasidagi «Server» tugmasi orqali kiriting.');
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      method,
      headers: { ...authHeaders(method), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'Server bilan aloqa yo‘q. Internetni tekshiring.');
  }
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    if (res.status === 401 && token && path !== '/api/auth/login') onUnauthorized?.();
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Xatolik (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Kutilmagan xatolik yuz berdi';
}
