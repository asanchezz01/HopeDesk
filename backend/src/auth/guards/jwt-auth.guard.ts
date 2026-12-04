import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { setRequestUser } from '../../common/observability/request-context';
import {
  ALLOW_PASSWORD_CHANGE_PENDING_KEY,
  IS_PUBLIC_KEY,
} from '../../common/decorators/public.decorator';
import { TokenService } from '../token.service';

/**
 * Autenticação por Bearer token.
 *
 * Também aplica o equivalente ao `enforce_password_change` do legado: um usuário
 * com `mustChangePassword` só acessa rotas marcadas com
 * `@AllowPasswordChangePending()` (troca de senha, logout e usuário atual).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException('Autenticação obrigatória.');
    }

    const user = await this.tokenService.verifyAccessToken(token);

    // Técnico escolhe a empresa ativa pelo cabeçalho. Cliente NUNCA: a empresa
    // dele vem do token, e um cabeçalho forjado é ignorado.
    if (user.role !== 'client') {
      user.companyId = parseCompanyHeader(request.headers['x-company-id']);
    }

    // A identidade só é conhecida aqui — o middleware de correlation ID roda
    // antes dos guards. Anexá-la ao contexto faz todo log e todo registro de
    // auditoria emitido daqui em diante saber de quem foi a ação, sem precisar
    // receber o usuário por parâmetro.
    setRequestUser(user.id);

    if (user.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        ALLOW_PASSWORD_CHANGE_PENDING_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!allowed) {
        throw new ForbiddenException(
          'Você precisa definir uma nova senha antes de continuar.',
        );
      }
    }

    // Fonte única de identidade para controllers e services.
    (request as Request & { user?: unknown }).user = user;
    return true;
  }
}

function parseCompanyHeader(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^[1-9]\d{0,8}$/.test(value.trim()) ? Number(value.trim()) : null;
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.authorization;
  if (!header) return null;

  const [scheme, value] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !value) return null;

  return value.trim() || null;
}
