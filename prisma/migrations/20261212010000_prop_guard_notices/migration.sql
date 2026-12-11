-- AlterTable
ALTER TABLE "Account" ADD COLUMN "dailyLossLimit" DOUBLE PRECISION,
ADD COLUMN "drawdownMode" TEXT NOT NULL DEFAULT 'static',
ADD COLUMN "resetZone" TEXT NOT NULL DEFAULT 'Europe/Prague',
ADD COLUMN "riskPercent" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "Notice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Notice_userId_key_key" ON "Notice"("userId", "key");

-- CreateIndex
CREATE INDEX "Notice_userId_seenAt_idx" ON "Notice"("userId", "seenAt");

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
