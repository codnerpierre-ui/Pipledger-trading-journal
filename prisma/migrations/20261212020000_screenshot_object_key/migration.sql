-- Screenshot files can live in an S3-compatible bucket; the row keeps only the key.
ALTER TABLE "Screenshot" ALTER COLUMN "data" DROP NOT NULL;
ALTER TABLE "Screenshot" ADD COLUMN "key" TEXT;
