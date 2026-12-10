-- Fichas de demanda lançadas pelo orçamento não ficam na Fila: as que já estão lá vão para Em Cotação.
-- Só mexe nas aprovadas e sem status de compras (Fila); roda uma vez e pode rodar de novo sem efeito.
UPDATE "demand_sheet_approvals"
SET "purchaseStatus" = 'QUOTATION',
    "purchaseStatusUpdatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'APPROVED'
  AND "purchaseStatus" IS NULL
  AND ("anexos"::text LIKE '%"orcamento-ref"%' OR "anexos"::text LIKE '%__orcamento_ref__%');
