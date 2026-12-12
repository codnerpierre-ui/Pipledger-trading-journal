-- Bank views and trades picked out of the headline feeds.
CREATE TABLE "BankCall" (
    "id" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "currencies" TEXT[],
    "pair" TEXT,
    "side" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankCall_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BankCall_publishedAt_idx" ON "BankCall"("publishedAt");
