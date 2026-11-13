import { runMigrations } from '../database/migrate.js';
import { closeDatabase } from '../database/connection.js';

const result = runMigrations();
console.log(`Database: ${result.dbPath}`);
console.log(`Applied: ${result.applied.length ? result.applied.join(', ') : '(none)'}`);
console.log(`Skipped: ${result.skipped.length ? result.skipped.join(', ') : '(none)'}`);
closeDatabase();
