import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';
import { WS_PATH } from '@elastica/shared';
import { ENV, type Env } from '../../config/env.js';

/**
 * socket.io on the API's HTTP server (path /ws) with the Redis adapter, so events emitted by
 * one API instance reach sockets connected to another.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly env: Env;
  private clients: Redis[] = [];

  constructor(app: INestApplicationContext) {
    super(app);
    this.env = app.get<Env>(ENV);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      path: WS_PATH,
      cors: { origin: this.env.CORS_ORIGINS, credentials: true },
    } as ServerOptions) as Server;
    if (!this.clients.length) {
      const pub = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      const sub = pub.duplicate();
      this.clients = [pub, sub];
      server.adapter(createAdapter(pub, sub));
    }
    return server;
  }

  override async close(server: Server) {
    await super.close(server);
    const clients = this.clients;
    this.clients = [];
    await Promise.all(clients.map((c) => c.quit().catch(() => undefined)));
  }
}
