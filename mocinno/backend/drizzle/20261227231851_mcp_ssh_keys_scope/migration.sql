-- Same as mcp_client_scopes, for the scope of the new ssh-keys-info tool.
-- This only allows mcp clients to ask, users still have to approve the new scope.
UPDATE "oauth_client" AS c
SET "scopes" = array_append(c."scopes", 'ssh-keys:read')
WHERE c."scopes" IS NOT NULL -- null already means every scope
	AND 'ssh-keys:read' <> ALL (c."scopes")
	AND EXISTS (
		SELECT 1
		FROM "oauth_client_resource" AS r
		WHERE r."client_id" = c."client_id"
			AND r."resource_id" LIKE '%/api/mcp'
	);
