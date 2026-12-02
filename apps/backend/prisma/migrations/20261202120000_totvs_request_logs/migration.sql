-- CreateTable
CREATE TABLE IF NOT EXISTS "totvs_request_logs" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origem" TEXT NOT NULL,
    "detalhe" TEXT,
    "userId" TEXT,
    "metodo" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "status" INTEGER,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "linhas" INTEGER,
    "erro" TEXT,

    CONSTRAINT "totvs_request_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "totvs_request_logs_createdAt_idx" ON "totvs_request_logs"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "totvs_request_logs_origem_createdAt_idx" ON "totvs_request_logs"("origem", "createdAt");
