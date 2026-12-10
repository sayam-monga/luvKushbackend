-- Packing can never exceed what was ordered, and a line is never packed negatively
ALTER TABLE order_items
  ADD CONSTRAINT order_item_qty_positive CHECK (quantity > 0),
  ADD CONSTRAINT order_item_picked_range CHECK (picked_quantity >= 0 AND picked_quantity <= quantity);
-- The order event timeline is append-only like the other audit trails
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
