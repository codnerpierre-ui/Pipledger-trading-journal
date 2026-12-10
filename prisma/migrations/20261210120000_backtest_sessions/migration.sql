-- CreateTable
CREATE TABLE "BacktestSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "cursorT" INTEGER NOT NULL,
    "startBalance" DOUBLE PRECISION NOT NULL,
    "riskPct" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "trades" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BacktestSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BacktestSession_userId_idx" ON "BacktestSession"("userId");

-- AddForeignKey
ALTER TABLE "BacktestSession" ADD CONSTRAINT "BacktestSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
