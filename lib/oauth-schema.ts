// Tables owned by the Better Auth MCP/OAuth provider and JWT plugins.
// Column names, nullability, references and indexes match the plugin schema
// reported by `getSchema()` from better-auth/db at 1.7.29, mapped to SQLite
// storage: strings and dates are TEXT (ISO 8601), booleans and numbers are
// INTEGER, string[] and json are JSON-encoded TEXT (the Kysely adapter sets
// supportsArrays/supportsJSON/supportsDates/supportsBooleans to false).
export const oauthSchema=[
 `CREATE TABLE IF NOT EXISTS oauthClient (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL UNIQUE, clientSecret TEXT, clientDiscoveryId TEXT,
  disabled INTEGER, skipConsent INTEGER, enableEndSession INTEGER, subjectType TEXT,
  scopes TEXT, clientCredentialsScopes TEXT, userId TEXT REFERENCES auth_user(id),
  createdAt TEXT, updatedAt TEXT, name TEXT, uri TEXT, icon TEXT, contacts TEXT, tos TEXT, policy TEXT,
  softwareId TEXT, softwareVersion TEXT, softwareStatement TEXT, redirectUris TEXT NOT NULL,
  postLogoutRedirectUris TEXT, backchannelLogoutUri TEXT, backchannelLogoutSessionRequired INTEGER,
  tokenEndpointAuthMethod TEXT, applicationType TEXT, jwks TEXT, jwksUri TEXT, grantTypes TEXT,
  responseTypes TEXT, requirePKCE INTEGER, dpopBoundAccessTokens INTEGER, referenceId TEXT, metadata TEXT
 )`,
 "CREATE INDEX IF NOT EXISTS oauthClient_userId_idx ON oauthClient(userId)",
 `CREATE TABLE IF NOT EXISTS oauthResource (
  id TEXT PRIMARY KEY, identifier TEXT NOT NULL UNIQUE, name TEXT NOT NULL, accessTokenTtl INTEGER,
  refreshTokenTtl INTEGER, signingAlgorithm TEXT, signingKeyId TEXT, allowedScopes TEXT, customClaims TEXT,
  dpopBoundAccessTokensRequired INTEGER, disabled INTEGER, createdAt TEXT, updatedAt TEXT,
  policyVersion INTEGER, metadata TEXT
 )`,
 `CREATE TABLE IF NOT EXISTS oauthClientResource (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES oauthClient(clientId) ON DELETE CASCADE,
  resourceId TEXT NOT NULL REFERENCES oauthResource(identifier) ON DELETE CASCADE, metadata TEXT, createdAt TEXT
 )`,
 "CREATE INDEX IF NOT EXISTS oauthClientResource_clientId_idx ON oauthClientResource(clientId)",
 "CREATE INDEX IF NOT EXISTS oauthClientResource_resourceId_idx ON oauthClientResource(resourceId)",
 "CREATE UNIQUE INDEX IF NOT EXISTS oauthClientResource_clientId_resourceId_uidx ON oauthClientResource(clientId,resourceId)",
 `CREATE TABLE IF NOT EXISTS oauthRefreshToken (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, clientId TEXT NOT NULL REFERENCES oauthClient(clientId),
  sessionId TEXT REFERENCES auth_session(id) ON DELETE SET NULL, userId TEXT NOT NULL REFERENCES auth_user(id),
  referenceId TEXT, authorizationCodeId TEXT, resources TEXT, requestedUserInfoClaims TEXT,
  expiresAt TEXT, createdAt TEXT, revoked TEXT, rotatedAt TEXT, rotationReplayResponse TEXT,
  rotationReplayExpiresAt TEXT, authTime TEXT, confirmation TEXT, scopes TEXT NOT NULL
 )`,
 "CREATE INDEX IF NOT EXISTS oauthRefreshToken_clientId_idx ON oauthRefreshToken(clientId)",
 "CREATE INDEX IF NOT EXISTS oauthRefreshToken_sessionId_idx ON oauthRefreshToken(sessionId)",
 "CREATE INDEX IF NOT EXISTS oauthRefreshToken_userId_idx ON oauthRefreshToken(userId)",
 "CREATE INDEX IF NOT EXISTS oauthRefreshToken_authorizationCodeId_idx ON oauthRefreshToken(authorizationCodeId)",
 `CREATE TABLE IF NOT EXISTS oauthAccessToken (
  id TEXT PRIMARY KEY, token TEXT UNIQUE, clientId TEXT NOT NULL REFERENCES oauthClient(clientId),
  sessionId TEXT REFERENCES auth_session(id) ON DELETE SET NULL, userId TEXT REFERENCES auth_user(id),
  referenceId TEXT, authorizationCodeId TEXT, resources TEXT, requestedUserInfoClaims TEXT,
  refreshId TEXT REFERENCES oauthRefreshToken(id), expiresAt TEXT, createdAt TEXT, revoked TEXT,
  confirmation TEXT, scopes TEXT NOT NULL
 )`,
 "CREATE INDEX IF NOT EXISTS oauthAccessToken_clientId_idx ON oauthAccessToken(clientId)",
 "CREATE INDEX IF NOT EXISTS oauthAccessToken_sessionId_idx ON oauthAccessToken(sessionId)",
 "CREATE INDEX IF NOT EXISTS oauthAccessToken_userId_idx ON oauthAccessToken(userId)",
 "CREATE INDEX IF NOT EXISTS oauthAccessToken_authorizationCodeId_idx ON oauthAccessToken(authorizationCodeId)",
 "CREATE INDEX IF NOT EXISTS oauthAccessToken_refreshId_idx ON oauthAccessToken(refreshId)",
 `CREATE TABLE IF NOT EXISTS oauthConsent (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES oauthClient(clientId),
  userId TEXT REFERENCES auth_user(id), referenceId TEXT, resources TEXT,
  requestedUserInfoClaims TEXT, scopes TEXT NOT NULL, createdAt TEXT, updatedAt TEXT
 )`,
 "CREATE INDEX IF NOT EXISTS oauthConsent_clientId_idx ON oauthConsent(clientId)",
 "CREATE INDEX IF NOT EXISTS oauthConsent_userId_idx ON oauthConsent(userId)",
 "CREATE TABLE IF NOT EXISTS oauthClientAssertion (id TEXT PRIMARY KEY, expiresAt TEXT NOT NULL)",
 `CREATE TABLE IF NOT EXISTS jwks (
  id TEXT PRIMARY KEY, publicKey TEXT NOT NULL, privateKey TEXT NOT NULL, createdAt TEXT NOT NULL,
  expiresAt TEXT, alg TEXT, crv TEXT
 )`,
];
