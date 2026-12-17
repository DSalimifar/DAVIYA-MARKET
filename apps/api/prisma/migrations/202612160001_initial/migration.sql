CREATE TYPE "Role" AS ENUM ('OWNER','ADMIN','MANAGER','CASHIER','ACCOUNTANT');
CREATE TYPE "SaleStatus" AS ENUM ('POSTED','PARTIALLY_RETURNED','FULLY_RETURNED','VOIDED');
CREATE TYPE "PaymentMethod" AS ENUM ('CASH','POS_CARD','CREDIT','KALABARG');
CREATE TYPE "JournalStatus" AS ENUM ('POSTED','VOIDED');
CREATE TYPE "MovementType" AS ENUM ('OPENING','PURCHASE','SALE','SALE_RETURN','ADJUSTMENT');
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING','PROCESSING','DONE','FAILED');

CREATE TABLE "Tenant" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Store" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL,
  CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "User" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "storeId" TEXT, "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL, "fullName" TEXT NOT NULL, "role" "Role" NOT NULL DEFAULT 'CASHIER',
  "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Product" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
  "name" TEXT NOT NULL, "unit" TEXT NOT NULL DEFAULT 'عدد', "priceMinor" BIGINT NOT NULL,
  "costMinor" BIGINT NOT NULL DEFAULT 0, "stockQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
  "minStock" DECIMAL(18,3) NOT NULL DEFAULT 0, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Sale" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "receiptNo" TEXT NOT NULL,
  "totalMinor" BIGINT NOT NULL, "status" "SaleStatus" NOT NULL DEFAULT 'POSTED',
  "paymentMethod" "PaymentMethod" NOT NULL, "idempotencyKey" TEXT NOT NULL, "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SaleItem" (
  "id" TEXT NOT NULL, "saleId" TEXT NOT NULL, "productId" TEXT NOT NULL, "nameSnapshot" TEXT NOT NULL,
  "qty" DECIMAL(18,3) NOT NULL, "unitPriceMinor" BIGINT NOT NULL, "lineTotalMinor" BIGINT NOT NULL,
  "costSnapshotMinor" BIGINT NOT NULL, CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "InventoryMovement" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "productId" TEXT NOT NULL,
  "type" "MovementType" NOT NULL, "qtyDelta" DECIMAL(18,3) NOT NULL, "unitCostMinor" BIGINT NOT NULL DEFAULT 0,
  "sourceId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Account" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL,
  "isPostable" BOOLEAN NOT NULL DEFAULT true, CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "JournalEntry" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "saleId" TEXT,
  "entryNo" TEXT NOT NULL, "description" TEXT NOT NULL, "status" "JournalStatus" NOT NULL DEFAULT 'POSTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "JournalLine" (
  "id" TEXT NOT NULL, "entryId" TEXT NOT NULL, "accountId" TEXT NOT NULL,
  "debitMinor" BIGINT NOT NULL DEFAULT 0, "creditMinor" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OutboxEvent" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "eventType" TEXT NOT NULL, "aggregateId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL, "payload" JSONB NOT NULL, "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0, "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Store_tenantId_code_key" ON "Store"("tenantId","code");
CREATE INDEX "Store_tenantId_idx" ON "Store"("tenantId");
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId","email");
CREATE INDEX "User_tenantId_storeId_idx" ON "User"("tenantId","storeId");
CREATE UNIQUE INDEX "Product_tenantId_storeId_barcode_key" ON "Product"("tenantId","storeId","barcode");
CREATE INDEX "Product_tenantId_storeId_name_idx" ON "Product"("tenantId","storeId","name");
CREATE UNIQUE INDEX "Sale_tenantId_storeId_receiptNo_key" ON "Sale"("tenantId","storeId","receiptNo");
CREATE UNIQUE INDEX "Sale_tenantId_idempotencyKey_key" ON "Sale"("tenantId","idempotencyKey");
CREATE INDEX "Sale_tenantId_storeId_createdAt_idx" ON "Sale"("tenantId","storeId","createdAt");
CREATE INDEX "InventoryMovement_tenantId_storeId_productId_createdAt_idx" ON "InventoryMovement"("tenantId","storeId","productId","createdAt");
CREATE UNIQUE INDEX "Account_tenantId_code_key" ON "Account"("tenantId","code");
CREATE UNIQUE INDEX "JournalEntry_saleId_key" ON "JournalEntry"("saleId");
CREATE UNIQUE INDEX "JournalEntry_tenantId_entryNo_key" ON "JournalEntry"("tenantId","entryNo");
CREATE UNIQUE INDEX "OutboxEvent_idempotencyKey_key" ON "OutboxEvent"("idempotencyKey");
CREATE INDEX "OutboxEvent_status_availableAt_idx" ON "OutboxEvent"("status","availableAt");

ALTER TABLE "Store" ADD CONSTRAINT "Store_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
