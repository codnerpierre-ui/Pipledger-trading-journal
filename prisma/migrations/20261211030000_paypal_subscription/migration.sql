-- AlterTable
ALTER TABLE "User" ADD COLUMN "paypalSubscriptionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_paypalSubscriptionId_key" ON "User"("paypalSubscriptionId");
