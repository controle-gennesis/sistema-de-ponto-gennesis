-- ID fixo das listas: gravado na criação e nunca reaproveitado. As linhas que já existem são numeradas pela data de criação.

ALTER TABLE "controle_anuidades" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "controle_anuidades_displayNumber_seq";
UPDATE "controle_anuidades" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "controle_anuidades") AS base FROM "controle_anuidades" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"controle_anuidades_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "controle_anuidades"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "controle_anuidades_displayNumber_seq")), false);
ALTER TABLE "controle_anuidades" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"controle_anuidades_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "controle_anuidades_displayNumber_key" ON "controle_anuidades"("displayNumber");

ALTER TABLE "controle_pagamentos_art" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "controle_pagamentos_art_displayNumber_seq";
UPDATE "controle_pagamentos_art" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "controle_pagamentos_art") AS base FROM "controle_pagamentos_art" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"controle_pagamentos_art_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "controle_pagamentos_art"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "controle_pagamentos_art_displayNumber_seq")), false);
ALTER TABLE "controle_pagamentos_art" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"controle_pagamentos_art_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "controle_pagamentos_art_displayNumber_key" ON "controle_pagamentos_art"("displayNumber");

ALTER TABLE "espelho_nf_tax_codes" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "espelho_nf_tax_codes_displayNumber_seq";
UPDATE "espelho_nf_tax_codes" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "espelho_nf_tax_codes") AS base FROM "espelho_nf_tax_codes" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"espelho_nf_tax_codes_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "espelho_nf_tax_codes"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "espelho_nf_tax_codes_displayNumber_seq")), false);
ALTER TABLE "espelho_nf_tax_codes" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"espelho_nf_tax_codes_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "espelho_nf_tax_codes_displayNumber_key" ON "espelho_nf_tax_codes"("displayNumber");

ALTER TABLE "espelho_nf_bank_accounts" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "espelho_nf_bank_accounts_displayNumber_seq";
UPDATE "espelho_nf_bank_accounts" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "espelho_nf_bank_accounts") AS base FROM "espelho_nf_bank_accounts" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"espelho_nf_bank_accounts_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "espelho_nf_bank_accounts"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "espelho_nf_bank_accounts_displayNumber_seq")), false);
ALTER TABLE "espelho_nf_bank_accounts" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"espelho_nf_bank_accounts_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "espelho_nf_bank_accounts_displayNumber_key" ON "espelho_nf_bank_accounts"("displayNumber");

ALTER TABLE "espelho_nf_service_providers" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "espelho_nf_service_providers_displayNumber_seq";
UPDATE "espelho_nf_service_providers" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "espelho_nf_service_providers") AS base FROM "espelho_nf_service_providers" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"espelho_nf_service_providers_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "espelho_nf_service_providers"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "espelho_nf_service_providers_displayNumber_seq")), false);
ALTER TABLE "espelho_nf_service_providers" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"espelho_nf_service_providers_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "espelho_nf_service_providers_displayNumber_key" ON "espelho_nf_service_providers"("displayNumber");

ALTER TABLE "espelho_nf_service_takers" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "espelho_nf_service_takers_displayNumber_seq";
UPDATE "espelho_nf_service_takers" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "espelho_nf_service_takers") AS base FROM "espelho_nf_service_takers" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"espelho_nf_service_takers_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "espelho_nf_service_takers"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "espelho_nf_service_takers_displayNumber_seq")), false);
ALTER TABLE "espelho_nf_service_takers" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"espelho_nf_service_takers_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "espelho_nf_service_takers_displayNumber_key" ON "espelho_nf_service_takers"("displayNumber");

ALTER TABLE "obras" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "obras_displayNumber_seq";
UPDATE "obras" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "obras") AS base FROM "obras" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"obras_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "obras"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "obras_displayNumber_seq")), false);
ALTER TABLE "obras" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"obras_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "obras_displayNumber_key" ON "obras"("displayNumber");

ALTER TABLE "budget_natures" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "budget_natures_displayNumber_seq";
UPDATE "budget_natures" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "budget_natures") AS base FROM "budget_natures" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"budget_natures_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "budget_natures"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "budget_natures_displayNumber_seq")), false);
ALTER TABLE "budget_natures" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"budget_natures_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "budget_natures_displayNumber_key" ON "budget_natures"("displayNumber");

ALTER TABLE "payment_conditions" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "payment_conditions_displayNumber_seq";
UPDATE "payment_conditions" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "payment_conditions") AS base FROM "payment_conditions" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"payment_conditions_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "payment_conditions"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "payment_conditions_displayNumber_seq")), false);
ALTER TABLE "payment_conditions" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"payment_conditions_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "payment_conditions_displayNumber_key" ON "payment_conditions"("displayNumber");

ALTER TABLE "gestao_os_teams" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_teams_displayNumber_seq";
UPDATE "gestao_os_teams" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_teams") AS base FROM "gestao_os_teams" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_teams_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_teams"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_teams_displayNumber_seq")), false);
ALTER TABLE "gestao_os_teams" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_teams_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_teams_displayNumber_key" ON "gestao_os_teams"("displayNumber");

ALTER TABLE "gestao_os_service_categories" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_service_categories_displayNumber_seq";
UPDATE "gestao_os_service_categories" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_service_categories") AS base FROM "gestao_os_service_categories" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_service_categories_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_service_categories"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_service_categories_displayNumber_seq")), false);
ALTER TABLE "gestao_os_service_categories" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_service_categories_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_service_categories_displayNumber_key" ON "gestao_os_service_categories"("displayNumber");

ALTER TABLE "gestao_os_maintenance_plans" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_maintenance_plans_displayNumber_seq";
UPDATE "gestao_os_maintenance_plans" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_maintenance_plans") AS base FROM "gestao_os_maintenance_plans" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_maintenance_plans_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_maintenance_plans"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_maintenance_plans_displayNumber_seq")), false);
ALTER TABLE "gestao_os_maintenance_plans" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_maintenance_plans_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_maintenance_plans_displayNumber_key" ON "gestao_os_maintenance_plans"("displayNumber");

ALTER TABLE "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_buildings_displayNumber_seq";
UPDATE "gestao_os_buildings" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_buildings") AS base FROM "gestao_os_buildings" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_buildings_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_buildings"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_buildings_displayNumber_seq")), false);
ALTER TABLE "gestao_os_buildings" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_buildings_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_buildings_displayNumber_key" ON "gestao_os_buildings"("displayNumber");

ALTER TABLE "gestao_os_sectors" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_sectors_displayNumber_seq";
UPDATE "gestao_os_sectors" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_sectors") AS base FROM "gestao_os_sectors" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_sectors_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_sectors"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_sectors_displayNumber_seq")), false);
ALTER TABLE "gestao_os_sectors" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_sectors_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_sectors_displayNumber_key" ON "gestao_os_sectors"("displayNumber");

ALTER TABLE "gestao_os_places" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_places_displayNumber_seq";
UPDATE "gestao_os_places" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_places") AS base FROM "gestao_os_places" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_places_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_places"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_places_displayNumber_seq")), false);
ALTER TABLE "gestao_os_places" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_places_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_places_displayNumber_key" ON "gestao_os_places"("displayNumber");

ALTER TABLE "gestao_os_assets" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_assets_displayNumber_seq";
UPDATE "gestao_os_assets" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_assets") AS base FROM "gestao_os_assets" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_assets_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_assets"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_assets_displayNumber_seq")), false);
ALTER TABLE "gestao_os_assets" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_assets_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_assets_displayNumber_key" ON "gestao_os_assets"("displayNumber");

ALTER TABLE "gestao_os_equipments" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_equipments_displayNumber_seq";
UPDATE "gestao_os_equipments" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_equipments") AS base FROM "gestao_os_equipments" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_equipments_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_equipments"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_equipments_displayNumber_seq")), false);
ALTER TABLE "gestao_os_equipments" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_equipments_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_equipments_displayNumber_key" ON "gestao_os_equipments"("displayNumber");

ALTER TABLE "training_courses" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "training_courses_displayNumber_seq";
UPDATE "training_courses" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "training_courses") AS base FROM "training_courses" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"training_courses_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "training_courses"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "training_courses_displayNumber_seq")), false);
ALTER TABLE "training_courses" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"training_courses_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "training_courses_displayNumber_key" ON "training_courses"("displayNumber");
