-- ID fixo das listas (continuação): Responsáveis Técnicos.

ALTER TABLE "responsaveis_tecnicos" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "responsaveis_tecnicos_displayNumber_seq";
UPDATE "responsaveis_tecnicos" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "responsaveis_tecnicos") AS base FROM "responsaveis_tecnicos" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"responsaveis_tecnicos_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "responsaveis_tecnicos"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "responsaveis_tecnicos_displayNumber_seq")), false);
ALTER TABLE "responsaveis_tecnicos" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"responsaveis_tecnicos_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "responsaveis_tecnicos_displayNumber_key" ON "responsaveis_tecnicos"("displayNumber");
