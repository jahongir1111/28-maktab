import { Platform } from 'react-native';
import { ApiError, authHeaders } from './api';
import { apiConfigured, apiUrl } from './config';

/** A file picked on the phone (expo-document-picker): a local uri, or a web File in the browser build. */
export type PickedFile = { uri: string; name: string; mimeType?: string | null; file?: Blob | null };

/**
 * Multipart upload with the app's token (same rules as the website's forms: the server checks the
 * file type by its content, size limits and the person's rights).
 */
export async function apiUpload<T>(path: string, fields: Record<string, string>, file: PickedFile | null, fileField = 'file'): Promise<T> {
  if (!apiConfigured()) throw new ApiError(0, 'config', 'Server manzili kiritilmagan — kirish oynasidagi «Server» tugmasi orqali kiriting.');
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) {
    if (Platform.OS === 'web' && file.file) form.append(fileField, file.file, file.name);
    // React Native's FormData sends { uri, name, type } as a file part.
    else form.append(fileField, { uri: file.uri, name: file.name, type: file.mimeType ?? 'application/octet-stream' } as unknown as Blob);
  }
  let res: Response;
  try {
    // No Content-Type here: fetch adds the multipart boundary itself.
    res = await fetch(`${apiUrl()}${path}`, { method: 'POST', headers: authHeaders('POST'), body: form });
  } catch {
    throw new ApiError(0, 'network', 'Server bilan aloqa yo‘q. Internetni tekshiring.');
  }
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Xatolik (${res.status})`);
  }
  return data as T;
}
