import type { LayoutServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';

import trpc from '#lib/server/trpc.js';

const VIEWER_PATHS = ['/admin', '/admin/unified', '/admin/engagement'];
const REVIEWER_PATHS = ['/admin/applications'];

export const load: LayoutServerLoad = async ({ url, parent }) => {
	const { admin, viewer, reviewer } = await parent();

	if (admin) return;

	const allowed = [...(viewer ? VIEWER_PATHS : []), ...(reviewer ? REVIEWER_PATHS : [])];

	if (allowed.length === 0) {
		redirect(303, '/dashboard');
	}

	if (!allowed.includes(url.pathname.replace(/\/$/, ''))) {
		redirect(303, allowed[0]);
	}
};
