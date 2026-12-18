import { type AuthTokens, type Me, authLogout, authMe, authRefresh } from '@elastica/api-client';
import { create } from 'zustand';
import { secureStorage } from './storage';

const REFRESH_KEY = 'elastica.refresh';
const USER_KEY = 'elastica.user';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  accessToken: string | null;
  refreshToken: string | null;
  user: Me | null;
}

/** Session state: access token in memory only, refresh token in the Keychain / Keystore. */
export const useAuth = create<AuthState>(() => ({
  status: 'loading',
  accessToken: null,
  refreshToken: null,
  user: null,
}));

let refreshing: Promise<boolean> | null = null;

export const auth = {
  /** App start: restore the session from the stored refresh token (works offline too). */
  async hydrate() {
    const [refreshToken, userJson] = await Promise.all([
      secureStorage.get(REFRESH_KEY),
      secureStorage.get(USER_KEY),
    ]);
    if (!refreshToken) {
      useAuth.setState({ status: 'signedOut' });
      return;
    }
    const user = userJson ? (JSON.parse(userJson) as Me) : null;
    useAuth.setState({ status: 'signedIn', refreshToken, user });
    // a fresh access token in the background; offline we keep showing the cache
    void auth.refresh();
  },

  async signIn(tokens: AuthTokens) {
    await secureStorage.set(REFRESH_KEY, tokens.refreshToken);
    await secureStorage.set(USER_KEY, JSON.stringify(tokens.user));
    useAuth.setState({
      status: 'signedIn',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: tokens.user,
    });
  },

  async setUser(user: Me) {
    await secureStorage.set(USER_KEY, JSON.stringify(user));
    useAuth.setState({ user });
  },

  /** Rotates the refresh token. One refresh at a time; concurrent 401s wait for it. */
  refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      const refreshToken = useAuth.getState().refreshToken;
      if (!refreshToken) return false;
      try {
        const res = await authRefresh({ refreshToken });
        await auth.signIn(res.data);
        return true;
      } catch (e) {
        // a rejected token ends the session; a network error keeps it for later
        if ((e as { status?: number }).status === 401) await auth.clear();
        return false;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  },

  async reloadUser() {
    const res = await authMe();
    await auth.setUser(res.data);
    return res.data;
  },

  async signOut() {
    const refreshToken = useAuth.getState().refreshToken;
    if (refreshToken) await authLogout({ refreshToken }).catch(() => undefined);
    await auth.clear();
  },

  async clear() {
    await secureStorage.set(REFRESH_KEY, null);
    await secureStorage.set(USER_KEY, null);
    useAuth.setState({ status: 'signedOut', accessToken: null, refreshToken: null, user: null });
  },
};
