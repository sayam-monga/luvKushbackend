-- Database-level safeguards (SDD §9): even a buggy code path cannot persist these states.
ALTER TABLE stock_balances
  ADD CONSTRAINT stock_physical_non_negative CHECK (physical_qty >= 0),
  ADD CONSTRAINT stock_reserved_non_negative CHECK (reserved_qty >= 0),
  ADD CONSTRAINT stock_reserved_within_physical CHECK (reserved_qty <= physical_qty);

ALTER TABLE stock_reservations ADD CONSTRAINT reservation_positive CHECK (quantity > 0);
ALTER TABLE product_units ADD CONSTRAINT conversion_positive CHECK (conversion_factor > 0);
ALTER TABLE product_units ADD CONSTRAINT price_non_negative CHECK (selling_price >= 0);
ALTER TABLE products ADD CONSTRAINT tax_rate_range CHECK (tax_rate >= 0 AND tax_rate <= 100);

-- Exactly one base unit per product
CREATE UNIQUE INDEX product_units_one_base ON product_units (product_id) WHERE is_base;
-- At most one default warehouse per tenant
CREATE UNIQUE INDEX warehouses_one_default ON warehouses (tenant_id) WHERE is_default;

-- The stock ledger is append-only: movements cannot be edited or deleted (corrections are new movements)
CREATE OR REPLACE FUNCTION forbid_stock_movement_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER stock_movements_append_only BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_stock_movement_change();

-- Audit log is append-only as well
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_stock_movement_change();
