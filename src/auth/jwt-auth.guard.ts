import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

export const REQUIRED_SCOPE = 'reports:write';

interface AccessTokenPayload {
  sub?: string;
  scope?: string;
}

/**
 * Verifies an `Authorization: Bearer <jwt>` access token.
 *
 * The signature, expiry, issuer and audience all come from `verifyAsync`, so a
 * token minted for another service or another audience is rejected even when
 * the secret is the same. The scope check is separate: a valid token without
 * `reports:write` is authenticated but not authorised.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization;

    if (header === undefined || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }

    const token = header.slice('Bearer '.length).trim();
    let payload: AccessTokenPayload;

    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_SECRET'),
        issuer: this.config.get<string>('JWT_ISSUER'),
        audience: this.config.get<string>('JWT_AUDIENCE'),
      });
    } catch {
      // Never leak why verification failed: expired, wrong secret, wrong
      // issuer/audience and malformed all answer 401.
      throw new UnauthorizedException('Invalid or expired token');
    }

    const scopes = payload.scope?.split(' ') ?? [];
    if (!scopes.includes(REQUIRED_SCOPE)) {
      throw new UnauthorizedException(`Missing scope ${REQUIRED_SCOPE}`);
    }

    (request as Request & { user?: AccessTokenPayload }).user = payload;

    return true;
  }
}
