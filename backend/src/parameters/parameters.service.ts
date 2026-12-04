import fs from 'node:fs';
import path from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import {
  SYSTEM_PARAMETER_DEFAULTS,
  SystemParameterKey,
} from '../common/domain/legacy-enums';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS } from '../audit/audit.types';
import { PrismaService } from '../prisma/prisma.service';
import {
  BrandingResponse,
  CompanyParametersResponse,
  PublicCompanyParametersResponse,
  UpdateCompanyParametersDto,
  UploadLogoDto,
  VisualIdentityResponse,
} from './dto/parameter.dto';

const LOGO_MAX_BYTES = 1024 * 1024; // 1 MB

/** Tipos de imagem aceitos para a logo (contentType -> extensão). */
const LOGO_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

/** Extensão -> contentType, usado ao servir a imagem gravada. */
const LOGO_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

export interface LogoFile {
  buffer: Buffer;
  contentType: string;
  size: number;
}

export type LogoVariant = 'light' | 'dark' | 'report';

const LOGO_VARIANTS = {
  light: { key: 'company_logo', stem: 'logo' },
  dark: { key: 'company_logo_dark', stem: 'logo-dark' },
  report: { key: 'report_logo', stem: 'logo-report' },
} as const satisfies Record<LogoVariant, { key: SystemParameterKey; stem: string }>;

type UploadLogoResponse =
  | { companyLogo: string; size: number; contentType: string }
  | { companyLogoDark: string; size: number; contentType: string }
  | { reportLogo: string; size: number; contentType: string };

type LogoResponseKey = 'companyLogo' | 'companyLogoDark' | 'reportLogo';

type RemoveLogoResponse =
  { companyLogo: string } | { companyLogoDark: string } | { reportLogo: string };

async function rmIfExists(target: string): Promise<void> {
  try {
    await fs.promises.unlink(target);
  } catch {
    // Arquivo ausente: nada a fazer.
  }
}

/**
 * Parâmetros da empresa (`system_parameter`).
 *
 * Reproduz `ensure_system_parameters`, `get_system_parameter` e
 * `set_system_parameter` do legado, incluindo os detalhes:
 *   - valor vazio cai para o default;
 *   - todo valor sofre `.strip()`;
 *
 * Os parâmetros de contrato (franquia, valor hora, fechamento) são de cada
 * empresa (`companies`); os normalizadores abaixo continuam servindo a eles.
 */
/**
 * Chaves em que uma string vazia GRAVADA é uma escolha, e não "não configurado".
 *
 * Para todas as outras, vazio cai no default: nome e endereço da empresa saem
 * no cabeçalho de todo relatório e não podem sumir porque alguém limpou o
 * campo. O título do cabeçalho é o contrário — apagá-lo é como se pede "só a
 * logo, sem texto ao lado".
 */
const BLANK_IS_A_CHOICE = new Set<SystemParameterKey>(['header_title']);

/**
 * Valor efetivo de uma chave, a partir do que está (ou não) gravado.
 *
 * Puro e exportado porque é aqui que mora a decisão sutil: chave AUSENTE é
 * sempre o default, mas chave PRESENTE com valor vazio depende de
 * `BLANK_IS_A_CHOICE`. Errar isso reverte em silêncio a escolha de quem
 * limpou o campo — o tipo de bug que só aparece quando alguém reclama que
 * "o nome voltou sozinho".
 */
export function resolveParameterValue(
  key: SystemParameterKey,
  stored: string | undefined,
): string {
  if (stored === undefined) return SYSTEM_PARAMETER_DEFAULTS[key];
  const value = stored.trim();
  return value !== '' || BLANK_IS_A_CHOICE.has(key)
    ? value
    : SYSTEM_PARAMETER_DEFAULTS[key];
}

@Injectable()
export class ParametersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly configService: ConfigService,
  ) {}

  /** Pasta física onde a logo é gravada (legenda, não um caminho de URL). */
  private get logoDir(): string {
    return (
      this.configService.get<string>('app.logoDir') ??
      path.resolve(process.cwd(), 'media', 'logo')
    );
  }

  /** `get_system_parameter(key, default)`: default quando ausente OU vazio. */
  async get(key: SystemParameterKey): Promise<string> {
    const record = await this.prisma.systemParameter.findUnique({ where: { key } });
    const value = record?.value?.trim();
    return value ? value : SYSTEM_PARAMETER_DEFAULTS[key];
  }

  /**
   * Lê várias chaves numa consulta só.
   *
   * Vazio GRAVADO cai no default — nome e endereço não podem sumir do cabeçalho
   * do relatório porque alguém apagou o campo. As exceções estão em
   * `BLANK_IS_A_CHOICE`, onde vazio é uma decisão e não um descuido.
   */
  async getMany(
    keys: SystemParameterKey[],
  ): Promise<Record<SystemParameterKey, string>> {
    const records = await this.prisma.systemParameter.findMany({
      where: { key: { in: keys } },
    });
    const byKey = new Map(records.map((record) => [record.key, record.value]));

    const result = {} as Record<SystemParameterKey, string>;
    for (const key of keys) {
      result[key] = resolveParameterValue(key, byKey.get(key));
    }
    return result;
  }

  /** Marca exibida antes do login. Só o texto — ver `BrandingResponse`. */
  async findBranding(): Promise<BrandingResponse> {
    const values = await this.getMany(['header_title']);
    return { headerTitle: values.header_title };
  }

  /** Cores aplicadas pela interface inclusive antes de existir sessão. */
  async findVisualIdentity(): Promise<VisualIdentityResponse> {
    const values = await this.getMany([
      'visual_primary_color',
      'visual_secondary_color',
      'visual_accent_color',
      'visual_info_color',
      'visual_danger_color',
    ]);
    return {
      primaryColor: values.visual_primary_color,
      secondaryColor: values.visual_secondary_color,
      accentColor: values.visual_accent_color,
      infoColor: values.visual_info_color,
      dangerColor: values.visual_danger_color,
    };
  }

  /** `ensure_system_parameters()`: cria o que falta, sem sobrescrever. */
  async ensureDefaults(): Promise<void> {
    const keys = Object.keys(SYSTEM_PARAMETER_DEFAULTS) as SystemParameterKey[];
    const existing = await this.prisma.systemParameter.findMany({
      where: { key: { in: keys } },
      select: { key: true },
    });
    const present = new Set(existing.map((record) => record.key));

    const missing = keys.filter((key) => !present.has(key));
    if (missing.length === 0) return;

    await this.prisma.systemParameter.createMany({
      data: missing.map((key) => ({
        key,
        value: SYSTEM_PARAMETER_DEFAULTS[key],
      })),
      skipDuplicates: true,
    });
  }

  async findPublic(): Promise<PublicCompanyParametersResponse> {
    const values = await this.getMany([
      'company_name',
      'company_address',
      'company_logo',
      'company_logo_dark',
      'header_title',
    ]);
    return {
      companyName: values.company_name,
      companyAddress: values.company_address,
      companyLogo: values.company_logo,
      companyLogoDark: values.company_logo_dark,
      headerTitle: values.header_title,
    };
  }

  async findAll(): Promise<CompanyParametersResponse> {
    await this.ensureDefaults();
    const values = await this.getMany([
      'company_name',
      'company_address',
      'company_logo',
      'company_logo_dark',
      'report_logo',
      'visual_primary_color',
      'visual_secondary_color',
      'visual_accent_color',
      'visual_info_color',
      'visual_danger_color',
      'header_title',
    ]);

    return {
      companyName: values.company_name,
      companyAddress: values.company_address,
      companyLogo: values.company_logo,
      companyLogoDark: values.company_logo_dark,
      reportLogo: values.report_logo,
      primaryColor: values.visual_primary_color,
      secondaryColor: values.visual_secondary_color,
      accentColor: values.visual_accent_color,
      infoColor: values.visual_info_color,
      dangerColor: values.visual_danger_color,
      headerTitle: values.header_title,
    };
  }

  async update(dto: UpdateCompanyParametersDto): Promise<CompanyParametersResponse> {
    const updates = new Map<SystemParameterKey, string>();

    if (dto.companyName !== undefined) {
      updates.set('company_name', dto.companyName);
    }
    if (dto.companyAddress !== undefined) {
      updates.set('company_address', dto.companyAddress);
    }
    if (dto.companyLogo !== undefined) {
      // Pode ser vazio: significa "sem logo", como no legado.
      updates.set('company_logo', dto.companyLogo);
    }
    if (dto.companyLogoDark !== undefined) {
      updates.set('company_logo_dark', dto.companyLogoDark);
    }
    if (dto.headerTitle !== undefined) {
      // Pode ser vazio: significa "só a logo, sem texto ao lado".
      updates.set('header_title', dto.headerTitle);
    }
    if (dto.primaryColor !== undefined)
      updates.set('visual_primary_color', dto.primaryColor);
    if (dto.secondaryColor !== undefined)
      updates.set('visual_secondary_color', dto.secondaryColor);
    if (dto.accentColor !== undefined)
      updates.set('visual_accent_color', dto.accentColor);
    if (dto.infoColor !== undefined) updates.set('visual_info_color', dto.infoColor);
    if (dto.dangerColor !== undefined)
      updates.set('visual_danger_color', dto.dangerColor);

    if (updates.size > 0) {
      // Uma transação só: os parâmetros são lidos em conjunto pelo banco de horas.
      await this.prisma.$transaction(
        Array.from(updates.entries()).map(([key, value]) =>
          this.prisma.systemParameter.upsert({
            where: { key },
            update: { value },
            create: { key, value },
          }),
        ),
      );

      // So as CHAVES alteradas, nao os valores: o logo pode ser uma URL longa e
      // o endereco e dado da empresa. Quem precisa do valor consulta o estado
      // atual; a trilha responde "quem mexeu em que, e quando".
      await this.audit.record({
        action: AUDIT_ACTIONS.PARAMETERS_UPDATED,
        entityType: 'parameters',
        metadata: { keys: Array.from(updates.keys()).join(', ') },
      });
    }

    return this.findAll();
  }

  /**
   * Resolve o valor do parâmetro `company_logo` em um arquivo local dentro da
   * pasta de logos. Nunca aponta para fora dela, o que impede que um valor
   * gravado (legacy/URL ou caminho) vire leitura de arquivo arbitrário.
   */
  resolveLogoPath(value?: string | null): string | null {
    const dir = this.logoDir;
    const raw = (value ?? '').trim();
    if (!raw || /^https?:\/\//i.test(raw)) {
      return null; // vazio ou URL remota (legado) => sem logo local
    }
    const candidate = path.isAbsolute(raw) ? raw : path.resolve(dir, raw);
    const prefix = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
    if (candidate !== dir && !candidate.startsWith(prefix)) {
      return null; // escapou da pasta de logos
    }
    return fs.existsSync(candidate) ? candidate : null;
  }

  /**
   * Envia a logo (base64), grava na pasta de logos e registra o nome do
   * arquivo no parâmetro `company_logo`.
   */
  async uploadLogo(
    dto: UploadLogoDto,
    variant: LogoVariant = 'light',
  ): Promise<UploadLogoResponse> {
    const extension = LOGO_EXTENSIONS[dto.contentType];
    if (!extension) {
      throw new BadRequestException(
        'Tipo de imagem não suportado para a logo (use PNG, JPEG, WebP, GIF ou SVG).',
      );
    }
    const base64 = (dto.dataBase64 ?? '').replace(/^data:[^,]*,/, '');
    if (!base64) {
      throw new BadRequestException('Envie a imagem da logo (campo dataBase64).');
    }
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException('A imagem da logo é inválida ou vazia.');
    }
    if (buffer.length > LOGO_MAX_BYTES) {
      throw new BadRequestException('A logo não pode exceder 1MB.');
    }

    const dir = this.logoDir;
    await fs.promises.mkdir(dir, { recursive: true });
    const config = LOGO_VARIANTS[variant];
    await this.clearLogoFiles(variant);
    const fileName = `${config.stem}.${extension}`;
    await fs.promises.writeFile(path.join(dir, fileName), buffer);

    await this.upsertLogo(variant, fileName);
    this.audit.record({
      action: AUDIT_ACTIONS.PARAMETERS_UPDATED,
      entityType: 'parameters',
      metadata: { keys: config.key, fileName, size: buffer.length },
    });

    return {
      [this.logoResponseKey(variant)]: fileName,
      size: buffer.length,
      contentType: dto.contentType,
    } as UploadLogoResponse;
  }

  /** Remove a logo gravada e limpa o parâmetro correspondente. */
  async deleteLogo(variant: LogoVariant = 'light'): Promise<RemoveLogoResponse> {
    const config = LOGO_VARIANTS[variant];
    await this.clearLogoFiles(variant);
    await this.upsertLogo(variant, '');
    this.audit.record({
      action: AUDIT_ACTIONS.PARAMETERS_UPDATED,
      entityType: 'parameters',
      metadata: { keys: config.key, removed: true },
    });
    return { [this.logoResponseKey(variant)]: '' } as RemoveLogoResponse;
  }

  /** Lê a logo gravada para streaming (ou `null` quando não há). */
  async getLogoFile(variant: LogoVariant = 'light'): Promise<LogoFile | null> {
    const config = LOGO_VARIANTS[variant];
    const record = await this.prisma.systemParameter.findUnique({
      where: { key: config.key },
    });
    const filePath = record ? this.resolveLogoPath(record.value) : null;
    if (!filePath) {
      return null;
    }
    const buffer = await fs.promises.readFile(filePath);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    return {
      buffer,
      contentType: LOGO_CONTENT_TYPES[ext] ?? 'application/octet-stream',
      size: buffer.length,
    };
  }

  private async upsertLogo(variant: LogoVariant, value: string): Promise<void> {
    const key = LOGO_VARIANTS[variant].key;
    await this.prisma.systemParameter.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  private logoResponseKey(variant: LogoVariant): LogoResponseKey {
    if (variant === 'dark') return 'companyLogoDark';
    if (variant === 'report') return 'reportLogo';
    return 'companyLogo';
  }

  private async clearLogoFiles(variant: LogoVariant): Promise<void> {
    const dir = this.logoDir;
    const stem = LOGO_VARIANTS[variant].stem.replace('-', '\\-');
    let entries: string[];
    try {
      entries = await fs.promises.readdir(dir);
    } catch {
      return; // pasta inexistente
    }
    for (const entry of entries) {
      if (new RegExp(`^${stem}\\.`).test(entry)) {
        await rmIfExists(path.join(dir, entry));
      }
    }
  }
}

/**
 * `monthly_hours_allowance`: aceita vírgula decimal, exige >= 0 e grava sempre
 * com 2 casas — `f"{monthly_hours_allowance:.2f}"` do legado.
 */
export function normalizeHoursAllowance(raw: string): string {
  return normalizeNonNegativeDecimal(
    raw,
    'Informe a quantidade de horas de franquia mensal.',
    'A franquia mensal deve ser um número válido maior ou igual a zero.',
  );
}

/** Valor/hora usado para calcular o total devido no relatório de atividades. */
export function normalizeHourlyRate(raw: string): string {
  return normalizeNonNegativeDecimal(
    raw,
    'Informe o valor da hora.',
    'O valor da hora deve ser um número válido maior ou igual a zero.',
  );
}

function normalizeNonNegativeDecimal(
  raw: string,
  requiredMessage: string,
  invalidMessage: string,
): string {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) {
    throw new BadRequestException(requiredMessage);
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new BadRequestException(invalidMessage);
  }

  let value: Prisma.Decimal;
  try {
    value = new Prisma.Decimal(normalized);
  } catch {
    throw new BadRequestException(invalidMessage);
  }

  if (value.isNegative()) {
    throw new BadRequestException(invalidMessage);
  }

  return value.toFixed(2);
}

/** `hours_bank_closing_date`: valida a data e grava em ISO, como o legado. */
export function normalizeClosingDate(raw: string): string {
  const text = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) {
    throw new BadRequestException(
      'Informe uma data de fechamento do banco de horas válida.',
    );
  }

  const [year, month, day] = match.slice(1).map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));

  // Rejeita 2026-02-30, que o Date normalizaria em silêncio.
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() + 1 !== month ||
    candidate.getUTCDate() !== day
  ) {
    throw new BadRequestException(
      'Informe uma data de fechamento do banco de horas válida.',
    );
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
