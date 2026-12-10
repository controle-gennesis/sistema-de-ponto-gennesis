ALTER TABLE "whatsapp_messages" ADD COLUMN "waMessageId" TEXT;
ALTER TABLE "whatsapp_messages" ADD COLUMN "deliveryStatus" TEXT;
CREATE INDEX "whatsapp_messages_waMessageId_idx" ON "whatsapp_messages"("waMessageId");
