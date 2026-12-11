import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { DB } from './db.js';
import { createRouter } from './routes.js';

export function createApp(db: DB) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', createRouter(db));

  // Central error handler: malformed JSON → 400, anything else → 500. Never crashes the process.
  app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
