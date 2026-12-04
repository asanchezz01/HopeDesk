-- Multi-empresa, etapa 1: tabela `company` e vínculo opcional de usuários,
-- chamados e pagamentos. Nada muda para quem usa o sistema hoje: todo o dado
-- existente passa a pertencer à GPC, a única empresa atendida até aqui.
--
-- `company_id` fica NULL por enquanto; vira NOT NULL quando a aplicação
-- passar a gravá-lo em todas as escritas (etapa 2).

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "company_id" INTEGER;

-- AlterTable
ALTER TABLE "ticket" ADD COLUMN     "company_id" INTEGER;

-- AlterTable
ALTER TABLE "payment_record" ADD COLUMN     "company_id" INTEGER;

-- CreateTable
CREATE TABLE "company" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_name_key" ON "company"("name");

-- CreateIndex
CREATE INDEX "user_company_id_idx" ON "user"("company_id");

-- CreateIndex
CREATE INDEX "ticket_company_id_idx" ON "ticket"("company_id");

-- CreateIndex
CREATE INDEX "payment_record_company_id_idx" ON "payment_record"("company_id");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_record" ADD CONSTRAINT "payment_record_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill ---------------------------------------------------------------
-- Só cria a GPC numa base que já tem dados: instalação nova (e banco de
-- teste) começa sem empresa nenhuma.
INSERT INTO "company" ("name")
SELECT 'GPC'
WHERE EXISTS (SELECT 1 FROM "user" WHERE "role" = 'client')
   OR EXISTS (SELECT 1 FROM "ticket")
   OR EXISTS (SELECT 1 FROM "payment_record");

UPDATE "user"
SET "company_id" = (SELECT "id" FROM "company" WHERE "name" = 'GPC')
WHERE "role" = 'client';

-- A empresa do chamado é a do cliente dele.
UPDATE "ticket" t
SET "company_id" = u."company_id"
FROM "user" u
WHERE u."id" = t."client_id";

UPDATE "payment_record"
SET "company_id" = (SELECT "id" FROM "company" WHERE "name" = 'GPC');
