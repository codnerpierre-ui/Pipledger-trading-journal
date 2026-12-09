-- AlterTable
ALTER TABLE "Trade" ADD COLUMN     "checklist" JSONB,
ADD COLUMN     "ruleBreaks" TEXT[] DEFAULT ARRAY[]::TEXT[];
