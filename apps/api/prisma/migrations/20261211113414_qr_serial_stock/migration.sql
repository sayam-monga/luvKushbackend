-- CreateEnum
CREATE TYPE "QrStatus" AS ENUM ('BLANK', 'ACTIVE', 'EMPTY', 'VOID');

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "picked_base" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "qr_codes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "batch_id" UUID,
    "status" "QrStatus" NOT NULL DEFAULT 'BLANK',
    "product_id" UUID,
    "initial_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "remaining_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "bound_at" TIMESTAMPTZ,
    "bound_by" UUID,
    "bind_mode" TEXT,
    "voided_at" TIMESTAMPTZ,
    "void_reason" TEXT,
    "replaced_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "qr_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_batches" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "first_code" TEXT NOT NULL,
    "last_code" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_picks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "qr_code_id" UUID,
    "quantity" DECIMAL(19,4) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ,
    "consumed_at" TIMESTAMPTZ,

    CONSTRAINT "order_item_picks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "qr_codes_tenant_id_product_id_status_idx" ON "qr_codes"("tenant_id", "product_id", "status");

-- CreateIndex
CREATE INDEX "qr_codes_batch_id_idx" ON "qr_codes"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "qr_codes_tenant_id_code_key" ON "qr_codes"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "qr_batches_tenant_id_number_key" ON "qr_batches"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "order_item_picks_order_item_id_idx" ON "order_item_picks"("order_item_id");

-- CreateIndex
CREATE INDEX "order_item_picks_qr_code_id_idx" ON "order_item_picks"("qr_code_id");

-- AddForeignKey
ALTER TABLE "order_item_picks" ADD CONSTRAINT "order_item_picks_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_picks" ADD CONSTRAINT "order_item_picks_qr_code_id_fkey" FOREIGN KEY ("qr_code_id") REFERENCES "qr_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing lines: derive exact base-unit packed quantity from what was recorded in the line's unit
UPDATE order_items SET picked_base = picked_quantity * base_quantity / quantity WHERE quantity > 0;

-- A box can never hold a negative quantity or more than it started with
ALTER TABLE qr_codes
  ADD CONSTRAINT qr_remaining_range CHECK (remaining_qty >= 0),
  ADD CONSTRAINT qr_active_has_product CHECK (status = 'BLANK' OR status = 'VOID' OR product_id IS NOT NULL),
  ADD CONSTRAINT qr_blank_is_empty CHECK (status <> 'BLANK' OR (product_id IS NULL AND remaining_qty = 0));
ALTER TABLE order_item_picks ADD CONSTRAINT pick_positive CHECK (quantity > 0);
ALTER TABLE order_items ADD CONSTRAINT order_item_picked_base_range CHECK (picked_base >= 0 AND picked_base <= base_quantity);
