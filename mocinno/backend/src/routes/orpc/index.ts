import { openapi } from '@orpc/openapi';
import { os } from '@orpc/server';
import { base } from '@/modules/orpc';
import backups from './backups';
import container from './container';
import domains from './domains';
import internal from './internal';
import sshKeys from './ssh-keys';
import stats from './stats';

// Also used by /api/mcp and the docs. Everything here is a public api route,
// but only procedures with mcp.tool meta are also available over mcp
export const publicRouter = base.meta(openapi.prefix('/public')).router({
	stats,
	container,
	backups,
	domains,
	sshKeys
});

// Served by the default handler in routes/index.ts
const router = os.router({ ...publicRouter, internal });

export default router;
