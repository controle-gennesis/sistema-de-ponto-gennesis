-- Códigos, renovações e links de envio do conector MCP: cada um só pode ser usado uma vez.
CREATE TABLE IF NOT EXISTS "mcp_oauth_uso" (
  "hash" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "dados" TEXT NOT NULL,
  "expiraEm" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mcp_oauth_uso_pkey" PRIMARY KEY ("hash")
);
CREATE INDEX IF NOT EXISTS "mcp_oauth_uso_expiraEm_idx" ON "mcp_oauth_uso"("expiraEm");
