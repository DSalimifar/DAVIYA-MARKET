-- DAVIYA MARKET accounting core: purchases, sales returns, expenses, sequences and counter.
-- CreateEnum
CREATE TYPE "PurchasePaymentMethod" AS ENUM ('CASH', 'BANK', 'CREDIT');
CREATE TYPE "TreasuryAccount" AS ENUM ('CASH', 'BANK');

-- User: email is unique across the whole system so login cannot pick another tenant's user.
DROP INDEX "User_tenantId_email_key";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- Product: Kalabarg eligibility flag
ALTER TABLE "Product" ADD COLUMN "kalabargEligible" BOOLEAN NOT NULL DEFAULT true;

-- Sale: provider transaction reference for confirmed Kalabarg payments
ALTER TABLE "Sale" ADD COLUMN "kalabargTxnId" TEXT;

-- JournalEntry: traceability to source documents
ALTER TABLE "JournalEntry" ADD COLUMN "sourceType" TEXT;
ALTER TABLE "JournalEntry" ADD COLUMN "sourceId" TEXT;
CREATE INDEX "JournalEntry_tenantId_sourceType_sourceId_idx" ON "JournalEntry"("tenantId", "sourceType", "sourceId");
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- Counter (invoice / entry numbers)
CREATE TABLE "Counter" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Counter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Counter_tenantId_storeId_key_key" ON "Counter"("tenantId", "storeId", "key");

-- Purchase
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "purchaseNo" TEXT NOT NULL,
    "supplierName" TEXT,
    "totalMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "paymentMethod" "PurchasePaymentMethod" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PurchaseItem" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "unitCostMinor" BIGINT NOT NULL,
    "lineTotalMinor" BIGINT NOT NULL,
    CONSTRAINT "PurchaseItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Purchase_tenantId_idempotencyKey_key" ON "Purchase"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "Purchase_tenantId_storeId_purchaseNo_key" ON "Purchase"("tenantId", "storeId", "purchaseNo");
CREATE INDEX "Purchase_tenantId_storeId_createdAt_idx" ON "Purchase"("tenantId", "storeId", "createdAt");
CREATE INDEX "PurchaseItem_productId_idx" ON "PurchaseItem"("productId");
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- SaleReturn
CREATE TABLE "SaleReturn" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "returnNo" TEXT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "cogsMinor" BIGINT NOT NULL DEFAULT 0,
    "refundMethod" "PaymentMethod" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaleReturn_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SaleReturnItem" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "saleItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "lineTotalMinor" BIGINT NOT NULL,
    "costMinor" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "SaleReturnItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SaleReturn_tenantId_idempotencyKey_key" ON "SaleReturn"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "SaleReturn_tenantId_storeId_returnNo_key" ON "SaleReturn"("tenantId", "storeId", "returnNo");
CREATE INDEX "SaleReturn_tenantId_storeId_createdAt_idx" ON "SaleReturn"("tenantId", "storeId", "createdAt");
CREATE INDEX "SaleReturnItem_saleItemId_idx" ON "SaleReturnItem"("saleItemId");
CREATE INDEX "SaleReturnItem_productId_idx" ON "SaleReturnItem"("productId");
ALTER TABLE "SaleReturn" ADD CONSTRAINT "SaleReturn_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleReturnItem" ADD CONSTRAINT "SaleReturnItem_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "SaleReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleReturnItem" ADD CONSTRAINT "SaleReturnItem_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleReturnItem" ADD CONSTRAINT "SaleReturnItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Expense
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "expenseNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "paidFrom" "TreasuryAccount" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Expense_tenantId_idempotencyKey_key" ON "Expense"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "Expense_tenantId_storeId_expenseNo_key" ON "Expense"("tenantId", "storeId", "expenseNo");
CREATE INDEX "Expense_tenantId_storeId_createdAt_idx" ON "Expense"("tenantId", "storeId", "createdAt");
