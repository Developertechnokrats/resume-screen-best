import { Sequelize } from 'sequelize';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Store database.sqlite in the root of the backend directory
const dbPath = path.resolve(__dirname, '../../../database.sqlite');

console.log(`Initializing SQLite database at: ${dbPath}`);

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: dbPath,
  logging: false, // Set to console.log to see SQL queries in dev
});

export default sequelize;
