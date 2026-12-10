-- CreateTable
CREATE TABLE "ChartDrawing" (
    "userId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "drawings" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChartDrawing_pkey" PRIMARY KEY ("userId","symbol")
);

-- AddForeignKey
ALTER TABLE "ChartDrawing" ADD CONSTRAINT "ChartDrawing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
