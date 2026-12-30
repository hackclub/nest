import { fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import trpc from '#lib/server/trpc.js';
import type { Actions, PageServerLoad } from './$types.js';
import { formSchema } from './schema';

export const load: PageServerLoad = async ({ parent }) => {
	const { container } = await parent();

	const application = await trpc.application.getApplication.query();

	if (application && application.status === 'approved' && container) {
		redirect(303, '/dashboard');
	}

	const templates = await trpc.application.getTemplates.query();

	return {
		form: await superValidate({ template: templates[0] }, zod4(formSchema), { errors: false }),
		eligible: await trpc.application.checkEligible.query(),
		templates,
		application
	};
};

export const actions: Actions = {
	default: async (event) => {
		const form = await superValidate(event, zod4(formSchema));
		if (!form.valid) {
			return fail(400, {
				form
			});
		}

		try {
			const updateResult = await trpc.application.submitApplication.mutate({
				username: form.data.username,
				sshKey: form.data.sshKey,
				reason: form.data.reason,
				template: form.data.template
			});

			if (!updateResult.success) {
				return setError(form, updateResult.message || 'Failed to submit application.');
			}
			return message(form, updateResult.message);
		} catch (err) {
			console.error('Error submitting application:', err);
			return fail(500, {
				form,
				message: 'An error occurred while submitting application.'
			});
		}
	}
};
