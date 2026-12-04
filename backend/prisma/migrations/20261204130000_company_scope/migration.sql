-- Multi-empresa, etapa 2: parâmetros de contrato e módulos passam a ser da
-- empresa, e `company_id` vira obrigatório onde a aplicação já o grava.

-- Parâmetros de contrato ----------------------------------------------------
ALTER TABLE "company"
  ADD COLUMN "monthly_hours_allowance" DECIMAL(10,2) NOT NULL DEFAULT 16,
  ADD COLUMN "activity_hourly_rate" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "hours_bank_closing_date" DATE NOT NULL DEFAULT '2000-01-01'::date;

ALTER TABLE "company"
  ADD CONSTRAINT "company_monthly_hours_allowance_check" CHECK ("monthly_hours_allowance" >= 0),
  ADD CONSTRAINT "company_activity_hourly_rate_check" CHECK ("activity_hourly_rate" >= 0);

-- A etapa 1 só criou a GPC se havia cliente, chamado ou pagamento. Uma base
-- com apenas módulos também precisa dela, para que eles tenham dono.
INSERT INTO "company" ("name")
SELECT 'GPC'
WHERE NOT EXISTS (SELECT 1 FROM "company")
  AND EXISTS (SELECT 1 FROM "system_module");

-- Os valores atuais de system_parameter são os do contrato da GPC. Valor fora
-- do formato (o legado só normalizava na tela) fica com o default da coluna.
UPDATE "company" c SET
  "monthly_hours_allowance" = COALESCE((
    SELECT replace(trim(p."value"), ',', '.')::numeric(10,2)
    FROM "system_parameter" p
    WHERE p."key" = 'monthly_hours_allowance'
      AND replace(trim(p."value"), ',', '.') ~ '^\d+(\.\d+)?$'
  ), c."monthly_hours_allowance"),
  "activity_hourly_rate" = COALESCE((
    SELECT replace(trim(p."value"), ',', '.')::numeric(12,2)
    FROM "system_parameter" p
    WHERE p."key" = 'activity_hourly_rate'
      AND replace(trim(p."value"), ',', '.') ~ '^\d+(\.\d+)?$'
  ), c."activity_hourly_rate"),
  "hours_bank_closing_date" = COALESCE((
    SELECT trim(p."value")::date
    FROM "system_parameter" p
    WHERE p."key" = 'hours_bank_closing_date'
      AND trim(p."value") ~ '^\d{4}-\d{2}-\d{2}$'
  ), c."hours_bank_closing_date")
WHERE c."name" = 'GPC';

DELETE FROM "system_parameter"
WHERE "key" IN ('monthly_hours_allowance', 'activity_hourly_rate', 'hours_bank_closing_date');

-- Módulos por empresa -------------------------------------------------------
ALTER TABLE "system_module" ADD COLUMN "company_id" INTEGER;

UPDATE "system_module"
SET "company_id" = (SELECT "id" FROM "company" WHERE "name" = 'GPC');

ALTER TABLE "system_module" ALTER COLUMN "company_id" SET NOT NULL;

CREATE INDEX "system_module_company_id_idx" ON "system_module"("company_id");

ALTER TABLE "system_module" ADD CONSTRAINT "system_module_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- O nome deixa de ser único no sistema e passa a ser único por empresa,
-- ainda sem diferenciar maiúsculas (ver 20260729230000_module_name_ci_unique).
DROP INDEX "system_module_name_key";
DROP INDEX "system_module_name_lower_key";
CREATE UNIQUE INDEX "system_module_company_id_name_lower_key"
  ON "system_module" ("company_id", lower("name"));

-- company_id obrigatório ------------------------------------------------------
-- Linhas gravadas sem empresa entre as etapas pertencem à GPC.
UPDATE "user"
SET "company_id" = (SELECT "id" FROM "company" WHERE "name" = 'GPC')
WHERE "role" = 'client' AND "company_id" IS NULL;

UPDATE "user" SET "company_id" = NULL WHERE "role" <> 'client';

UPDATE "ticket" t
SET "company_id" = u."company_id"
FROM "user" u
WHERE u."id" = t."client_id" AND t."company_id" IS NULL;

UPDATE "payment_record"
SET "company_id" = (SELECT "id" FROM "company" WHERE "name" = 'GPC')
WHERE "company_id" IS NULL;

ALTER TABLE "ticket" ALTER COLUMN "company_id" SET NOT NULL;
ALTER TABLE "payment_record" ALTER COLUMN "company_id" SET NOT NULL;

-- Cliente pertence a uma empresa; técnico atende todas e não pertence a nenhuma.
ALTER TABLE "user" ADD CONSTRAINT "user_company_role_check"
  CHECK (("role" = 'client') = ("company_id" IS NOT NULL));
