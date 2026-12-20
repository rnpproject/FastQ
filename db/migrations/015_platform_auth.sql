CREATE TABLE platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9_.-]{2,63}$'),
  password_hash text NOT NULL,
  totp_ciphertext bytea NOT NULL,
  last_totp_step bigint NOT NULL DEFAULT -1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform_admin_sessions (
  digest text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_session_admin ON platform_admin_sessions(admin_id);
CREATE TABLE platform_admin_attempts (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX platform_attempt_expiry ON platform_admin_attempts(expires_at);
CREATE TABLE platform_admin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid REFERENCES platform_admins(id),
  event text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform_passkeys (
  credential_id text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform_challenges (
  challenge text PRIMARY KEY,
  admin_id uuid REFERENCES platform_admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '3 minutes'
);
CREATE INDEX platform_challenge_expiry ON platform_challenges(expires_at);
