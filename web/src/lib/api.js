export class ApiError extends Error {
  constructor(status, code, message, candidates) {
    super(message);
    this.status = status;
    this.code = code;
    /** Extra detail some errors carry (e.g. the possible import kinds). */
    this.candidates = candidates;
  }
}

async function request(method, url, body) {
  const form = body instanceof FormData;
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        // Multipart bodies get their boundary header from the browser.
        ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
        // Required by the server's CSRF protection for every mutating request.
        ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Server bilan aloqa yo‘q. Internetni tekshiring.');
  }
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = data?.error;
    if (res.status === 413) throw new ApiError(413, 'file_too_large', 'Fayl juda katta.');
    // No answer of ours: a proxy (Caddy, the development server) says the API is down or restarting.
    if (!err && res.status >= 500)
      throw new ApiError(
        res.status,
        'unavailable',
        res.status === 502 || res.status === 503 || res.status === 504 || res.status === 500
          ? 'Server hozir javob bermayapti (qayta ishga tushmoqda yoki to‘xtagan). Birozdan so‘ng qayta urinib ko‘ring.'
          : `Serverda nosozlik (${res.status}). Birozdan so‘ng qayta urinib ko‘ring.`,
      );
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Xatolik (${res.status})`, err?.candidates);
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body) => request('PATCH', url, body),
  put: (url, body) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
  /** multipart/form-data POST (file uploads). */
  upload: (url, form) => request('POST', url, form),
};

/**
 * multipart POST with upload progress (large lesson videos): `onProgress(0..1)`; `signal` cancels.
 * Answers and errors are read the same way as every other request.
 */
export function uploadWithProgress(url, form, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('x-m28-csrf', '1');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      if (xhr.status === 413 && !data?.error) return reject(new ApiError(413, 'file_too_large', 'Fayl juda katta.'));
      const err = data?.error;
      reject(new ApiError(xhr.status, err?.code ?? 'error', err?.message ?? `Xatolik (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Yuklash uzildi — internetni tekshirib, qayta urinib ko‘ring.'));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Yuklash to‘xtatildi.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/** Address of a stored file; access is checked by the server on every request. */
export const fileUrl = (id, download = false) => `/api/files/${id}${download ? '?download=1' : ''}`;

export const qs = (params) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
