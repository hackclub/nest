-- Mcp tools now need scopes that didn't exist when current clients registered, and
-- better-auth only lets a client request the scopes saved at registration.
-- This only allows them to ask, users still have to approve the new scopes.
UPDATE "oauth_client" AS c
SET "scopes" = c."scopes" || ARRAY(
	SELECT s
	FROM unnest(ARRAY['containers:read', 'containers:write', 'backup:read', 'domains:read', 'domains:write']) AS s
	WHERE s <> ALL (c."scopes")
)
WHERE c."scopes" IS NOT NULL -- null already means every scope
	AND EXISTS (
		SELECT 1
		FROM "oauth_client_resource" AS r
		WHERE r."client_id" = c."client_id"
			AND r."resource_id" LIKE '%/api/mcp'
	);
