import { type SeatsEvent, WS_NAMESPACES, WS_PATH } from '@elastica/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from '../config';
import { applySeats } from '../lib/schedule';

let socket: Socket | null = null;

function liveSocket(): Socket {
  socket ??= io(`${API_URL}${WS_NAMESPACES.live}`, {
    path: WS_PATH,
    transports: ['websocket'],
    reconnectionDelayMax: 10_000,
  });
  return socket;
}

/**
 * Live seat counters (CLAUDE.md, «Расписание»: без ручного обновления). Subscribes to the
 * given sessions on /live and patches every cached list and detail that contains them.
 */
export function useLiveSeats(sessionIds: readonly string[]) {
  const qc = useQueryClient();
  const key = useMemo(() => [...sessionIds].sort().join(','), [sessionIds]);
  useEffect(() => {
    if (!key) return;
    const s = liveSocket();
    const ids = key.split(',');
    const watch = () => s.emit('watch', { sessionIds: ids.slice(0, 300) });
    const onSeats = (e: SeatsEvent) => {
      qc.setQueriesData({ queryKey: ['sessions'] }, (old: never) => applySeats(old, e));
      qc.setQueriesData({ queryKey: ['session', e.sessionId] }, (old: never) => {
        const one = old as { id: string } | undefined;
        return (one ? applySeats([one as never], e)?.[0] : old) as never;
      });
    };
    watch();
    s.on('connect', watch);
    s.on('seats', onSeats);
    return () => {
      s.off('connect', watch);
      s.off('seats', onSeats);
    };
  }, [key, qc]);
}
