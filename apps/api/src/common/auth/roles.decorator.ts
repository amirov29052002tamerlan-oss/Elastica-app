import { SetMetadata } from '@nestjs/common';
import type { Role } from '@elastica/shared';

// Roles are checked on the server by RolesGuard.
export const ROLES_KEY = 'roles';
/** Caller needs at least one of these roles. owner implies admin. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
