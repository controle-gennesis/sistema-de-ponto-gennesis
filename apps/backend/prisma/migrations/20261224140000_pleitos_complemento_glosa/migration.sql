-- Complemento (positivo) ou glosa (negativo) sobre o orçamento da OS.

ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetComplement" DECIMAL(15,2);
