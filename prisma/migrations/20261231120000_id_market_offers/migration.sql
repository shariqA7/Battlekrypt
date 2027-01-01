ALTER TYPE "IdSaleType" ADD VALUE 'offer';
ALTER TYPE "IdListingStatus" ADD VALUE 'negotiating';
ALTER TABLE "IdListing" ADD COLUMN "counterAmount" DECIMAL(14,2);
