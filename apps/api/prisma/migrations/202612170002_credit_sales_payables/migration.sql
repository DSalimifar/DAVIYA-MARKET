-- Credit sales (customer receivables) and supplier payable settlements.
ALTER TABLE "Sale" ADD COLUMN "settledMinor" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "Sale" ADD COLUMN "customerName" TEXT;

ALTER TABLE "SaleReturn" ADD COLUMN "receivableReducedMinor" BIGINT NOT NULL DEFAULT 0;
