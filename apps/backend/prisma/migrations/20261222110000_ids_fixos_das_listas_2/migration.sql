-- ID fixo das listas (continuação): Empreiteiros e grupos/subgrupos de equipamentos.

ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "empreiteiros_displayNumber_seq";
UPDATE "empreiteiros" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "empreiteiros") AS base FROM "empreiteiros" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"empreiteiros_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "empreiteiros"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "empreiteiros_displayNumber_seq")), false);
ALTER TABLE "empreiteiros" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"empreiteiros_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiros_displayNumber_key" ON "empreiteiros"("displayNumber");

ALTER TABLE "gestao_os_equipment_groups" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_equipment_groups_displayNumber_seq";
UPDATE "gestao_os_equipment_groups" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_equipment_groups") AS base FROM "gestao_os_equipment_groups" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_equipment_groups_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_equipment_groups"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_equipment_groups_displayNumber_seq")), false);
ALTER TABLE "gestao_os_equipment_groups" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_equipment_groups_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_equipment_groups_displayNumber_key" ON "gestao_os_equipment_groups"("displayNumber");

ALTER TABLE "gestao_os_equipment_subgroups" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "gestao_os_equipment_subgroups_displayNumber_seq";
UPDATE "gestao_os_equipment_subgroups" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "gestao_os_equipment_subgroups") AS base FROM "gestao_os_equipment_subgroups" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"gestao_os_equipment_subgroups_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "gestao_os_equipment_subgroups"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "gestao_os_equipment_subgroups_displayNumber_seq")), false);
ALTER TABLE "gestao_os_equipment_subgroups" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"gestao_os_equipment_subgroups_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_equipment_subgroups_displayNumber_key" ON "gestao_os_equipment_subgroups"("displayNumber");
