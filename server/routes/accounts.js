import express from 'express';
import db, { generateApiKey } from '../db.js';
import { testImapConnection, syncAccountViaImap, inspectAccountImap } from '../services/imapSync.js';

const router = express.Router();

function sanitizeAccount(row) {
  if (!row) return null;
  const { imap_password, ...rest } = row;
  return {
    ...rest,
    has_imap_password: Boolean(imap_password && imap_password.length > 0),
  };
}

router.get('/', async (_req, res, next) => {
  try {
    const accounts = await db.all(`
      SELECT a.*,
        (SELECT COUNT(*) FROM bookings b WHERE b.account_id = a.id AND b.status != 'cancelled') as booking_count
      FROM rover_accounts a
      ORDER BY a.id ASC
    `);
    res.json({ accounts: accounts.map(sanitizeAccount) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res) => {
  const { name, email = '', color = '#10b981', account_key } = req.body;
  if (!name) return res.status(400).json({ error: '请填写账号名称' });
  const key = account_key || `rover-${Date.now().toString(36)}`;
  try {
    const info = await db.run(
      `INSERT INTO rover_accounts (account_key, name, email, color, api_key) VALUES (?, ?, ?, ?, ?)`,
      [key, name, email, color, generateApiKey()]
    );
    const created = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json({ account: sanitizeAccount(created) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Account not found' });

    const {
      name = existing.name,
      email = existing.email,
      color = existing.color,
      imap_enabled = existing.imap_enabled,
      imap_host = existing.imap_host,
      imap_port = existing.imap_port,
      imap_secure = existing.imap_secure,
      imap_user = existing.imap_user,
      imap_password,
      imap_mailbox = existing.imap_mailbox,
    } = req.body;

    const finalPassword =
      imap_password !== undefined && imap_password !== '' ? imap_password : existing.imap_password;

    await db.run(
      `UPDATE rover_accounts SET
        name = ?, email = ?, color = ?,
        imap_enabled = ?, imap_host = ?, imap_port = ?, imap_secure = ?,
        imap_user = ?, imap_password = ?, imap_mailbox = ?
       WHERE id = ?`,
      [
        name,
        email,
        color,
        imap_enabled ? 1 : 0,
        imap_host,
        Number(imap_port || 993),
        imap_secure ? 1 : 0,
        imap_user,
        finalPassword,
        imap_mailbox || 'INBOX',
        existing.id,
      ]
    );

    const updated = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [existing.id]);
    res.json({ account: sanitizeAccount(updated) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/rotate-key', async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Account not found' });
    const newKey = generateApiKey();
    await db.run('UPDATE rover_accounts SET api_key = ? WHERE id = ?', [newKey, existing.id]);
    const updated = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [existing.id]);
    res.json({ account: sanitizeAccount(updated) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/test-imap', async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Account not found' });

    const config = {
      imap_host: req.body.imap_host || existing.imap_host,
      imap_port: req.body.imap_port || existing.imap_port,
      imap_secure: req.body.imap_secure ?? existing.imap_secure,
      imap_user: req.body.imap_user || existing.imap_user,
      imap_password: req.body.imap_password || existing.imap_password,
      imap_mailbox: req.body.imap_mailbox || existing.imap_mailbox,
    };

    const result = await testImapConnection(config);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/sync-imap', async (req, res) => {
  try {
    const result = await syncAccountViaImap(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.post('/:id/debug-imap', async (req, res) => {
  try {
    const result = await inspectAccountImap(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

export default router;
