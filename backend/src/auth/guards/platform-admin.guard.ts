import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthenticatedRequest } from './session-auth.guard.js';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user?.isPlatformAdmin || request.user.scope !== 'PLATFORM_ADMIN') {
      throw new ForbiddenException('Platform Admin access required');
    }

    return true;
  }
}
