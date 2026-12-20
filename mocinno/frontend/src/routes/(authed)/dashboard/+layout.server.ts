import type { LayoutServerLoad } from './$types';
import { setFlash } from 'sveltekit-flash-message/server';

export const load: LayoutServerLoad = async ({ parent, cookies }) => {
	const { container } = await parent();

	if (container?.suspended) {
		setFlash(
			{
				type: 'error',
				message:
					container.suspensionReason === 'never_shipped'
						? "Your container is suspended since you haven't shipped a project to Hack Club. Check your email for details."
						: 'Your container is suspended, you will be unable to perform any actions while the suspension is active.'
			},
			cookies
		);
	}
};
