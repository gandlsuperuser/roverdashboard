import express from 'express';
import db from '../db.js';
import { sendToChannel, dispatchToAllEnabledChannels } from '../services/webhookNotifier.js';
import { buildDailyDigest, triggerDailyDigest, rebuildAllAutoReminders } from '../services/reminderEngine.js';

const router = express.Router();

// --- Notification Channels ---
router.get('/channels', async (_req, res, next) => {
  try {
    const rows = await db.all('SELECT * FROM notification_channels ORDER BY id ASC');
    const channels = rows.map((r) => ({
      ...r,
      config: JSON.parse(r.config_json || '{}'),
    }));
    res.json({ channels });
  } catch (err) {
    next(err);
  }
});

router.post('/channels', async (req, res, next) => {
  try {
    const { name, type, enabled = true, config = {} } = req.body;
    if (!name || !type) return res.status(400).json({ error: '请填写渠道名称和类型' });

    const info = await db.run(
      `INSERT INTO notification_channels (name, type, enabled, config_json) VALUES (?, ?, ?, ?)`,
      [name, type, enabled ? 1 : 0, JSON.stringify(config)]
    );

    const created = await db.get('SELECT * FROM notification_channels WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json({ channel: { ...created, config: JSON.parse(created.config_json || '{}') } });
  } catch (err) {
    next(err);
  }
});

router.put('/channels/:id', async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM notification_channels WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Channel not found' });

    const name = req.body.name ?? existing.name;
    const type = req.body.type ?? existing.type;
    const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : existing.enabled;
    const configJson = req.body.config !== undefined ? JSON.stringify(req.body.config) : existing.config_json;

    await db.run(
      `UPDATE notification_channels SET name = ?, type = ?, enabled = ?, config_json = ? WHERE id = ?`,
      [name, type, enabled, configJson, existing.id]
    );

    const updated = await db.get('SELECT * FROM notification_channels WHERE id = ?', [existing.id]);
    res.json({ channel: { ...updated, config: JSON.parse(updated.config_json || '{}') } });
  } catch (err) {
    next(err);
  }
});

router.delete('/channels/:id', async (req, res, next) => {
  try {
    await db.run('DELETE FROM notification_channels WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/channels/:id/test', async (req, res, next) => {
  try {
    const channel = await db.get('SELECT * FROM notification_channels WHERE id = ?', [req.params.id]);
    if (!channel) return res.status(404).json({ error: 'Channel not found' });

    const digest = await buildDailyDigest();
    const title = '🔔 Rover Dashboard 测试推送';
    const message = `通道「${channel.name}」连接成功！\n当前在店狗狗：${digest.totalCount} 只（今日入住 ${digest.arrivingCount} 只 / 离店 ${digest.leavingCount} 只）。`;

    const result = await sendToChannel(channel, {
      title,
      message,
      metadata: { type: 'test_ping' },
    });

    await db.run(
      `UPDATE notification_channels SET last_test_at = datetime('now'), last_test_status = ? WHERE id = ?`,
      [result.ok ? 'success' : 'failed', channel.id]
    );

    await db.run(
      `INSERT INTO notification_logs (reminder_id, channel_id, channel_name, channel_type, title, message, status, response_text)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)`,
      [channel.id, channel.name, channel.type, title, message, result.ok ? 'success' : 'failed', result.responseText]
    );

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// --- Reminder Settings ---
router.get('/settings', async (_req, res, next) => {
  try {
    const row = await db.get('SELECT * FROM reminder_settings WHERE id = 1');
    res.json({
      settings: {
        dropoff_lead_minutes: JSON.parse(row?.dropoff_lead_minutes_json || '[1440, 120, 30]'),
        pickup_lead_minutes: JSON.parse(row?.pickup_lead_minutes_json || '[120, 30]'),
        daily_digest_enabled: Boolean(row?.daily_digest_enabled),
        daily_digest_time: row?.daily_digest_time || '08:00',
        last_digest_date: row?.last_digest_date,
        timezone: row?.timezone || 'America/Chicago',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const {
      dropoff_lead_minutes = [1440, 120, 30],
      pickup_lead_minutes = [120, 30],
      daily_digest_enabled = true,
      daily_digest_time = '08:00',
      timezone = 'America/Chicago',
    } = req.body;

    await db.run(
      `UPDATE reminder_settings SET
        dropoff_lead_minutes_json = ?,
        pickup_lead_minutes_json = ?,
        daily_digest_enabled = ?,
        daily_digest_time = ?,
        timezone = ?
       WHERE id = 1`,
      [
        JSON.stringify(dropoff_lead_minutes),
        JSON.stringify(pickup_lead_minutes),
        daily_digest_enabled ? 1 : 0,
        daily_digest_time,
        timezone,
      ]
    );

    await rebuildAllAutoReminders();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- Reminders List & Actions ---
router.get('/', async (req, res, next) => {
  try {
    const { status } = req.query;
    const where = status && status !== 'all' ? 'WHERE r.status = ?' : '';
    const params = status && status !== 'all' ? [status] : [];

    const reminders = await db.all(
      `SELECT r.*, b.dog_name, a.name as account_name, a.color as account_color
       FROM reminders r
       LEFT JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN rover_accounts a ON a.id = r.account_id
       ${where}
       ORDER BY
         CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
         r.remind_at ASC
       LIMIT 100`,
      params
    );

    res.json({ reminders });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { booking_id = null, account_id = null, type = 'care', title, message, remind_at } = req.body;
    if (!title || !remind_at) {
      return res.status(400).json({ error: '请填写提醒标题和提醒时间' });
    }

    let resolvedAccountId = account_id;
    if (!resolvedAccountId && booking_id) {
      const b = await db.get('SELECT account_id FROM bookings WHERE id = ?', [booking_id]);
      if (b) resolvedAccountId = b.account_id;
    }

    const info = await db.run(
      `INSERT INTO reminders (booking_id, account_id, type, title, message, remind_at, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [booking_id, resolvedAccountId, type, title, message || title, new Date(remind_at).toISOString()]
    );

    const created = await db.get('SELECT * FROM reminders WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json({ reminder: created });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/send-now', async (req, res, next) => {
  try {
    const rem = await db.get('SELECT * FROM reminders WHERE id = ?', [req.params.id]);
    if (!rem) return res.status(404).json({ error: 'Reminder not found' });

    const result = await dispatchToAllEnabledChannels({
      reminderId: rem.id,
      title: rem.title,
      message: rem.message,
      metadata: { type: rem.type, bookingId: rem.booking_id, manual: true },
    });

    const newStatus = result.inAppOnly || result.sentCount > 0 ? 'sent' : 'failed';
    await db.run("UPDATE reminders SET status = ?, sent_at = datetime('now') WHERE id = ?", [newStatus, rem.id]);
    res.json({ ok: true, status: newStatus, result });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/dismiss', async (req, res, next) => {
  try {
    await db.run("UPDATE reminders SET status = 'dismissed' WHERE id = ?", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.run('DELETE FROM reminders WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- Daily Digest ---
router.get('/digest/preview', async (req, res, next) => {
  try {
    res.json(await buildDailyDigest(req.query.date));
  } catch (err) {
    next(err);
  }
});

router.post('/digest/send-now', async (req, res, next) => {
  try {
    const result = await triggerDailyDigest(req.body?.date);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// --- Delivery Logs ---
router.get('/logs', async (_req, res, next) => {
  try {
    const logs = await db.all('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 50');
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
