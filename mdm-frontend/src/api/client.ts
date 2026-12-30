export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  timestamp: number;
}

export interface PageResult<T> {
  records: T[];
  total: number;
  page: number;
  size: number;
}

export interface MdmSecurityHeaders {
  token?: string;
  roleId?: string;
  username?: string;
}

let currentSecurityHeaders: MdmSecurityHeaders = {};

export function setMdmSecurityHeaders(patch: MdmSecurityHeaders) {
  currentSecurityHeaders = { ...patch };
}

export function getMdmSecurityHeaders(): MdmSecurityHeaders {
  return { ...currentSecurityHeaders };
}

function applySecurityHeaders(headers: Headers) {
  if (currentSecurityHeaders.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${currentSecurityHeaders.token}`);
  }
  if (currentSecurityHeaders.roleId && !headers.has('X-Mdm-Role-Id')) {
    headers.set('X-Mdm-Role-Id', currentSecurityHeaders.roleId);
  }
  if (currentSecurityHeaders.username && !headers.has('X-Mdm-Username')) {
    headers.set('X-Mdm-Username', currentSecurityHeaders.username);
  }
}

export function buildQueryString(params?: Record<string, any>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      search.append(k, String(v));
    }
  });
  const s = search.toString();
  return s ? `?${s}` : '';
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  applySecurityHeaders(headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...init, headers });
  const text = await resp.text();
  let json: ApiResponse<T> | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${text || resp.statusText}`);
    }
    throw new Error('响应格式解析失败');
  }
  if (!resp.ok || !json || json.code !== 200) {
    throw new Error(json?.message || `请求失败 (${resp.status})`);
  }
  return json.data;
}

export async function apiDownload(
  url: string,
  init: RequestInit | undefined,
  fallbackFilename: string
): Promise<void> {
  const headers = new Headers(init?.headers || {});
  applySecurityHeaders(headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...init, headers });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(errText || `下载失败 (${resp.status})`);
  }
  const blob = await resp.blob();
  const disposition = resp.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(blobUrl);
}
