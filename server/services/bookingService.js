import crypto from 'node:crypto';
import db from '../db.js';

export function computeStayDayInfo(startDate, endDate, targetDate) {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const target = new Date(`${targetDate}T00:00:00`);
  const msPerDay = 86400000;
  const totalDays = Math.max(1, Math.round((end - start) / msPerDay) + 1);
  const dayNumber = Math.round((target - start) / msPerDay) + 1;
  return {
    dayNumber,
    totalDays,
    isDropoffDay: targetDate === startDate,
    isPickupDay: targetDate === endDate,
    isActive: dayNumber >= 1 && dayNumber <= totalDays,
    dayLabel: `第 ${dayNumber}/${totalDays} 天`,
  };
}

function extractFirstHHMM(timeStr, fallback) {
  if (!timeStr) return fallback;
  const m = String(timeStr).match(/(\d{1,2}):(\d{2})/);
  if (!m) return fallback;
  return `${String(m[1]).padStart(2, '0')}:${m[2]}`;
}

export async function syncAutoRemindersForBooking(bookingId) {
  const booking = await db.get(
    `SELECT b.*, a.name as account_name
     FROM bookings b
     JOIN rover_accounts a ON a.id = b.account_id
     WHERE b.id = ?`,
    [bookingId]
  );

  if (!booking) return;

  await db.run(
    `DELETE FROM reminders WHERE booking_id = ? AND status = 'pending' AND auto_key IS NOT NULL`,
    [bookingId]
  );

  if (booking.status === 'cancelled' || booking.status === 'completed') {
    return;
  }

  const settings = await db.get('SELECT * FROM reminder_settings WHERE id = 1');
  const dropoffLeads = JSON.parse(settings?.dropoff_lead_minutes_json || '[1440, 120, 30]');
  const pickupLeads = JSON.parse(settings?.pickup_lead_minutes_json || '[120, 30]');

  const now = new Date();
  const formatLead = (mins) => {
    if (mins >= 1440) return `${Math.round(mins / 1440)} 天后`;
    if (mins >= 60) return `${Math.round(mins / 60)} 小时后`;
    return `${mins} 分钟后`;
  };

  const dropoffHHMM = extractFirstHHMM(booking.start_time, '09:00');
  const dropoffDateTime = new Date(`${booking.start_date}T${dropoffHHMM}:00`);
  if (!Number.isNaN(dropoffDateTime.getTime())) {
    for (const mins of dropoffLeads) {
      const remindAt = new Date(dropoffDateTime.getTime() - mins * 60000);
      if (remindAt > now) {
        const autoKey = `dropoff:${booking.id}:${mins}:${booking.start_date}:${dropoffHHMM}`;
        const pickupPrefix = booking.needs_pickup ? '🚗【需上门自接】' : '🐾 接狗提醒：';
        const title = `${pickupPrefix}${booking.dog_name}（${formatLead(mins)}）`;
        const message = [
          `账号：${booking.account_name}`,
          `狗狗：${booking.dog_name}${booking.dog_breed ? ` (${booking.dog_breed})` : ''}`,
          `主人：${booking.owner_name}${booking.owner_phone ? ` · ${booking.owner_phone}` : ''}`,
          `接狗时间：${booking.start_date} ${booking.start_time || '待确认'}`,
          `寄养周期：${booking.start_date} 至 ${booking.end_date}`,
          booking.feeding_notes ? `喂食备注：${booking.feeding_notes}` : null,
          booking.medication_notes && booking.medication_notes !== '无' ? `用药提醒：${booking.medication_notes}` : null,
        ].filter(Boolean).join('\n');

        await db.run(
          `INSERT OR IGNORE INTO reminders (booking_id, account_id, type, title, message, remind_at, status, auto_key)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [booking.id, booking.account_id, 'dropoff', title, message, remindAt.toISOString(), autoKey]
        );
      }
    }
  }

  const pickupHHMM = extractFirstHHMM(booking.end_time, '18:00');
  const pickupDateTime = new Date(`${booking.end_date}T${pickupHHMM}:00`);
  if (!Number.isNaN(pickupDateTime.getTime())) {
    for (const mins of pickupLeads) {
      const remindAt = new Date(pickupDateTime.getTime() - mins * 60000);
      if (remindAt > now) {
        const autoKey = `pickup:${booking.id}:${mins}:${booking.end_date}:${pickupHHMM}`;
        const returnPrefix = booking.needs_pickup ? '🚗【需上门送回】' : '🏠 送狗/离店提醒：';
        const title = `${returnPrefix}${booking.dog_name}（${formatLead(mins)}）`;
        const message = [
          `账号：${booking.account_name}`,
          `狗狗：${booking.dog_name}${booking.dog_breed ? ` (${booking.dog_breed})` : ''}`,
          `主人：${booking.owner_name}${booking.owner_phone ? ` · ${booking.owner_phone}` : ''}`,
          `接走时间：${booking.end_date} ${booking.end_time || '待确认'}`,
          `请提前收拾好牵引绳、剩余狗粮及随身物品。`,
        ].join('\n');

        await db.run(
          `INSERT OR IGNORE INTO reminders (booking_id, account_id, type, title, message, remind_at, status, auto_key)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [booking.id, booking.account_id, 'pickup', title, message, remindAt.toISOString(), autoKey]
        );
      }
    }
  }
}

export async function upsertBooking(accountId, data) {
  const externalId =
    data.external_id ||
    `MAN-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  let existing = await db.get(
    'SELECT * FROM bookings WHERE account_id = ? AND external_id = ?',
    [accountId, externalId]
  );

  // If this is a Rover cancellation email (which omits the conversation ID), match existing booking by dates + dog name!
  if (!existing && data.status === 'cancelled' && data.start_date && data.end_date && data.dog_name) {
    existing = await db.get(
      `SELECT * FROM bookings
       WHERE account_id = ? AND start_date = ? AND end_date = ? AND LOWER(dog_name) = LOWER(?)
       ORDER BY id DESC LIMIT 1`,
      [accountId, data.start_date, data.end_date, data.dog_name]
    );
  }

  if (existing) {
    await db.run(
      `UPDATE bookings SET
        dog_name = ?, dog_breed = ?, dog_age = ?, dog_weight = ?,
        owner_name = ?, owner_phone = ?, service_type = ?, status = ?,
        start_date = ?, start_time = ?, end_date = ?, end_time = ?,
        total_price = ?, currency = ?, feeding_notes = ?, medication_notes = ?, special_notes = ?,
        needs_pickup = ?, source = ?, raw_email_subject = ?, raw_email_snippet = ?,
        updated_at = datetime('now')
       WHERE id = ?`,
      [
        data.dog_name || existing.dog_name,
        data.dog_breed || existing.dog_breed,
        data.dog_age || existing.dog_age,
        data.dog_weight || existing.dog_weight,
        data.owner_name && data.owner_name !== 'Rover Client' ? data.owner_name : existing.owner_name,
        data.owner_phone || existing.owner_phone,
        data.service_type || existing.service_type,
        data.status || existing.status,
        data.start_date || existing.start_date,
        data.start_time || existing.start_time,
        data.end_date || existing.end_date,
        data.end_time || existing.end_time,
        data.total_price > 0 ? data.total_price : existing.total_price,
        data.currency || existing.currency,
        data.feeding_notes || existing.feeding_notes,
        data.medication_notes || existing.medication_notes,
        data.special_notes || existing.special_notes,
        data.needs_pickup !== undefined ? (data.needs_pickup ? 1 : 0) : (existing.needs_pickup ? 1 : 0),
        data.source || existing.source,
        data.raw_email_subject || existing.raw_email_subject,
        data.raw_email_snippet || existing.raw_email_snippet,
        existing.id,
      ]
    );

    await syncAutoRemindersForBooking(existing.id);
    const updated = await db.get('SELECT * FROM bookings WHERE id = ?', [existing.id]);
    return { action: 'updated', booking: updated };
  }

  const res = await db.run(
    `INSERT INTO bookings (
      account_id, external_id, dog_name, dog_breed, dog_age, dog_weight,
      owner_name, owner_phone, service_type, status,
      start_date, start_time, end_date, end_time,
      total_price, currency, feeding_notes, medication_notes, special_notes,
      needs_pickup, source, raw_email_subject, raw_email_snippet
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      accountId,
      externalId,
      data.dog_name || 'Unnamed Dog',
      data.dog_breed || '',
      data.dog_age || '',
      data.dog_weight || '',
      data.owner_name || 'Rover Client',
      data.owner_phone || '',
      data.service_type || 'Boarding',
      data.status || 'confirmed',
      data.start_date,
      data.start_time ?? '',
      data.end_date || data.start_date,
      data.end_time ?? '',
      Number(data.total_price || 0),
      data.currency || 'USD',
      data.feeding_notes || '',
      data.medication_notes || '',
      data.special_notes || '',
      data.needs_pickup ? 1 : 0,
      data.source || 'manual',
      data.raw_email_subject || '',
      data.raw_email_snippet || '',
    ]
  );

  const newId = res.lastInsertRowid;
  await syncAutoRemindersForBooking(newId);
  const created = await db.get('SELECT * FROM bookings WHERE id = ?', [newId]);
  return { action: 'created', booking: created };
}
