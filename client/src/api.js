async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  getHealth: () => request('/api/health'),
  // Accounts
  getAccounts: () => request('/api/accounts'),
  createAccount: (body) => request('/api/accounts', { method: 'POST', body }),
  updateAccount: (id, body) => request(`/api/accounts/${id}`, { method: 'PUT', body }),
  rotateAccountKey: (id) => request(`/api/accounts/${id}/rotate-key`, { method: 'POST' }),
  testImap: (id, body) => request(`/api/accounts/${id}/test-imap`, { method: 'POST', body }),
  syncImap: (id) => request(`/api/accounts/${id}/sync-imap`, { method: 'POST' }),
  debugImap: (id) => request(`/api/accounts/${id}/debug-imap`, { method: 'POST' }),

  // Bookings & Calendar
  getSummary: (date) => request(`/api/bookings/summary${date ? `?date=${date}` : ''}`),
  getCalendar: (start, end, accountId = 'all') =>
    request(`/api/bookings/calendar?start=${start}&end=${end}&account_id=${accountId}`),
  getBookings: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/bookings${qs ? `?${qs}` : ''}`);
  },
  createBooking: (body) => request('/api/bookings', { method: 'POST', body }),
  updateBooking: (id, body) => request(`/api/bookings/${id}`, { method: 'PUT', body }),
  deleteBooking: (id) => request(`/api/bookings/${id}`, { method: 'DELETE' }),
  clearDemoBookings: () => request('/api/bookings/demo/clear', { method: 'DELETE' }),

  // Integrations
  parseEmailPreview: (body) => request('/api/integrations/parse-email-preview', { method: 'POST', body }),

  // Reminders & Webhooks
  getChannels: () => request('/api/reminders/channels'),
  createChannel: (body) => request('/api/reminders/channels', { method: 'POST', body }),
  updateChannel: (id, body) => request(`/api/reminders/channels/${id}`, { method: 'PUT', body }),
  deleteChannel: (id) => request(`/api/reminders/channels/${id}`, { method: 'DELETE' }),
  testChannel: (id) => request(`/api/reminders/channels/${id}/test`, { method: 'POST' }),

  getReminderSettings: () => request('/api/reminders/settings'),
  updateReminderSettings: (body) => request('/api/reminders/settings', { method: 'PUT', body }),

  getReminders: (status = 'all') => request(`/api/reminders?status=${status}`),
  createReminder: (body) => request('/api/reminders', { method: 'POST', body }),
  sendReminderNow: (id) => request(`/api/reminders/${id}/send-now`, { method: 'POST' }),
  dismissReminder: (id) => request(`/api/reminders/${id}/dismiss`, { method: 'POST' }),
  deleteReminder: (id) => request(`/api/reminders/${id}`, { method: 'DELETE' }),

  getDigestPreview: () => request('/api/reminders/digest/preview'),
  sendDigestNow: () => request('/api/reminders/digest/send-now', { method: 'POST' }),
  getNotificationLogs: () => request('/api/reminders/logs'),
};
