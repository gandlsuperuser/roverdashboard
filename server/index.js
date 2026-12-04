import cron from 'node-cron';
import app from './app.js';
import db, { initDatabase } from './db.js';
import { startReminderScheduler } from './services/reminderEngine.js';
import { syncAccountViaImap } from './services/imapSync.js';

const PORT = Number(process.env.PORT || 3456);

await initDatabase();

app.listen(PORT, () => {
  console.log(`Rover Dashboard API listening on http://localhost:${PORT}`);
  startReminderScheduler().catch((err) => {
    console.error('[ReminderEngine] Startup error:', err.message);
  });

  // Auto-sync IMAP accounts every 15 minutes when running locally
  cron.schedule('*/15 * * * *', async () => {
    const enabledAccounts = await db.all('SELECT id, name FROM rover_accounts WHERE imap_enabled = 1');
    for (const acc of enabledAccounts) {
      try {
        const res = await syncAccountViaImap(acc.id);
        console.log(`[IMAP AutoSync] ${acc.name}: ${res.message}`);
      } catch (err) {
        console.error(`[IMAP AutoSync] ${acc.name} failed:`, err.message);
      }
    }
  });
});
