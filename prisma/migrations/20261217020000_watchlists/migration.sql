-- Several named watchlists with the trader's own sections (the chart's side panel).
ALTER TABLE "User" ADD COLUMN "watchlists" JSONB;
