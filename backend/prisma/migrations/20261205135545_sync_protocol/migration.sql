-- AlterTable
ALTER TABLE "household_seq" ADD COLUMN     "purgedThroughSeq" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "shopping_items" ADD COLUMN     "fieldMeta" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "shopping_lists" ADD COLUMN     "fieldMeta" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "sync_mutations" (
    "householdId" UUID NOT NULL,
    "mutationId" UUID NOT NULL,
    "deviceId" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "op" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "code" TEXT,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_mutations_pkey" PRIMARY KEY ("householdId","mutationId")
);

-- CreateIndex
CREATE INDEX "sync_mutations_householdId_createdAt_idx" ON "sync_mutations"("householdId", "createdAt");
