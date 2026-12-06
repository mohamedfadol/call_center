(function () {
  'use strict';
  const TOKEN_KEY = 'bevatel_token';

  function notifyError(message) {
    if (typeof window.BevatelToast?.error === 'function') {
      window.BevatelToast.error(message);
      return true;
    }
    console.error(message);
    return false;
  }

  function notifyApiError(data, fallbackMessage) {
    if (typeof window.BevatelToast?.apiError === 'function') {
      window.BevatelToast.apiError(data);
      return true;
    }
    return notifyError(data?.message || fallbackMessage);
  }

  async function apiRequest(url, options = {}) {
    const {
      auth = true,
      showErrors = true,
      redirectOnUnauthorized = true,
      responseType = 'json',
      ...fetchOptions
    } = options;

    if (!['json', 'blob', 'text', 'response'].includes(responseType)) {
      throw new TypeError('Unsupported API response type');
    }

    const token = localStorage.getItem(TOKEN_KEY);
    if (auth && !token) {
      const error = new Error('You are not signed in. Please sign in again.');
      error.status = 401;
      error.toastShown = showErrors ? notifyError(error.message) : false;
      if (redirectOnUnauthorized) window.location.href = '/admin';
      throw error;
    }

    const headers = new Headers(fetchOptions.headers || {});
    if (!headers.has('Accept')) {
      headers.set('Accept', responseType === 'blob' ? 'application/octet-stream' : 'application/json');
    }
    if (auth && token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (fetchOptions.body != null && !(fetchOptions.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let response;
    try {
      response = await fetch(url, { ...fetchOptions, headers });
    } catch (cause) {
      if (cause?.name === 'AbortError') throw cause;
      const error = new Error('Unable to connect to server. Please try again.', { cause });
      error.toastShown = showErrors ? notifyError(error.message) : false;
      throw error;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('/json') || contentType.includes('+json');

    if (!response.ok) {
      let payload = null;
      try {
        payload = isJson ? await response.json() : await response.text();
      } catch (cause) {
        if (cause?.name === 'AbortError') throw cause;
      }
      const fallback = response.status === 401 && auth
        ? 'Your session has expired.'
        : `Request failed (${response.status})`;
      const message = payload && typeof payload === 'object' && typeof payload.message === 'string'
        ? payload.message
        : fallback;
      const error = new Error(message);
      error.status = response.status;
      error.data = payload;
      if (response.status === 401 && auth) {
        error.toastShown = showErrors ? notifyError(message) : false;
        if (redirectOnUnauthorized) {
          localStorage.removeItem(TOKEN_KEY);
          window.location.href = '/admin';
        }
      } else {
        const structured = payload && typeof payload === 'object' ? payload : { message };
        error.toastShown = showErrors ? notifyApiError(structured, message) : false;
      }
      throw error;
    }

    if (responseType === 'response') return response;

    let data;
    if (responseType === 'blob') data = await response.blob();
    else if (responseType === 'text') data = await response.text();
    else {
      try {
        data = await response.json();
      } catch (cause) {
        if (cause?.name === 'AbortError') throw cause;
        data = null;
      }
    }

    if (data && typeof data === 'object' && !(data instanceof Blob) && data.success === false) {
      const error = new Error(data.message || `Request failed (${response.status})`);
      error.status = response.status;
      error.data = data;
      error.toastShown = showErrors ? notifyApiError(data, error.message) : false;
      throw error;
    }
    return data;
  }

  window.apiRequest = apiRequest;
})();
