-- Perfis de acesso (POC 2.8, req 05).
CREATE TABLE IF NOT EXISTS "access_profiles" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "payload" JSONB,
  "isExample" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "updatedById" TEXT,
  "updatedByName" TEXT,
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "access_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "access_profiles_name_key" ON "access_profiles"("name");

CREATE TABLE IF NOT EXISTS "access_profile_members" (
  "id" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "customized" BOOLEAN NOT NULL DEFAULT false,
  "linkedById" TEXT,
  "linkedByName" TEXT,
  "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "access_profile_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "access_profile_members_userId_key" ON "access_profile_members"("userId");
CREATE INDEX IF NOT EXISTS "access_profile_members_profileId_idx" ON "access_profile_members"("profileId");
DO $$ BEGIN
  ALTER TABLE "access_profile_members" ADD CONSTRAINT "access_profile_members_profileId_fkey"
    FOREIGN KEY ("profileId") REFERENCES "access_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "gestao_os_approval_limits" ADD COLUMN IF NOT EXISTS "profileId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_approval_limits_scope_profileId_key" ON "gestao_os_approval_limits"("scope", "profileId");

-- Perfis-exemplo (sem ninguém ligado). Só nesta migração: se forem apagados, não voltam.
INSERT INTO "access_profiles" ("id", "name", "description", "payload", "isExample", "updatedAt") VALUES
  ('perfil-exemplo-solicitante', 'Solicitante', 'Abre e acompanha os próprios chamados.', '{"permissions":[{"module":"ponto_meus-chamados","action":"acesso"}]}'::jsonb, true, CURRENT_TIMESTAMP),
  ('perfil-exemplo-tecnico', 'Técnico', 'Executa as OS atribuídas e registra o andamento.', '{"permissions":[{"module":"ponto_meus-chamados","action":"acesso"},{"module":"ponto_controle_gestao-os-executar","action":"acesso"}]}'::jsonb, true, CURRENT_TIMESTAMP),
  ('perfil-exemplo-validador', 'Validador técnico', 'Faz a validação técnica dos orçamentos das OS.', '{"permissions":[{"module":"ponto_meus-chamados","action":"acesso"},{"module":"ponto_sistema-gestao-os","action":"acesso"},{"module":"ponto_controle_gestao-os-validar-orcamento","action":"acesso"}]}'::jsonb, true, CURRENT_TIMESTAMP),
  ('perfil-exemplo-aprovador', 'Aprovador', 'Aprova os orçamentos das OS, dentro da alçada.', '{"permissions":[{"module":"ponto_meus-chamados","action":"acesso"},{"module":"ponto_sistema-gestao-os","action":"acesso"},{"module":"ponto_controle_gestao-os-aprovar-orcamento","action":"acesso"}]}'::jsonb, true, CURRENT_TIMESTAMP),
  ('perfil-exemplo-gestor', 'Gestor de OS', 'Analisa, aprova, acompanha e encerra as OS.', '{"permissions":[{"module":"ponto_meus-chamados","action":"acesso"},{"module":"ponto_sistema-gestao-os","action":"acesso"},{"module":"ponto_controle_gestao-os-analisar","action":"acesso"},{"module":"ponto_controle_gestao-os-executar","action":"acesso"},{"module":"ponto_controle_gestao-os-encerrar","action":"acesso"}]}'::jsonb, true, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
