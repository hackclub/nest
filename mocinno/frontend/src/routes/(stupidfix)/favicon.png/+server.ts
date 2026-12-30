import favicon from '#lib/assets/favicon.png';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ fetch }) => {
	return fetch(favicon);
};
