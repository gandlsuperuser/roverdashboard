import express from 'express';
import db, { formatDateLocal } from '../db.js';
import { parseRoverEmail } from '../services/emailParser.js';
import { upsertBooking, computeStayDayInfo } from '../services/bookingService.js';

const router = express.Router();

async function resolveAccountByAuth(req, explicitAccountKey = null) {
  const apiKey = req.headers['x-api-key'] || req.query.api_key || req.body?.api_key;
  if (apiKey) {
    const account = await db.get('SELECT * FROM rover_accounts WHERE api_key = ?', [apiKey]);
    if (!account) return { error: '无效的 API Key (X-API-Key)' };
    if (explicitAccountKey && account.account_key !== explicitAccountKey) {
      return { error: 'API Key 与目标账号不匹配' };
    }
    return { account };
  }
  return { error: '缺少认证信息：请在 Header 中传入 X-API-Key 或在查询参数中传入 api_key' };
}

router.post('/email-webhook', async (req, res, next) => {
  try {
    const { account, error } = await resolveAccountByAuth(req, req.body?.account_key);
    if (error) return res.status(401).json({ ok: false, error });

    const { subject = '', text = '', html = '', from = 'notifications@rover.com', message_id = '', date } = req.body || {};
    if (!subject && !text && !html) {
      return res.status(400).json({ ok: false, error: '请提供邮件内容 (subject / text / html)' });
    }

    const parsed = parseRoverEmail({ subject, text, html, from, messageId: message_id, date });
    if (!parsed.start_date) {
      return res.status(422).json({
        ok: false,
        error: '无法从该邮件中解析出入住日期 (start_date)',
        parsed,
      });
    }

    const result = await upsertBooking(account.id, {
      ...parsed,
      source: 'email_webhook',
    });

    await db.run(
      `UPDATE rover_accounts
       SET last_sync_at = datetime('now'), last_sync_status = 'success', last_sync_message = ?
       WHERE id = ?`,
      [`邮件 Webhook 写入：${parsed.dog_name} (${parsed.start_date} ~ ${parsed.end_date})`, account.id]
    );

    res.json({
      ok: true,
      account_key: account.account_key,
      action: result.action,
      booking: result.booking,
      parsed_confidence: parsed.parse_confidence,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:accountKey/bookings', async (req, res, next) => {
  try {
    const { account, error } = await resolveAccountByAuth(req, req.params.accountKey);
    if (error) return res.status(401).json({ ok: false, error });

    const payload = Array.isArray(req.body?.bookings)
      ? req.body.bookings
      : Array.isArray(req.body)
        ? req.body
        : [req.body];

    const results = [];
    for (const item of payload) {
      if (!item?.dog_name || !item?.start_date) {
        results.push({ ok: false, error: 'Missing required fields: dog_name, start_date', item });
        continue;
      }
      const r = await upsertBooking(account.id, {
        ...item,
        end_date: item.end_date || item.start_date,
        source: 'api',
      });
      results.push({ ok: true, action: r.action, booking_id: r.booking.id, external_id: r.booking.external_id });
    }

    await db.run(
      `UPDATE rover_accounts
       SET last_sync_at = datetime('now'), last_sync_status = 'success', last_sync_message = ?
       WHERE id = ?`,
      [`API 推送同步 ${results.filter((r) => r.ok).length} 条订单`, account.id]
    );

    res.json({
      ok: true,
      account_key: account.account_key,
      processed: results.length,
      results,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/parse-email-preview', async (req, res, next) => {
  try {
    const { subject = '', text = '', html = '', from = 'notifications@rover.com', account_id, commit = false } = req.body || {};
    const parsed = parseRoverEmail({ subject, text, html, from });

    if (commit) {
      if (!account_id) return res.status(400).json({ ok: false, error: '请选择要导入的 Rover 账号' });
      if (!parsed.start_date) {
        return res.status(422).json({ ok: false, error: '未能识别到入住日期，请补充日期后再导入', parsed });
      }
      const result = await upsertBooking(Number(account_id), {
        ...parsed,
        source: 'email_webhook',
      });
      return res.json({ ok: true, committed: true, action: result.action, booking: result.booking, parsed });
    }

    res.json({ ok: true, committed: false, parsed });
  } catch (err) {
    next(err);
  }
});

router.get('/calendar-summary', async (req, res, next) => {
  try {
    const dateStr = req.query.date || formatDateLocal(new Date());
    const rows = await db.all(
      `SELECT b.*, a.name as account_name, a.account_key
       FROM bookings b
       JOIN rover_accounts a ON a.id = b.account_id
       WHERE b.status != 'cancelled' AND b.start_date <= ? AND b.end_date >= ?
       ORDER BY b.start_date ASC, b.start_time ASC`,
      [dateStr, dateStr]
    );

    const dogs = rows.map((b) => {
      const stay = computeStayDayInfo(b.start_date, b.end_date, dateStr);
      return {
        booking_id: b.id,
        account_key: b.account_key,
        account_name: b.account_name,
        dog_name: b.dog_name,
        owner_name: b.owner_name,
        service_type: b.service_type,
        day_number: stay.dayNumber,
        total_days: stay.totalDays,
        day_label: stay.dayLabel,
        is_dropoff_today: stay.isDropoffDay,
        is_pickup_today: stay.isPickupDay,
        start_date: b.start_date,
        start_time: b.start_time,
        end_date: b.end_date,
        end_time: b.end_time,
      };
    });

    res.json({ date: dateStr, count: dogs.length, dogs });
  } catch (err) {
    next(err);
  }
});

export default router;
