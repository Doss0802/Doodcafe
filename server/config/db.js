const sequelize = require('../src/config/db');
const logger = require('../utils/logger');

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    logger.info('✅ PostgreSQL Connected via Sequelize');

    // ── Step 1: Add any missing columns BEFORE sync() so Sequelize index
    //   creation (e.g. the unique partial index on "idempotencyKey") does not
    //   fail with "column does not exist" on an existing database.
    try {
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "tableNumber" VARCHAR(20);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(64);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "paytmOrderId" VARCHAR(100);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "transactionId" VARCHAR(100);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "bankTxnId" VARCHAR(100);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gatewayName" VARCHAR(50);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "rawGatewayResponse" JSONB;');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(10, 2);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "taxAmount" DECIMAL(10, 2);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5, 2);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "offerId" UUID;');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "offerTitle" VARCHAR(120);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "discountPercent" INTEGER;');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10, 2);');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "kotCount" INTEGER DEFAULT 0;');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "kotPrintedAt" TIMESTAMP WITH TIME ZONE;');
      await sequelize.query('ALTER TYPE "enum_orders_paymentMode" ADD VALUE IF NOT EXISTS \'card\';');
      await sequelize.query('ALTER TYPE "enum_orders_paymentMode" ADD VALUE IF NOT EXISTS \'split\';');
      await sequelize.query('ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "paymentSplit" JSONB;');
    } catch (_) {
      // orders table may not exist yet on a fresh DB — sync() will create it below
    }

    try {
      await sequelize.query('ALTER TABLE "users" ALTER COLUMN "refreshToken" TYPE TEXT;');
      await sequelize.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "staffNumber" VARCHAR(50);');
      await sequelize.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dob" DATE;');
      await sequelize.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" VARCHAR(50);');
      await sequelize.query('ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;');
    } catch (_) {
      // users table may not exist yet on a fresh DB — sync() will create it below
    }

    try {
      await sequelize.query('ALTER TABLE "events_bookings" ADD COLUMN IF NOT EXISTS "userId" UUID;');
      await sequelize.query('ALTER TABLE "events_bookings" ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT;');
      await sequelize.query('ALTER TABLE "events_bookings" ADD COLUMN IF NOT EXISTS "reminder10mSent" BOOLEAN NOT NULL DEFAULT false;');
      await sequelize.query('ALTER TABLE "events_bookings" ADD COLUMN IF NOT EXISTS "completedNotified" BOOLEAN NOT NULL DEFAULT false;');
      await sequelize.query('ALTER TYPE "enum_events_bookings_status" ADD VALUE IF NOT EXISTS \'completed\';');
    } catch (_) {
      // events_bookings table/enum may not exist yet on a fresh DB — sync() will create it below
    }

    try {
      await sequelize.query('ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "discountPercent" INTEGER;');
      await sequelize.query('ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "minOrderAmount" DECIMAL(10, 2);');
      await sequelize.query('ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "liveNotified" BOOLEAN NOT NULL DEFAULT false;');
      await sequelize.query('ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "expiredNotified" BOOLEAN NOT NULL DEFAULT false;');
    } catch (_) {
      // offers table may not exist yet on a fresh DB — sync() will create it below
    }

    try {
      await sequelize.query(
        'CREATE TABLE IF NOT EXISTS "menu_images" ("id" UUID PRIMARY KEY, "mimeType" VARCHAR(50) NOT NULL, "data" BYTEA NOT NULL, "size" INTEGER, "createdAt" TIMESTAMPTZ NOT NULL, "updatedAt" TIMESTAMPTZ NOT NULL);'
      );
      await sequelize.query(
        'UPDATE "menu_items" SET "image" = NULL WHERE "image" = \'/uploads/undefined\';'
      );
      await sequelize.query(
        'UPDATE "menu_items" SET "imageUrl" = NULL WHERE "imageUrl" = \'/uploads/undefined\';'
      );
    } catch (_) {
      // ignore if table creation is deferred to sync()
    }

    // ── Step 2: Synchronize models (creates tables / columns that don't exist).
    //   alter:false is safe — it never drops columns or data.
    await sequelize.sync({ alter: false });

    // ── Step 3: Ensure indexes and tables exist (idempotent IF NOT EXISTS guards).
    try {
      await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_idx" ON "orders" ("idempotencyKey") WHERE "idempotencyKey" IS NOT NULL;');
      await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS "orders_orderNumber_unique" ON "orders" ("orderNumber") WHERE "orderNumber" IS NOT NULL;');
      await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS "orders_billNumber_unique" ON "orders" ("billNumber") WHERE "billNumber" IS NOT NULL;');
      await sequelize.query('CREATE INDEX IF NOT EXISTS "orders_offer_id_idx" ON "orders" ("offerId");');
      await sequelize.query('CREATE INDEX IF NOT EXISTS "orders_paytm_order_id_idx" ON "orders" ("paytmOrderId");');
      await sequelize.query('CREATE INDEX IF NOT EXISTS "orders_transaction_id_idx" ON "orders" ("transactionId");');
      await sequelize.query('CREATE INDEX IF NOT EXISTS "offer_images_offer_id_idx" ON "offer_images" ("offerId");');
      await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS "users_username_unique" ON "users" ("username") WHERE "username" IS NOT NULL;');
    } catch {
      // Indexes may already exist
    }

    logger.info('✅ PostgreSQL tables synchronized');
    return sequelize;
  } catch (error) {
    logger.error(`❌ PostgreSQL connection failed: ${error.message}`);
    // Non-fatal so server port detection on cloud hosts can continue
    return null;
  }
};

module.exports = connectDB;
