-- CreateTable
CREATE TABLE "CalendarActual" (
    "eventId" TEXT NOT NULL,
    "actual" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'financialjuice',
    "releasedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarActual_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE INDEX "CalendarActual_releasedAt_idx" ON "CalendarActual"("releasedAt");
