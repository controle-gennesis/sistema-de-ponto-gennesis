-- Número sequencial (ID) dos espelhos de NF; os existentes são numerados pela ordem de criação.
ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;

UPDATE "espelho_nf_mirrors" AS m SET "displayNumber" = n.numero
FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS numero FROM "espelho_nf_mirrors") AS n
WHERE m."id" = n."id" AND m."displayNumber" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "espelho_nf_mirrors_displayNumber_key" ON "espelho_nf_mirrors"("displayNumber");
