CREATE TABLE platform_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  registration_open boolean NOT NULL DEFAULT true
);
INSERT INTO platform_settings DEFAULT VALUES;

CREATE TABLE platform_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('open_registration','close_registration','revoke_sessions')),
  target_id uuid,
  affected integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_created_id ON users(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS sessions_created_user ON auth_sessions(created_at,user_id);
