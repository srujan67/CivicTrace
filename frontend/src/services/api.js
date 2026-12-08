async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'include',
    ...options,
    headers: options.body instanceof FormData ? options.headers : { 'Content-Type': 'application/json', ...options.headers }
  });
  const body = await response.json().catch(() => ({ success: false }));
  if (!response.ok) {
    const error = new Error(body.error?.message || 'Request failed');
    error.status = response.status;
    error.details = body.details;
    error.code = body.error?.code;
    throw error;
  }
  return body.data;
}

export const api = {
  me: () => request('/api/auth/me'),
  register: data => request('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: data => request('/api/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  reports: params => request(`/api/reports?${new URLSearchParams(params)}`),
  mapReports: params => request(`/api/reports/map?${new URLSearchParams(params || {})}`),
  report: id => request(`/api/reports/${id}`),
  profileReports: () => request('/api/reports/profile/me'),
  createReport: form => request('/api/reports', { method: 'POST', body: form })
};
