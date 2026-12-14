import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@elastica/shared';

/** Who is calling, taken from a verified access token. */
export interface AuthUser {
  id: string;
  roles: Role[];
}

export const STAFF_ROLES: Role[] = ['trainer', 'admin', 'owner'];
export const isStaff = (u: AuthUser | undefined) =>
  !!u && u.roles.some((r) => r === 'admin' || r === 'owner');

export const IS_PUBLIC_KEY = 'isPublic';
/** Route works without a token; a valid token still sets the user. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined =>
    ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user,
);
