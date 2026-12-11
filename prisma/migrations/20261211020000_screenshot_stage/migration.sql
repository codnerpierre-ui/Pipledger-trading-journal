-- AlterTable: screenshots are split into opening and closing the position
ALTER TABLE "Screenshot" ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'open';

-- Screenshots labelled "After exit" belong to the closing part
UPDATE "Screenshot" SET "stage" = 'close' WHERE "caption" = 'after';
