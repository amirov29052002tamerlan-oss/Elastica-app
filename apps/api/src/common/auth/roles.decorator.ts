import { SetMetadata } from '@nestjs/common';
import type { Role } from '@elastica/shared';

// Roles are checked on the server. The guard that reads this metadata arrives with auth in stage 1.
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
