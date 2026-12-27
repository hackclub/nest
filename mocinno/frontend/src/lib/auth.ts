import { resolve } from '$app/paths';
import type { RouterOutput } from './trpc';

export type AuthSession = NonNullable<RouterOutput['auth']['getSession']>;
export type Session = AuthSession['session'];
export type User = AuthSession['user'];

// Signed in users get sent to the dashboard, unless they're redeeming an invite
export const signInHref = (invite: string | null) =>
	resolve('/auth/login') + (invite ? `?invite=${encodeURIComponent(invite)}` : '');
