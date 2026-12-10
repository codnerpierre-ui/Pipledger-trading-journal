-- AlterTable
ALTER TABLE "Trade" ADD COLUMN     "exitReason" TEXT;

-- Backfill closed trades: within a pip of the take profit, entry or stop loss, otherwise closed by hand.
UPDATE "Trade" t SET "exitReason" = CASE
    WHEN t."takeProfit" IS NOT NULL AND abs(t."exitPrice" - t."takeProfit") <= p.tol THEN 'TP'
    WHEN abs(t."exitPrice" - t."entryPrice") <= p.tol THEN 'BE'
    WHEN t."stopLoss" IS NOT NULL AND abs(t."exitPrice" - t."stopLoss") <= p.tol THEN 'SL'
    ELSE 'MANUAL'
  END
FROM (
  SELECT "id", 1.01 * CASE
      WHEN "pair" LIKE '%JPY' THEN 0.01
      WHEN "pair" LIKE 'XAU%' THEN 0.1
      WHEN "pair" LIKE 'XAG%' THEN 0.01
      ELSE 0.0001
    END AS tol
  FROM "Trade"
) p
WHERE p."id" = t."id" AND t."status" = 'CLOSED' AND t."exitPrice" IS NOT NULL;
