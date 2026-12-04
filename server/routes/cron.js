import express from 'express';
import db from '../db.js';
import { processDueReminders } from '../services/reminderEngine.js';
import { syncAccountViaImap } from '../services/imapSync.js';

const router = express.Router();

function verifyCronAuth(req, res, next) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return next();

  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const querySecret = req.query.secret || '';

  if (bearer === secret || querySecret === secret) {
    return next();
  }
  return res.status(401).json({ ok: false, error: 'Unauthorized cron trigger' });
}

// GET /api/cron/reminders — triggered by Vercel Cron or external cron (e.g. cron-job.org every 5m)
router.get('/reminders', verifyCronAuth, async (_req, res, next) => {
  try {
    const result = await processDueReminders();
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// GET /api/cron/imap-sync — syncs all IMAP-enabled Rover accounts
router.get('/imap-sync', verifyCronAuth, async (_req, res, next) => {
  try {
    const accounts = await db.all('SELECT id, name, account_key FROM rover_accounts WHERE imap_enabled = 1');
    const results = [];
    for (const acc of accounts) {
      try {
        const r = await syncAccountViaImap(acc.id);
        results.push({ account_key: acc.account_key, name: acc.name, ok: true, message: r.message });
      } catch (err) {
        results.push({ account_key: acc.account_key, name: acc.name, ok: false, error: err.message });
      }
    }
    res.json({ ok: true, syncedAccounts: results.length, results });
  } catch (err) {
    next(err);
  }
});

export default router;
