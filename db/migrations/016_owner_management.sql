ALTER TABLE platform_actions DROP CONSTRAINT platform_actions_action_check;
ALTER TABLE platform_actions ADD CONSTRAINT platform_actions_action_check
  CHECK (action IN ('open_registration','close_registration','revoke_sessions','reset_owner_password'));

CREATE INDEX IF NOT EXISTS platform_active_owners ON users(created_at DESC,id DESC)
  WHERE active AND role='Pemilik';
CREATE INDEX IF NOT EXISTS platform_active_staff ON users(outlet_id,id)
  WHERE active AND role<>'Pemilik';
CREATE INDEX IF NOT EXISTS sessions_user_created ON auth_sessions(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS sync_events_outlet_received ON sync_events(outlet_id,received_at DESC);
