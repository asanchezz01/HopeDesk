import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Company, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS } from '../audit/audit.types';
import {
  normalizeClosingDate,
  normalizeHourlyRate,
  normalizeHoursAllowance,
} from '../parameters/parameters.service';
import { formatIsoDate, parseIsoDate } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyResponse, CreateCompanyDto, UpdateCompanyDto } from './dto/company.dto';

/** Empresas atendidas e os parâmetros do contrato de cada uma. */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<CompanyResponse[]> {
    const companies = await this.prisma.company.findMany({ orderBy: { name: 'asc' } });
    return companies.map(toCompanyResponse);
  }

  async create(dto: CreateCompanyDto): Promise<CompanyResponse> {
    const created = await this.prisma.company
      .create({ data: { name: dto.name, ...toContractData(dto) } })
      .catch(translateUniqueViolation);

    await this.audit.record({
      action: AUDIT_ACTIONS.COMPANY_CREATED,
      entityType: 'company',
      entityId: created.id,
      metadata: { name: created.name },
    });
    return toCompanyResponse(created);
  }

  async update(id: number, dto: UpdateCompanyDto): Promise<CompanyResponse> {
    await this.findOrFail(id);
    const updated = await this.prisma.company
      .update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...toContractData(dto),
        },
      })
      .catch(translateUniqueViolation);

    await this.audit.record({
      action: AUDIT_ACTIONS.COMPANY_UPDATED,
      entityType: 'company',
      entityId: id,
      metadata: { changedFields: Object.keys(dto).join(',') },
    });
    return toCompanyResponse(updated);
  }

  /** Só empresa sem nada vinculado: as FKs RESTRICT garantem, aqui vira 409. */
  async remove(id: number): Promise<void> {
    const existing = await this.findOrFail(id);
    try {
      await this.prisma.company.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'Não é possível excluir uma empresa com usuários, chamados, módulos ou pagamentos.',
        );
      }
      throw error;
    }
    await this.audit.record({
      action: AUDIT_ACTIONS.COMPANY_DELETED,
      entityType: 'company',
      entityId: id,
      metadata: { name: existing.name },
    });
  }

  private async findOrFail(id: number): Promise<Company> {
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) {
      throw new NotFoundException('Empresa não encontrada.');
    }
    return company;
  }
}

/** Mesma normalização que os parâmetros globais usavam (vírgula, >= 0, data válida). */
function toContractData(dto: UpdateCompanyDto) {
  return {
    ...(dto.monthlyHoursAllowance !== undefined
      ? { monthlyHoursAllowance: normalizeHoursAllowance(dto.monthlyHoursAllowance) }
      : {}),
    ...(dto.activityHourlyRate !== undefined
      ? { activityHourlyRate: normalizeHourlyRate(dto.activityHourlyRate) }
      : {}),
    ...(dto.hoursBankClosingDate !== undefined
      ? {
          hoursBankClosingDate: parseIsoDate(
            normalizeClosingDate(dto.hoursBankClosingDate),
            'data de fechamento',
          ),
        }
      : {}),
  };
}

function translateUniqueViolation(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException('Já existe uma empresa com este nome.');
  }
  throw error;
}

export function toCompanyResponse(company: Company): CompanyResponse {
  return {
    id: company.id,
    name: company.name,
    monthlyHoursAllowance: company.monthlyHoursAllowance.toFixed(2),
    activityHourlyRate: company.activityHourlyRate.toFixed(2),
    hoursBankClosingDate: formatIsoDate(company.hoursBankClosingDate),
  };
}
