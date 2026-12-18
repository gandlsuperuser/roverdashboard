import cron from 'node-cron';
import db, { formatDateLocal } from '../db.js';
import { computeStayDayInfo, syncAutoRemindersForBooking } from './bookingService.js';
import { dispatchToAllEnabledChannels } from './webhookNotifier.js';

let cronTask = null;

export async function buildDailyDigest(dateStr = formatDateLocal(new Date())) {
  const bookings = await db.all(
    `SELECT b.*, a.name as account_name, a.color as account_color
     FROM bookings b
     JOIN rover_accounts a ON a.id = b.account_id
     WHERE b.status != 'cancelled'
       AND b.start_date <= ?
       AND b.end_date >= ?
     ORDER BY b.start_date ASC, b.start_time ASC`,
    [dateStr, dateStr]
  );

  const enriched = bookings.map((b) => ({
    ...b,
    stay: computeStayDayInfo(b.start_date, b.end_date, dateStr),
  }));

  const arriving = enriched.filter((b) => b.stay.isDropoffDay);
  const leaving = enriched.filter((b) => b.stay.isPickupDay);

  const lines = [
    `📅 日期：${dateStr}`,
    `🐶 今日在店总计：${enriched.length} 只（今日入住 ${arriving.length} 只 · 今日离店 ${leaving.length} 只）`,
    '',
  ];

  if (enriched.length === 0) {
    lines.push('今天暂无寄养狗狗，好好休息！');
  } else {
    lines.push('【今日在店清单】');
    for (const b of enriched) {
      const tags = [b.stay.dayLabel];
      if (b.needs_pickup) tags.push('🚗 需上门接送');
      if (b.stay.isDropoffDay) tags.push(`${b.needs_pickup ? '今日去接' : '今日来'} ${b.start_time || ''}`.trim());
      if (b.stay.isPickupDay) tags.push(`${b.needs_pickup ? '今日送回' : '今日走'} ${b.end_time || ''}`.trim());
      lines.push(`• ${b.dog_name}（${b.account_name}）- ${tags.join(' | ')}`);
      if (b.medication_notes && b.medication_notes !== '无') {
        lines.push(`   💊 用药：${b.medication_notes}`);
      }
    }
  }

  return {
    date: dateStr,
    totalCount: enriched.length,
    arrivingCount: arriving.length,
    leavingCount: leaving.length,
    title: `☀️ Rover 每日晨报（${dateStr} · 在店 ${enriched.length} 只）`,
    message: lines.join('\n'),
    dogs: enriched,
  };
}

export async function triggerDailyDigest(dateStr = formatDateLocal(new Date())) {
  const digest = await buildDailyDigest(dateStr);
  const reminderRes = await db.run(
    `INSERT INTO reminders (booking_id, account_id, type, title, message, remind_at, status, sent_at)
     VALUES (NULL, NULL, 'daily_digest', ?, ?, ?, 'sent', datetime('now'))`,
    [digest.title, digest.message, new Date().toISOString()]
  );

  const dispatchResult = await dispatchToAllEnabledChannels({
    reminderId: reminderRes.lastInsertRowid,
    title: digest.title,
    message: digest.message,
    metadata: { type: 'daily_digest', date: dateStr, totalCount: digest.totalCount },
  });

  await db.run('UPDATE reminder_settings SET last_digest_date = ? WHERE id = 1', [dateStr]);

  return { digest, dispatchResult };
}

export async function processDueReminders() {
  const now = new Date();
  const nowIso = now.toISOString();

  const due = await db.all(
    `SELECT * FROM reminders
     WHERE status = 'pending' AND remind_at <= ?
     ORDER BY remind_at ASC
     LIMIT 20`,
    [nowIso]
  );

  let dispatched = 0;
  for (const rem of due) {
    const res = await dispatchToAllEnabledChannels({
      reminderId: rem.id,
      title: rem.title,
      message: rem.message,
      metadata: {
        type: rem.type,
        bookingId: rem.booking_id,
        accountId: rem.account_id,
      },
    });

    const newStatus = res.inAppOnly || res.sentCount > 0 ? 'sent' : 'failed';
    await db.run(`UPDATE reminders SET status = ?, sent_at = datetime('now') WHERE id = ?`, [newStatus, rem.id]);
    dispatched += 1;
  }

  let digestSent = false;
  const settings = await db.get('SELECT * FROM reminder_settings WHERE id = 1');
  if (settings && settings.daily_digest_enabled) {
    const todayStr = formatDateLocal(now);
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (settings.last_digest_date !== todayStr && currentHHMM >= (settings.daily_digest_time || '08:00')) {
      await triggerDailyDigest(todayStr);
      digestSent = true;
    }
  }

  return { dispatched, digestSent, checkedAt: nowIso };
}

export async function rebuildAllAutoReminders() {
  const bookings = await db.all("SELECT id FROM bookings WHERE status != 'cancelled'");
  for (const b of bookings) {
    await syncAutoRemindersForBooking(b.id);
  }
}

export async function startReminderScheduler() {
  await rebuildAllAutoReminders();
  if (cronTask) cronTask.stop();
  cronTask = cron.schedule('* * * * *', () => {
    processDueReminders().catch((err) => {
      console.error('[ReminderEngine] Error:', err.message);
    });
  });
  console.log('[ReminderEngine] Background reminder scheduler started (1-min interval).');
}
