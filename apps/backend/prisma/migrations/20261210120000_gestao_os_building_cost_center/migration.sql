-- Centro de custo do prédio (Gestão de OS), usado no filtro da Central de Chamados.
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "costCenterId" TEXT;
