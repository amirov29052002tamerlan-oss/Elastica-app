import {
  applyDecorators,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiSecurity } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-user.js';
import { type AuthKiosk, KioskService } from './kiosk.service.js';

export const KIOSK_HEADER = 'x-kiosk-token';

interface Req {
  headers: Record<string, string | string[] | undefined>;
  kiosk?: AuthKiosk;
}

/** Lets a paired kiosk tablet in by its X-Kiosk-Token header. */
@Injectable()
export class KioskGuard implements CanActivate {
  constructor(@Inject(KioskService) private readonly kiosks: KioskService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Req>();
    const raw = req.headers[KIOSK_HEADER];
    req.kiosk = await this.kiosks.authenticate(typeof raw === 'string' ? raw : undefined);
    return true;
  }
}

/** Route for a kiosk tablet, not for a signed-in person. */
export const KioskAuth = () =>
  applyDecorators(
    Public(),
    UseGuards(KioskGuard),
    ApiSecurity('kiosk'),
    ApiHeader({
      name: 'X-Kiosk-Token',
      required: true,
      description: 'Device token from /kiosk/pair',
    }),
  );

export const CurrentKiosk = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthKiosk => ctx.switchToHttp().getRequest<Req>().kiosk!,
);
