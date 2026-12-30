import { join } from 'node:path';
import { sql } from 'bun';
import { drizzle } from 'drizzle-orm/bun-sql';
import { migrate } from 'drizzle-orm/bun-sql/migrator';
import { relations } from './relations';
import * as schema from './schema';

export const db = drizzle({ client: sql, relations: { ...relations, ...schema.authRelations } });

// if you need to regenerate auth schema you'll have to comment this out - Laura
await migrate(db, { migrationsFolder: join(import.meta.dir, '../../drizzle') });

export { schema };
