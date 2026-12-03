-- Quem leu cada mensagem do chat
CREATE TABLE IF NOT EXISTS "message_reads" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "message_reads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "message_reads_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "message_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "message_reads_messageId_userId_key" ON "message_reads"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "message_reads_userId_idx" ON "message_reads"("userId");
