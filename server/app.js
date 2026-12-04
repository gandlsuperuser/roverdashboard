import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { initDatabase, isPostgres } from './db.js';
import accountsRouter from './routes/accounts.js';
import bookingsRouter from './routes/bookings.js';
import integrationsRouter from './routes/integrations.js';
import remindersRouter from './routes/reminders.js';
import cronRouter from './routes/cron.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Ensure database schema & seed are initialized on cold start (critical for Vercel Serverless)
app.use('/api', async (_req, _res, next) => {
  try {
    await initDatabase();
    next();
  } catch (err) {
    next(err);
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'rover-dashboard',
    runtime: process.env.VERCEL ? 'vercel-serverless' : 'local-node',
    database: isPostgres ? 'neon-postgres' : (process.env.DATABASE_URL ? 'libsql' : 'local-sqlite'),
    time: new Date().toISOString(),
  });
});

app.use('/api/accounts', accountsRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/integrations', integrationsRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/cron', cronRouter);

// Serve built frontend when running locally (on Vercel, static assets are served by Vercel CDN)
if (!process.env.VERCEL) {
  const clientDist = path.resolve(__dirname, '../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }
}

// Global JSON error handler
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(500).json({ ok: false, error: err.message || 'Internal Server Error' });
});

export default app;
