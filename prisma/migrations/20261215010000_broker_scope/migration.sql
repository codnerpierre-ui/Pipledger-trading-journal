-- What the trader allowed on their cTrader link: "accounts" (view only) or "trading" (orders too).
ALTER TABLE "BrokerConnection" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'accounts';
