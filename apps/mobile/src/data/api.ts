import { configureApiClient } from '@elastica/api-client';
import { API_URL } from '../config';
import { auth, useAuth } from './auth';

/** The generated client is the only way the app talks to the API (no hand-written fetch). */
export function setupApi() {
  configureApiClient({
    baseUrl: API_URL,
    getAccessToken: async (url) => {
      // auth calls go without waiting: the refresh call itself must not wait for a refresh
      if (url.startsWith('/auth/')) return useAuth.getState().accessToken;
      const s = useAuth.getState();
      // after a cold start the access token comes from the stored refresh token first
      if (!s.accessToken && s.refreshToken) await auth.refresh();
      return useAuth.getState().accessToken;
    },
    onUnauthorized: () => auth.refresh(),
  });
}
