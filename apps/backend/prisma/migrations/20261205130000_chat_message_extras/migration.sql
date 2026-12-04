ALTER TABLE "messages" ADD COLUMN "extra" JSONB;

CREATE TABLE "message_responses" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_responses_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "message_responses_messageId_userId_value_key" ON "message_responses"("messageId", "userId", "value");
CREATE INDEX "message_responses_userId_idx" ON "message_responses"("userId");

ALTER TABLE "message_responses" ADD CONSTRAINT "message_responses_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "message_responses" ADD CONSTRAINT "message_responses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
