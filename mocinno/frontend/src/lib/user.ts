import { createContext } from 'svelte';
import type { AuthSession } from './auth';
import type { RouterOutput } from './trpc';

export const [getUserContext, setUserContext] = createContext<() => AuthSession>();

export const [getContainerContext, setContainerContext] =
	createContext<() => RouterOutput['user']['container']>();
