-- ID fixo das listas (continuação): Caixinha (compras).

ALTER TABLE "caixinha_purchases" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
CREATE SEQUENCE IF NOT EXISTS "caixinha_purchases_displayNumber_seq";
UPDATE "caixinha_purchases" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "caixinha_purchases") AS base FROM "caixinha_purchases" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id";
SELECT setval('"caixinha_purchases_displayNumber_seq"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "caixinha_purchases"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "caixinha_purchases_displayNumber_seq")), false);
ALTER TABLE "caixinha_purchases" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"caixinha_purchases_displayNumber_seq"');
CREATE UNIQUE INDEX IF NOT EXISTS "caixinha_purchases_displayNumber_key" ON "caixinha_purchases"("displayNumber");
