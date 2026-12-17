-- Last known figures of each macro series, so a source that is down or months behind
-- doesn't take the Macro page back to older numbers.
CREATE TABLE "MacroPoint" (
    "ccy" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MacroPoint_pkey" PRIMARY KEY ("ccy","key","period")
);
