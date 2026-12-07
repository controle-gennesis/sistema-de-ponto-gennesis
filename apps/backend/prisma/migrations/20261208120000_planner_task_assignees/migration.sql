CREATE TABLE "planner_task_assignees" (
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "planner_task_assignees_pkey" PRIMARY KEY ("taskId", "userId")
);

CREATE INDEX "planner_task_assignees_userId_idx" ON "planner_task_assignees"("userId");

ALTER TABLE "planner_task_assignees" ADD CONSTRAINT "planner_task_assignees_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "planner_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "planner_task_assignees" ADD CONSTRAINT "planner_task_assignees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
