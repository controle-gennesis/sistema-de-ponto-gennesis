-- Quem criou cada espelho de NF
ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "createdById" TEXT;
ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "createdByName" TEXT;
