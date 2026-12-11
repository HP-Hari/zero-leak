import 'dotenv/config';
import { createApp } from './app.js';
import { openDb } from './db.js';

const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? './zeroleak.db';

const db = openDb(DB_PATH);
createApp(db).listen(PORT, () => {
  console.log(`Zero Leak API listening on http://localhost:${PORT}/api (db: ${DB_PATH})`);
});
