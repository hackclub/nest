import { base } from '@/modules/orpc';
import backups from './backups';
import container from './container';
import domains from './domains';
import sshKeys from './ssh-keys';
import stats from './stats';

// Served by both /api/public and /api/mcp. Everything here is a public api route,
// but only procedures with mcp.tool meta are also available over mcp
const router = base.router({
	stats,
	container,
	backups,
	domains,
	sshKeys
});

export default router;
