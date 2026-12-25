-- Why sign-ups don't pay: when each account was last seen, and every step toward paying
-- (opened the price page, started checkout, cancelled, failed, paid).
ALTER TABLE "User" ADD COLUMN "lastSeenAt" TIMESTAMP(3);

CREATE TABLE "CheckoutEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "provider" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CheckoutEvent_userId_createdAt_idx" ON "CheckoutEvent"("userId", "createdAt");
ALTER TABLE "CheckoutEvent" ADD CONSTRAINT "CheckoutEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
