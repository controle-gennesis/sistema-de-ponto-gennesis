-- Guarda o e-mail e o CPF originais de quem foi desativado, para devolver na reativacao.
ALTER TABLE IF EXISTS "users" ADD COLUMN IF NOT EXISTS "releasedEmail" TEXT;
ALTER TABLE IF EXISTS "users" ADD COLUMN IF NOT EXISTS "releasedCpf" TEXT;
