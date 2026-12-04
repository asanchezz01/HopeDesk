import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { PasswordService } from '../../src/auth/password/password.service';
import { parseWallClockInput } from '../../src/common/time/legacy-clock';
import { API, createTestHarness } from '../app-harness';
import { TEST_COMPANY_ID, truncateAll } from '../test-database';

/**
 * Multi-empresa: os mesmos técnicos atendem duas empresas sem que chamados,
 * banco de horas, pagamentos, módulos ou clientes de uma apareçam na outra.
 */
describe('Isolamento entre empresas', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let close: () => Promise<void>;

  const PASSWORD = 'Senha@123';
  const A = TEST_COMPANY_ID;
  let B: number;
  let technicianToken: string;
  let superuserToken: string;
  let clientBToken: string;
  let clientBId: number;
  let moduleAId: number;
  let ticketBId: number;

  beforeAll(async () => {
    ({ app, prisma, close } = await createTestHarness());
  });

  afterAll(async () => {
    await close();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    B = (
      await prisma.company.create({
        data: { name: 'Empresa B', monthlyHoursAllowance: '4' },
      })
    ).id;
    await prisma.company.update({
      where: { id: A },
      data: {
        monthlyHoursAllowance: '16',
        hoursBankClosingDate: new Date('2026-01-01'),
      },
    });

    const passwordHash = await new PasswordService().hash(PASSWORD);
    const user = (
      email: string,
      role: string,
      companyId: number | null,
      isSuperuser = false,
    ) =>
      prisma.user.create({
        data: { name: email, email, passwordHash, role, companyId, isSuperuser },
      });
    const clientA = await user('ca@example.com', 'client', A);
    const clientB = await user('cb@example.com', 'client', B);
    const technician = await user('tec@example.com', 'technician', null);
    await user('super@example.com', 'technician', null, true);
    clientBId = clientB.id;

    const moduleA = await prisma.systemModule.create({
      data: { name: 'ERP', companyId: A },
    });
    // Mesmo nome em outra empresa: o nome é único por empresa.
    const moduleB = await prisma.systemModule.create({
      data: { name: 'ERP', companyId: B },
    });
    moduleAId = moduleA.id;

    // Um chamado com uma atividade de 2h (08:00–10:00) no dia informado.
    const ticket = async (
      companyId: number,
      clientId: number,
      moduleId: number,
      day: string,
    ) => {
      const created = await prisma.ticket.create({
        data: {
          title: `Chamado ${companyId}`,
          description: 'x',
          companyId,
          clientId,
          systemModuleId: moduleId,
          createdAt: new Date('2026-03-05T12:00:00Z'),
        },
      });
      await prisma.activity.create({
        data: {
          ticketId: created.id,
          notes: 'x',
          startedAt: parseWallClockInput(`2026-03-${day}T08:00`),
          endedAt: parseWallClockInput(`2026-03-${day}T10:00`),
          createdById: technician.id,
        },
      });
      return created;
    };
    await ticket(A, clientA.id, moduleA.id, '10');
    ticketBId = (await ticket(B, clientB.id, moduleB.id, '11')).id;

    await prisma.paymentRecord.createMany({
      data: [
        { paidAt: new Date('2026-03-01'), amount: 100, paidHours: 1, companyId: A },
        { paidAt: new Date('2026-03-01'), amount: 999, paidHours: 9, companyId: B },
      ],
    });

    const login = async (email: string) =>
      (
        await request(app.getHttpServer())
          .post(`${API}/auth/login`)
          .send({ email, password: PASSWORD })
          .expect(200)
      ).body.accessToken as string;
    [technicianToken, superuserToken, clientBToken] = await Promise.all([
      login('tec@example.com'),
      login('super@example.com'),
      login('cb@example.com'),
    ]);
  });

  const get = (path: string, token: string, companyId?: number) => {
    const req = request(app.getHttpServer())
      .get(`${API}${path}`)
      .set('Authorization', `Bearer ${token}`);
    return companyId ? req.set('X-Company-Id', String(companyId)) : req;
  };

  it('técnico vê só os chamados da empresa ativa', async () => {
    const a = await get(
      '/tickets?status=all&year=2026&month=3',
      technicianToken,
      A,
    ).expect(200);
    const b = await get(
      '/tickets?status=all&year=2026&month=3',
      technicianToken,
      B,
    ).expect(200);

    expect(a.body.items.map((t: { companyId: number }) => t.companyId)).toEqual([A]);
    expect(b.body.items.map((t: { companyId: number }) => t.companyId)).toEqual([B]);
    expect(b.body.summary.periodTotalHours).toBe(2);
  });

  it('cliente não troca de empresa forjando o cabeçalho', async () => {
    const response = await get(
      '/tickets?status=all&year=2026&month=3',
      clientBToken,
      A,
    ).expect(200);
    expect(response.body.items.map((t: { companyId: number }) => t.companyId)).toEqual([
      B,
    ]);
  });

  it('banco de horas usa a franquia, as atividades e os pagamentos da empresa', async () => {
    const a = await get(
      '/hours-bank?reference=2026-03-20T12:00:00',
      technicianToken,
      A,
    ).expect(200);
    const b = await get(
      '/hours-bank?reference=2026-03-20T12:00:00',
      technicianToken,
      B,
    ).expect(200);

    expect(a.body).toMatchObject({ franchiseHours: 16, totalConsumedHours: 2 });
    expect(b.body).toMatchObject({ franchiseHours: 4, totalConsumedHours: 2 });
  });

  it('pagamentos, módulos e clientes ficam na empresa ativa', async () => {
    const payments = await get('/payments', superuserToken, B).expect(200);
    expect(payments.body.totals.paidHours.value).toBe('9.00');

    const modules = await get('/system-modules/active', technicianToken, A).expect(200);
    expect(modules.body.map((m: { id: number }) => m.id)).toEqual([moduleAId]);

    const clients = await get('/users/clients', technicianToken, B).expect(200);
    expect(clients.body.map((c: { id: number }) => c.id)).toEqual([clientBId]);
  });

  it('recusa abrir chamado com módulo de outra empresa', async () => {
    await request(app.getHttpServer())
      .post(`${API}/tickets`)
      .set('Authorization', `Bearer ${technicianToken}`)
      .set('X-Company-Id', String(B))
      .send({
        title: 'x',
        description: 'x',
        clientId: clientBId,
        systemModuleId: moduleAId,
      })
      .expect(400);
  });

  it('relatórios sem empresa ativa respondem 400 e não derrubam a API', async () => {
    // Cabeçalho vazio = técnico sem empresa escolhida (o harness só preenche
    // quando o cabeçalho falta).
    for (const path of ['/reports/activities', '/reports/services']) {
      await request(app.getHttpServer())
        .get(`${API}${path}`)
        .set('Authorization', `Bearer ${technicianToken}`)
        .set('X-Company-Id', '')
        .expect(400);
    }
    await new Promise((resolve) => setImmediate(resolve));
    await get('/tickets?status=all', technicianToken, A).expect(200);
  });

  it('conflito de horário do técnico vale entre empresas', async () => {
    // Na empresa A ele já trabalhou 10/03 08:00–10:00.
    const response = await request(app.getHttpServer())
      .post(`${API}/tickets/${ticketBId}/activities`)
      .set('Authorization', `Bearer ${technicianToken}`)
      .send({ notes: 'x', startedAt: '2026-03-10T09:00', endedAt: '2026-03-10T11:00' });
    expect(response.status).toBe(409);
  });
});
