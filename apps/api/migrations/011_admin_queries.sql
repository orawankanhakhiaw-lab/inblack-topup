CREATE INDEX orders_uid_created_idx ON orders(game_uid,created_at DESC,id DESC);
CREATE INDEX admin_audit_order_id_idx ON admin_audit_logs(order_id,id DESC);
CREATE INDEX payment_events_order_received_idx ON payment_events(order_id,received_at DESC);
CREATE INDEX payment_events_paid_received_idx ON payment_events(received_at) WHERE type='payment.succeeded' AND outcome='PAID';
