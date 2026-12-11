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
  solvedReports: params => request(`/api/reports/solved?${new URLSearchParams(params || {})}`),
  mapReports: params => request(`/api/reports/map?${new URLSearchParams(params || {})}`),
  report: id => request(`/api/reports/${id}`),
  profileReports: () => request('/api/reports/profile/me'),
  createReport: form => request('/api/reports', { method: 'POST', body: form }),
  submitObservation: (id, payload) =>
    request(`/api/reports/${id}/observations`, {
      method: 'POST',
      body: payload instanceof FormData ? payload : JSON.stringify(payload)
    }),
  reviewReportLink: (reportId, linkId, payload) =>
    request(`/api/reports/${reportId}/links/${linkId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  withdrawReport: (id, payload) =>
    request(`/api/reports/${id}/withdraw`, {
      method: 'POST',
      body: JSON.stringify(payload || {})
    }),
  moderateReport: (id, payload) =>
    request(`/api/reports/${id}/moderate`, {
      method: 'POST',
      body: JSON.stringify(payload)
    })
};
