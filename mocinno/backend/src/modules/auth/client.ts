import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { createAuthClient } from 'better-auth/client';
import { auth } from '@/modules/auth';
export const serverClient = createAuthClient({
	plugins: [oauthProviderResourceClient(auth)]
});
