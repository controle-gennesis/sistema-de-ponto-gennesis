-- Até 3 mensagens fixadas por conversa. "chats"."pinnedMessageId" continua com a mais recente, para apps antigos.
CREATE TABLE IF NOT EXISTS "chat_pinned_messages" (
  "id" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "pinnedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_pinned_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chat_pinned_messages_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chat_pinned_messages_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "chat_pinned_messages_chatId_messageId_key" ON "chat_pinned_messages"("chatId", "messageId");
CREATE INDEX IF NOT EXISTS "chat_pinned_messages_chatId_idx" ON "chat_pinned_messages"("chatId");

-- A mensagem que já estava fixada entra na lista.
INSERT INTO "chat_pinned_messages" ("id", "chatId", "messageId", "createdAt")
SELECT 'pin_' || c."id", c."id", c."pinnedMessageId", CURRENT_TIMESTAMP
FROM "chats" c
WHERE c."pinnedMessageId" IS NOT NULL
ON CONFLICT ("chatId", "messageId") DO NOTHING;
