ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "systemArea" TEXT;
ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "requestType" TEXT;
