-- Premium grants are gifts or 7-day free trials.
ALTER TABLE "PremiumGrant" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'gift';

-- The 7-day grants the owner already gave are the free trial.
UPDATE "PremiumGrant" SET "kind" = 'trial'
WHERE "expiresAt" IS NOT NULL
  AND "expiresAt" - "updatedAt" BETWEEN INTERVAL '6 days 20 hours' AND INTERVAL '7 days 4 hours';
