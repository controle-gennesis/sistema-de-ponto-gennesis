-- ID fixo das listas (continuação): Contratos.

ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "contracts_displayNumber_seq";
UPDATE "contracts" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "contracts") AS base FROM "contracts" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"contracts_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "contracts"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "contracts_displayNumber_seq")), false);
ALTER TABLE "contracts" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"contracts_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "contracts_displayNumber_key" ON "contracts"("displayNumber");
