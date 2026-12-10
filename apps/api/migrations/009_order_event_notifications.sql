-- PostgreSQL delivers NOTIFY only after the surrounding transaction commits.
-- The durable order_events rows (not NOTIFY or Redis) are the replay source.
CREATE FUNCTION notify_committed_order_event() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('order_events_committed', NEW.order_id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER order_events_notify
AFTER INSERT ON order_events
FOR EACH ROW EXECUTE FUNCTION notify_committed_order_event();
