create index if not exists notifications_send_read_idx on app.notifications (send_id) where read_at is not null and send_id is not null;
