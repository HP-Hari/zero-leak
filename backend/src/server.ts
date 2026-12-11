import 'dotenv/config';
import { createApp } from './app.ts';

const PORT = Number(process.env.PORT ?? 4000);
const DATA_DIR = process.env.DATA_DIR ?? './data';

createApp(DATA_DIR).listen(PORT, () => console.log(`Zero Leak Lab API on http://localhost:${PORT}/api (data: ${DATA_DIR})`));
