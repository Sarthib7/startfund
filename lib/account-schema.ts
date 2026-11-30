export const accountSchema=[
 'CREATE TABLE IF NOT EXISTS auth_user (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, emailVerified INTEGER NOT NULL, image TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, registrationKey TEXT)',
 'CREATE TABLE IF NOT EXISTS auth_session (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, expiresAt TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, ipAddress TEXT, userAgent TEXT, userId TEXT NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE)',
 'CREATE INDEX IF NOT EXISTS auth_session_user ON auth_session(userId)',
 'CREATE TABLE IF NOT EXISTS auth_account (id TEXT PRIMARY KEY, accountId TEXT NOT NULL, providerId TEXT NOT NULL, userId TEXT NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE, accessToken TEXT, refreshToken TEXT, idToken TEXT, accessTokenExpiresAt TEXT, refreshTokenExpiresAt TEXT, scope TEXT, password TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS auth_account_user ON auth_account(userId)',
 'CREATE TABLE IF NOT EXISTS auth_verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expiresAt TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS auth_verification_identifier ON auth_verification(identifier)',
 'CREATE TABLE IF NOT EXISTS account_registrations (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, invite_hash TEXT, credits INTEGER NOT NULL, expires INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS account_registrations_expiration ON account_registrations(expires)',
 'CREATE TABLE IF NOT EXISTS account_starter_credits (user_id TEXT PRIMARY KEY REFERENCES auth_user(id) ON DELETE CASCADE, invite_id TEXT NOT NULL UNIQUE REFERENCES beta_invites(id), granted INTEGER NOT NULL CHECK(granted>=0), remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND granted))',
 'CREATE TABLE IF NOT EXISTS account_analysis_usage (user_id TEXT NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE, period TEXT NOT NULL, used INTEGER NOT NULL CHECK(used>=0), PRIMARY KEY(user_id,period))',
 `CREATE TRIGGER IF NOT EXISTS auth_user_registration_guard BEFORE INSERT ON auth_user BEGIN
  SELECT RAISE(ABORT,'Registration authorization is invalid or expired') WHERE NOT EXISTS (
   SELECT 1 FROM account_registrations r LEFT JOIN beta_invites i ON i.code_hash=r.invite_hash
   WHERE r.token_hash=NEW.registrationKey AND r.email=NEW.email AND r.expires>unixepoch()*1000
    AND (r.invite_hash IS NULL OR (i.id IS NOT NULL AND i.used IS NULL AND i.expires>unixepoch()*1000))
  );
 END`,
 `CREATE TRIGGER IF NOT EXISTS auth_user_registration_apply AFTER INSERT ON auth_user BEGIN
  INSERT INTO account_starter_credits (user_id,invite_id,granted,remaining)
   SELECT NEW.id,i.id,r.credits,r.credits FROM account_registrations r
   JOIN beta_invites i ON i.code_hash=r.invite_hash WHERE r.token_hash=NEW.registrationKey;
  UPDATE beta_invites SET used=unixepoch()*1000 WHERE code_hash=(
   SELECT invite_hash FROM account_registrations WHERE token_hash=NEW.registrationKey
  );
  DELETE FROM account_registrations WHERE token_hash=NEW.registrationKey;
 END`,
];
