let csrf = '';
export function setCsrf(value) { csrf = value || ''; }

export class ApiError extends Error {
  constructor(message, status, payload) { super(message); this.status = status; this.payload = payload; }
}

export async function api(path, method = 'GET', body, options = {}) {
  const {rawResponse, headers, ...rest} = options;
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin', ...rest,
    headers: {'Content-Type': 'application/json', ...(csrf ? {'X-CSRF-Token': csrf} : {}), ...(headers || {})},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (rawResponse && response.ok) return response;
  let data = null;
  const text = await response.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = {detail: text.slice(0, 200)}; }
  if (!response.ok) {
    const d = data?.error || data?.detail;
    const message = typeof d === 'string' ? d : Array.isArray(d) ? d.map(x => x.msg).join('；') : d?.message || `请求失败（${response.status}）`;
    throw new ApiError(message, response.status, data);
  }
  return data;
}
