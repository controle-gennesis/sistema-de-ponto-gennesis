-- Número sequencial da OS (coluna ID da lista), numerando as existentes pela data de criação.
ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;

UPDATE "pleitos" p
SET "displayNumber" = n.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn
  FROM "pleitos"
) n
WHERE p."id" = n."id" AND p."displayNumber" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "pleitos" x WHERE x."displayNumber" IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "pleitos_displayNumber_key" ON "pleitos"("displayNumber");
