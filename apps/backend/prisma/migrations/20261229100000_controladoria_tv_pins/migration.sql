-- PIN da Controladoria Gennesis (tela de proteção da TV): por usuário, com hash e trava após erros.
CREATE TABLE IF NOT EXISTS "controladoria_tv_pins" (
    "userId" TEXT NOT NULL,
    "exigePin" BOOLEAN NOT NULL DEFAULT false,
    "pinHash" TEXT,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "travadoAte" TIMESTAMP(3),
    "atualizadoPor" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "controladoria_tv_pins_pkey" PRIMARY KEY ("userId")
);
