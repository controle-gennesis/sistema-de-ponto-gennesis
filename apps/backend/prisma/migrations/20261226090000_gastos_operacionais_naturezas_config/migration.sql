-- Catálogo de naturezas de Gastos Operacionais (inclusões, desvínculos, vistas). Antes ficava num arquivo
-- JSON no servidor, que voltava ao original a cada deploy; agora fica no banco.
CREATE TABLE IF NOT EXISTS "gastos_operacionais_naturezas_config" (
  "id" TEXT NOT NULL,
  "data" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gastos_operacionais_naturezas_config_pkey" PRIMARY KEY ("id")
);
