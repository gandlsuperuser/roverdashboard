import express from 'express';
import db, { formatDateLocal } from '../db.js';
import { computeStayDayInfo, upsertBooking, syncAutoRemindersForBooking } from '../services/bookingService.js';

const router = express.Router();

function eachDateBetween(startStr, endStr) {
  const dates = [];
  const cur = new Date(`${startStr}T00:00:00`);
  const end = new Date(`${endStr}T00:00:00`);
  while (cur <= end) {
    dates.push(formatDateLocal(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

router.get('/', async (req, res, next) => {
  try {
    const { account_id, status, search } = req.query;
    const clauses = [];
    const params = [];

    if (account_id && account_id !== 'all') {
      clauses.push('b.account_id = ?');
      params.push(Number(account_id));
    }
    if (status && status !== 'all') {
      clauses.push('b.status = ?');
      params.push(status);
    }
    if (search && search.trim()) {
      clauses.push('(b.dog_name LIKE ? OR b.owner_name LIKE ? OR b.dog_breed LIKE ? OR b.external_id LIKE ?)');
      const q = `%${search.trim()}%`;
      params.push(q, q, q, q);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const todayStr = formatDateLocal(new Date());

    const rows = await db.all(
      `SELECT b.*, a.name as account_name, a.color as account_color, a.account_key
       FROM bookings b
       JOIN rover_accounts a ON a.id = b.account_id
       ${where}
       ORDER BY b.start_date ASC, b.start_time ASC`,
      params
    );

    const bookings = rows.map((b) => ({
      ...b,
      today_stay: computeStayDayInfo(b.start_date, b.end_date, todayStr),
    }));

    res.json({ bookings, today: todayStr });
  } catch (err) {
    next(err);
  }
});

router.get('/summary', async (req, res, next) => {
  try {
    const todayStr = req.query.date || formatDateLocal(new Date());
    const tomorrow = new Date(`${todayStr}T00:00:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = formatDateLocal(tomorrow);

    const activeRows = await db.all(
      `SELECT b.*, a.name as account_name, a.color as account_color, a.account_key
       FROM bookings b
       JOIN rover_accounts a ON a.id = b.account_id
       WHERE b.status != 'cancelled'
         AND b.start_date <= ? AND b.end_date >= ?
       ORDER BY b.start_date ASC, b.start_time ASC`,
      [todayStr, todayStr]
    );

    const todayDogs = activeRows.map((b) => ({
      ...b,
      stay: computeStayDayInfo(b.start_date, b.end_date, todayStr),
    }));

    const arrivingToday = todayDogs.filter((b) => b.stay.isDropoffDay);
    const leavingToday = todayDogs.filter((b) => b.stay.isPickupDay);

    const arrivingTomorrow = await db.all(
      `SELECT b.*, a.name as account_name, a.color as account_color
       FROM bookings b
       JOIN rover_accounts a ON a.id = b.account_id
       WHERE b.status != 'cancelled' AND b.start_date = ?
       ORDER BY b.start_time ASC`,
      [tomorrowStr]
    );

    const upcomingReminders = await db.all(
      `SELECT r.*, b.dog_name, a.name as account_name, a.color as account_color
       FROM reminders r
       LEFT JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN rover_accounts a ON a.id = r.account_id
       WHERE r.status = 'pending'
       ORDER BY r.remind_at ASC
       LIMIT 8`
    );

    const pendingRow = await db.get("SELECT COUNT(*) as c FROM reminders WHERE status = 'pending'");
    const monthPrefix = todayStr.slice(0, 7);
    const revRow = await db.get(
      `SELECT COALESCE(SUM(total_price), 0) as total
       FROM bookings
       WHERE status != 'cancelled' AND start_date LIKE ?`,
      [`${monthPrefix}%`]
    );

    res.json({
      date: todayStr,
      stats: {
        inHouseCount: todayDogs.length,
        arrivingTodayCount: arrivingToday.length,
        leavingTodayCount: leavingToday.length,
        arrivingTomorrowCount: arrivingTomorrow.length,
        pendingRemindersCount: pendingRow?.c ?? 0,
        monthRevenue: revRow?.total ?? 0,
      },
      todayDogs,
      arrivingToday,
      leavingToday,
      arrivingTomorrow,
      upcomingReminders,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/calendar', async (req, res, next) => {
  try {
    const today = new Date();
    const defaultStart = formatDateLocal(new Date(today.getFullYear(), today.getMonth(), 1));
    const defaultEnd = formatDateLocal(new Date(today.getFullYear(), today.getMonth() + 1, 0));

    const start = req.query.start || defaultStart;
    const end = req.query.end || defaultEnd;
    const accountId = req.query.account_id;

    const params = [end, start];
    let accountClause = '';
    if (accountId && accountId !== 'all') {
      accountClause = 'AND b.account_id = ?';
      params.push(Number(accountId));
    }

    const rows = await db.all(
      `SELECT b.*, a.name as account_name, a.color as account_color, a.account_key
       FROM bookings b
       JOIN rover_accounts a ON a.id = b.account_id
       WHERE b.status != 'cancelled'
         AND b.start_date <= ?
         AND b.end_date >= ?
         ${accountClause}
       ORDER BY b.start_date ASC, b.start_time ASC`,
      params
    );

    const days = {};
    for (const d of eachDateBetween(start, end)) {
      days[d] = [];
    }

    for (const b of rows) {
      const overlapStart = b.start_date > start ? b.start_date : start;
      const overlapEnd = b.end_date < end ? b.end_date : end;
      for (const d of eachDateBetween(overlapStart, overlapEnd)) {
        if (!days[d]) days[d] = [];
        const stay = computeStayDayInfo(b.start_date, b.end_date, d);
        days[d].push({
          booking_id: b.id,
          account_id: b.account_id,
          account_name: b.account_name,
          account_color: b.account_color,
          dog_name: b.dog_name,
          dog_breed: b.dog_breed,
          owner_name: b.owner_name,
          service_type: b.service_type,
          status: b.status,
          start_date: b.start_date,
          start_time: b.start_time,
          end_date: b.end_date,
          end_time: b.end_time,
          total_price: b.total_price,
          feeding_notes: b.feeding_notes,
          medication_notes: b.medication_notes,
          special_notes: b.special_notes,
          needs_pickup: Boolean(b.needs_pickup),
          ...stay,
        });
      }
    }

    res.json({ start, end, days, bookings: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { account_id, dog_name, start_date, end_date } = req.body;
    if (!account_id || !dog_name || !start_date) {
      return res.status(400).json({ error: '请填写所属账号、狗狗名字和入住日期' });
    }
    const result = await upsertBooking(Number(account_id), {
      ...req.body,
      end_date: end_date || start_date,
      source: req.body.source || 'manual',
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Booking not found' });

    const fields = [
      'account_id', 'dog_name', 'dog_breed', 'dog_age', 'dog_weight',
      'owner_name', 'owner_phone', 'service_type', 'status',
      'start_date', 'start_time', 'end_date', 'end_time',
      'total_price', 'currency', 'feeding_notes', 'medication_notes', 'special_notes', 'needs_pickup',
    ];

    const updates = {};
    for (const f of fields) {
      updates[f] = req.body[f] !== undefined ? req.body[f] : existing[f];
    }

    await db.run(
      `UPDATE bookings SET
        account_id = ?, dog_name = ?, dog_breed = ?, dog_age = ?, dog_weight = ?,
        owner_name = ?, owner_phone = ?, service_type = ?, status = ?,
        start_date = ?, start_time = ?, end_date = ?, end_time = ?,
        total_price = ?, currency = ?, feeding_notes = ?, medication_notes = ?, special_notes = ?,
        needs_pickup = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        Number(updates.account_id), updates.dog_name, updates.dog_breed, updates.dog_age, updates.dog_weight,
        updates.owner_name, updates.owner_phone, updates.service_type, updates.status,
        updates.start_date, updates.start_time, updates.end_date, updates.end_time,
        Number(updates.total_price || 0), updates.currency,
        updates.feeding_notes, updates.medication_notes, updates.special_notes,
        updates.needs_pickup ? 1 : 0,
        existing.id,
      ]
    );

    await syncAutoRemindersForBooking(existing.id);
    const updated = await db.get('SELECT * FROM bookings WHERE id = ?', [existing.id]);
    res.json({ booking: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/demo/clear', async (_req, res, next) => {
  try {
    const info = await db.run("DELETE FROM bookings WHERE external_id LIKE 'DEMO-%'");
    res.json({ ok: true, deleted: info.changes });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const info = await db.run('DELETE FROM bookings WHERE id = ?', [req.params.id]);
    if (info.changes === 0) return res.status(404).json({ error: 'Booking not found' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
