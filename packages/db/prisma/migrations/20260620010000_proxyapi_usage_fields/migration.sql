CREATE TYPE "ProviderUsageStatus" AS ENUM ('SUCCESS', 'FAILED');

ALTER TABLE "ProviderUsageLog"
ADD COLUMN "status" "ProviderUsageStatus" NOT NULL DEFAULT 'SUCCESS',
ADD COLUMN "model" TEXT,
ADD COLUMN "requestId" TEXT,
ADD COLUMN "promptTokens" INTEGER,
ADD COLUMN "completionTokens" INTEGER,
ADD COLUMN "totalTokens" INTEGER,
ADD COLUMN "estimatedCostRub" DECIMAL(12,4);
