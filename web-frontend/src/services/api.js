import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
});

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

// Request interceptor: attach Bearer token from localStorage
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor: on 401 (except /auth/login), clear token and call handler
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config && error.config.url ? error.config.url : '';
    if (error.response && error.response.status === 401 && !url.includes('/auth/login')) {
      localStorage.removeItem('token');
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }
    return Promise.reject(error);
  }
);

export default api;
