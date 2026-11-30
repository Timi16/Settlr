import { loadEnv } from './config/env.js';
import { migrate } from './database/migrate.js';

const applied = await migrate(loadEnv().DATABASE_URL);
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date.');
