-- Scrim series: a prize pool (with its split by place) and structured rules for every session.
ALTER TABLE "ScrimSeries"
  ADD COLUMN "prizePoolAmount" DECIMAL(14,2),
  ADD COLUMN "prizePoolCurrency" TEXT,
  ADD COLUMN "prizeTiers" JSONB,
  ADD COLUMN "rules" JSONB;
