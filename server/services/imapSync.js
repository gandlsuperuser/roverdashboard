import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import db from '../db.js';
import { isRoverBookingEmail, parseRoverEmail } from './emailParser.js';
import { upsertBooking } from './bookingService.js';

export async function testImapConnection(config) {
  const client = new ImapFlow({
    host: config.imap_host || 'imap.gmail.com',
    port: Number(config.imap_port || 993),
    secure: config.imap_secure !== 0 && config.imap_secure !== false,
    auth: {
      user: config.imap_user,
      pass: config.imap_password,
    },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock(config.imap_mailbox || 'INBOX');
    const totalMessages = client.mailbox?.exists ?? 0;
    lock.release();
    await client.logout();
    return { ok: true, message: `连接成功！邮箱 ${config.imap_mailbox || 'INBOX'} 共有 ${totalMessages} 封邮件。` };
  } catch (err) {
    return { ok: false, message: `IMAP 连接失败：${err.message}` };
  }
}

export async function syncAccountViaImap(accountId) {
  const account = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [accountId]);
  if (!account) throw new Error('Account not found');
  if (!account.imap_user || !account.imap_password) {
    throw new Error('请先填写 IMAP 邮箱账号和授权码 (App Password)');
  }

  const client = new ImapFlow({
    host: account.imap_host || 'imap.gmail.com',
    port: Number(account.imap_port || 993),
    secure: Boolean(account.imap_secure),
    auth: {
      user: account.imap_user,
      pass: account.imap_password,
    },
    logger: false,
  });

  let scanned = 0;
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const skippedSamples = [];

  try {
    await client.connect();
    const lock = await client.getMailboxLock(account.imap_mailbox || 'INBOX');

    try {
      const since = new Date();
      since.setDate(since.getDate() - 120);

      // First search specifically for booking/confirmation/stay emails from Rover so chat notifications don't crowd them out
      let uids = await client.search({
        since,
        from: 'rover.com',
      });

      if (uids.length === 0) {
        uids = await client.search({
          since,
          subject: 'Rover',
        });
      }

      // Fetch envelopes first (very fast) to filter out pure chat messages and pick up to 60 booking-like emails
      const recentCandidateUids = uids.slice(-200);
      const priorityUids = [];
      const fallbackUids = [];

      if (recentCandidateUids.length > 0) {
        for await (const msg of client.fetch(recentCandidateUids, { envelope: true })) {
          const subj = msg.envelope?.subject || '';
          if (/(book|confirm|boarding|stay|itinerary|day\s*care|drop-in|sitting|walking|meet|cancel|request)/i.test(subj)) {
            priorityUids.push(msg.uid);
          } else {
            fallbackUids.push(msg.uid);
          }
        }
      }

      const targetUids = (priorityUids.length > 0 ? priorityUids : fallbackUids).slice(-60);

      if (targetUids.length > 0) {
        for await (const msg of client.fetch(targetUids, { source: true, envelope: true })) {
          scanned += 1;
          const parsedMail = await simpleParser(msg.source);
          const fromStr = parsedMail.from?.text || '';
          const subject = parsedMail.subject || '';
          const text = parsedMail.text || '';
          const html = typeof parsedMail.html === 'string' ? parsedMail.html : '';

          if (!isRoverBookingEmail({ from: fromStr, subject, text, html })) {
            skipped += 1;
            if (skippedSamples.length < 5) {
              skippedSamples.push({ subject, reason: '非订单类邮件' });
            }
            continue;
          }

          const bookingData = parseRoverEmail({
            subject,
            text,
            html,
            from: fromStr,
            messageId: parsedMail.messageId || `imap-${msg.uid}`,
            date: parsedMail.date,
          });

          if (!bookingData.start_date) {
            skipped += 1;
            if (skippedSamples.length < 5) {
              skippedSamples.push({ subject, reason: '未识别到日期' });
            }
            continue;
          }

          const result = await upsertBooking(account.id, {
            ...bookingData,
            source: 'imap',
          });
          if (result.action === 'created') imported += 1;
          else updated += 1;
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();

    const summary = `扫描 ${scanned} 封 Rover 订单候选邮件：新增 ${imported} 单，更新 ${updated} 单，跳过 ${skipped} 封`;
    await db.run(
      `UPDATE rover_accounts
       SET last_sync_at = datetime('now'), last_sync_status = 'success', last_sync_message = ?
       WHERE id = ?`,
      [summary, account.id]
    );

    return { ok: true, scanned, imported, updated, skipped, skippedSamples, message: summary };
  } catch (err) {
    await db.run(
      `UPDATE rover_accounts
       SET last_sync_at = datetime('now'), last_sync_status = 'failed', last_sync_message = ?
       WHERE id = ?`,
      [err.message, account.id]
    );
    throw err;
  }
}
