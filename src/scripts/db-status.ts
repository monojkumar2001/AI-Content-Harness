import { closeDatabase } from '../database/connection.js';
import { printMigrationStatus } from '../database/migrate.js';

printMigrationStatus();
closeDatabase();
