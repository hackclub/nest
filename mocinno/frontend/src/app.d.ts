import type { Session, User } from '#lib/auth.js';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces

type Flash = { type: 'success' | 'error'; message: string };

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			session: Session | null;
			user: User | null;
		}
		interface PageData {
			flash?: Flash | Flash[];
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
