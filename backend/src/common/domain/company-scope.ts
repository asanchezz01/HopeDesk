import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/auth.types';

/**
 * Empresa ativa, obrigatória. Listagens, banco de horas, relatórios e
 * pagamentos são de UM contrato: somar empresas diferentes daria número errado.
 */
export function activeCompanyId(user: AuthenticatedUser): number {
  if (user.companyId === null) {
    throw new BadRequestException('Selecione a empresa.');
  }
  return user.companyId;
}

/**
 * Chamados no escopo do usuário: os da empresa ativa e, para cliente, só os
 * dele. Único ponto de isolamento de listagens e totais — use-o em vez de
 * montar o filtro à mão.
 */
export function ticketScope(user: AuthenticatedUser): Prisma.TicketWhereInput {
  return {
    companyId: activeCompanyId(user),
    ...(user.role === 'client' ? { clientId: user.id } : {}),
  };
}
