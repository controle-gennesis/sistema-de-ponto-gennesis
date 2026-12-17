-- Revisões do orçamento além da R04 (R05, R06, ...), sem limite.

ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetRevisionsExtra" JSONB;
