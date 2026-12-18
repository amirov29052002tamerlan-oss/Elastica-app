'use client';

import { WS_NAMESPACES, WS_PATH } from '@elastica/shared';
import { useEffect } from 'react';
import { io } from 'socket.io-client';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

/**
 * Live roster: socket.io /staff, `roster:watch` → `roster` / `roster:changed`. The access
 * token for the handshake comes from the BFF (the refresh token never leaves the server).
 * Without a connection the page still refreshes on focus and after every action.
 */
export function useRosterLive(sessionId: string, onChange: () => void) {
  useEffect(() => {
    let socket: ReturnType<typeof io> | null = null;
    let stopped = false;
    void (async () => {
      const res = await fetch('/api/bff/ws-token', { cache: 'no-store' }).catch(() => null);
      if (!res?.ok || stopped) return;
      const { accessToken } = (await res.json()) as { accessToken: string };
      socket = io(`${API_URL}${WS_NAMESPACES.staff}`, {
        path: WS_PATH,
        transports: ['websocket'],
        auth: { accessToken },
      });
      socket.on('connect', () => socket?.emit('roster:watch', { sessionId }));
      socket.on('roster', onChange);
      socket.on('roster:changed', onChange);
    })();
    return () => {
      stopped = true;
      socket?.disconnect();
    };
    // onChange is a stable refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
}
