-- AlterTable
ALTER TABLE "Trade" ADD COLUMN "externalId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Trade_userId_externalId_key" ON "Trade"("userId", "externalId");
