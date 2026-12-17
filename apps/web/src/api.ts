const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function token(): string | null {
  return localStorage.getItem('daviya_token');
}

export function setToken(value: string | null): void {
  if (value) localStorage.setItem('daviya_token', value);
  else localStorage.removeItem('daviya_token');
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const jwt = token();
  if (jwt) headers.set('Authorization', `Bearer ${jwt}`);
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('ارتباط با سرور برقرار نشد. اتصال شبکه و اجرای API را بررسی کنید.', 0);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const raw = (body as { message?: string | string[] }).message;
    const message = Array.isArray(raw) ? raw.join(' ') : raw;
    throw new ApiError(message || `خطای سرور (${response.status})`, response.status);
  }
  return body as T;
}
