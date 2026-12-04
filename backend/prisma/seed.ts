/**
 * Seed de DESENVOLVIMENTO.
 *
 * Reproduz `ensure_system_parameters()` e `ensure_superuser()` do legado.
 * Nunca deve ser executado contra a base de produção — o script recusa hosts
 * de produção conhecidos e exige SEED_PASSWORD fora de NODE_ENV=development.
 */
import { PrismaClient } from '@prisma/client';
import { SYSTEM_PARAMETER_DEFAULTS } from '../src/common/domain/legacy-enums';
import { PasswordService } from '../src/auth/password/password.service';
import { assertDisposableDatabase } from '../src/common/safety/disposable-database';

/** Senha padrão apenas para desenvolvimento local. */
const DEV_DEFAULT_PASSWORD = 'Hope@2026';

// A trava mora em `src/common/safety` e é lista de PERMISSÃO. A versão
// anterior, local e por bloqueio, tinha um marcador que não correspondia ao
// host real de produção — ou seja, nunca bloqueou nada.
function assertSeedTarget(): void {
  assertDisposableDatabase(process.env.DATABASE_URL, 'semear');
}

function resolveSeedPassword(): string {
  const provided = (process.env.SEED_PASSWORD ?? '').trim();
  if (provided) return provided;

  // Fora de desenvolvimento, exige senha explícita — nada de default previsível.
  if ((process.env.NODE_ENV ?? 'development') !== 'development') {
    throw new Error('SEED_PASSWORD é obrigatória quando NODE_ENV não é development.');
  }
  return DEV_DEFAULT_PASSWORD;
}

async function main(): Promise<void> {
  assertSeedTarget();

  const password = resolveSeedPassword();
  const prisma = new PrismaClient();
  const passwords = new PasswordService();

  try {
    // Idempotente, como o legado: só cria o que falta.
    for (const [key, value] of Object.entries(SYSTEM_PARAMETER_DEFAULTS)) {
      await prisma.systemParameter.upsert({
        where: { key },
        update: {},
        create: { key, value },
      });
    }

    const company = await prisma.company.upsert({
      where: { name: 'Empresa Demo' },
      update: {},
      create: { name: 'Empresa Demo' },
    });

    const existingModules = await prisma.systemModule.findMany({
      where: { companyId: company.id },
      select: { name: true },
    });
    const existingNames = new Set(existingModules.map((module) => module.name));
    for (const name of ['Financeiro', 'Estoque', 'Fiscal']) {
      if (!existingNames.has(name)) {
        await prisma.systemModule.create({ data: { name, companyId: company.id } });
      }
    }

    const passwordHash = await passwords.hash(password);

    // `ensure_superuser()` do legado usa este e-mail e força role=technician.
    const devUsers = [
      {
        email: 'superuser@hope.com',
        name: 'Super User',
        role: 'technician',
        isSuperuser: true,
      },
      {
        email: 'tecnico@hope.com',
        name: 'Técnico Demo',
        role: 'technician',
        isSuperuser: false,
      },
      {
        email: 'cliente@hope.com',
        name: 'Cliente Demo',
        role: 'client',
        isSuperuser: false,
        companyId: company.id,
      },
    ];

    for (const user of devUsers) {
      await prisma.user.upsert({
        where: { email: user.email },
        // Não sobrescreve a senha de um usuário já existente.
        update: {
          name: user.name,
          role: user.role,
          isSuperuser: user.isSuperuser,
          companyId: 'companyId' in user ? user.companyId : null,
        },
        create: { ...user, passwordHash, mustChangePassword: false },
      });
    }

    const [parameters, modules, users] = await Promise.all([
      prisma.systemParameter.count(),
      prisma.systemModule.count(),
      prisma.user.count(),
    ]);

    console.log(
      `Seed concluído: ${parameters} parâmetros, ${modules} módulos, ${users} usuários.`,
    );
    if (!process.env.SEED_PASSWORD) {
      console.log(
        `Senha de desenvolvimento dos usuários criados: ${DEV_DEFAULT_PASSWORD}`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
