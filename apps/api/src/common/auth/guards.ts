import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@elastica/shared';
import { AppException } from '../errors/app-exception.js';
import { type AuthUser, IS_PUBLIC_KEY } from './auth-user.js';
import { ROLES_KEY } from './roles.decorator.js';

interface Req {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthUser;
}

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtService) private readonly jwt: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Req>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const header = req.headers.authorization;
    const token =
      typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (token) {
      try {
        const payload = await this.jwt.verifyAsync<{ sub: string; roles: Role[]; typ?: string }>(
          token,
        );
        if (payload.typ === 'access') req.user = { id: payload.sub, roles: payload.roles };
      } catch {
        // invalid or expired: treated as anonymous below
      }
    }
    if (isPublic || req.user) return true;
    throw new AppException(
      'UNAUTHORIZED',
      'Access token missing or invalid',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

/** Global guard: enforces @Roles(...). owner passes every admin check. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required?.length) return true;
    const user = ctx.switchToHttp().getRequest<Req>().user;
    if (user && hasAnyRole(user.roles, required)) return true;
    throw new AppException('FORBIDDEN', 'Insufficient role', HttpStatus.FORBIDDEN);
  }
}

export function hasAnyRole(have: readonly Role[], need: readonly Role[]): boolean {
  return need.some((r) => have.includes(r) || (r === 'admin' && have.includes('owner')));
}
