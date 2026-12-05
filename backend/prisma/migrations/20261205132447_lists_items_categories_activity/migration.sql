-- CreateTable
CREATE TABLE "household_seq" (
    "householdId" UUID NOT NULL,
    "lastSeq" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "household_seq_pkey" PRIMARY KEY ("householdId")
);

-- CreateTable
CREATE TABLE "shopping_lists" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "rank" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" BIGINT NOT NULL,

    CONSTRAINT "shopping_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "catalogKey" TEXT,
    "label" TEXT,
    "iconKey" TEXT NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "rank" TEXT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" BIGINT NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "list_category_orders" (
    "listId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "rank" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" BIGINT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_category_orders_pkey" PRIMARY KEY ("listId","categoryId")
);

-- CreateTable
CREATE TABLE "shopping_items" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "listId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "catalogId" TEXT,
    "originalText" TEXT,
    "iconKey" TEXT,
    "quantity" DECIMAL(18,6),
    "unit" TEXT,
    "note" TEXT,
    "categoryId" UUID,
    "rank" TEXT NOT NULL,
    "checkedAt" TIMESTAMPTZ(3),
    "checkedBy" UUID,
    "checkedByName" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" BIGINT NOT NULL,

    CONSTRAINT "shopping_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorites" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "catalogId" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "categoryId" UUID,
    "iconKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recent_items" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "catalogId" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "categoryId" UUID,
    "iconKey" TEXT,
    "useCount" INTEGER NOT NULL DEFAULT 1,
    "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recent_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_events" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "serverSeq" BIGINT NOT NULL,
    "actorId" UUID,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" UUID NOT NULL,
    "listId" UUID,
    "summary" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shopping_lists_householdId_deletedAt_idx" ON "shopping_lists"("householdId", "deletedAt");

-- CreateIndex
CREATE INDEX "shopping_lists_householdId_serverSeq_idx" ON "shopping_lists"("householdId", "serverSeq");

-- CreateIndex
CREATE INDEX "categories_householdId_serverSeq_idx" ON "categories"("householdId", "serverSeq");

-- CreateIndex
CREATE UNIQUE INDEX "categories_householdId_catalogKey_key" ON "categories"("householdId", "catalogKey");

-- CreateIndex
CREATE INDEX "list_category_orders_householdId_serverSeq_idx" ON "list_category_orders"("householdId", "serverSeq");

-- CreateIndex
CREATE INDEX "shopping_items_householdId_listId_deletedAt_idx" ON "shopping_items"("householdId", "listId", "deletedAt");

-- CreateIndex
CREATE INDEX "shopping_items_householdId_serverSeq_idx" ON "shopping_items"("householdId", "serverSeq");

-- CreateIndex
CREATE INDEX "favorites_householdId_idx" ON "favorites"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_userId_key_key" ON "favorites"("userId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "recent_items_householdId_key_key" ON "recent_items"("householdId", "key");

-- CreateIndex
CREATE INDEX "activity_events_householdId_listId_serverSeq_idx" ON "activity_events"("householdId", "listId", "serverSeq");

-- CreateIndex
CREATE UNIQUE INDEX "activity_events_householdId_serverSeq_key" ON "activity_events"("householdId", "serverSeq");

-- AddForeignKey
ALTER TABLE "list_category_orders" ADD CONSTRAINT "list_category_orders_listId_fkey" FOREIGN KEY ("listId") REFERENCES "shopping_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_category_orders" ADD CONSTRAINT "list_category_orders_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_listId_fkey" FOREIGN KEY ("listId") REFERENCES "shopping_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
