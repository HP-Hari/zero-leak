// Entry for the Vercel serverless function: the same Express app, storing data in /tmp
// (the only writable place on Vercel). Bundled by `npm run build:api` into backend/vercel-app.cjs.
import { createApp } from '../backend/src/app.ts';

export default createApp(process.env.DATA_DIR ?? '/tmp/zeroleak-data');
