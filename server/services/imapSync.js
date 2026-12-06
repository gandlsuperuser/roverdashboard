import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import db from '../db.js';
import { isRoverBookingEmail, parseRoverEmail, stripHtml } from './emailParser.js';
import { upsertBooking } from './bookingService.js';

function createImapClient(config) {
  return new ImapFlow({
    host: config.imap_host || 'imap.gmail.com',
    port: Number(config.imap_port || 993),
    secure: config.imap_secure !== 0 && config.imap_secure !== false,
    auth: {
      user: config.imap_user,
      pass: config.imap_password,
    },
    logger: false,
  });
}

async function searchRoverCandidates(client, mailboxName, lookbackDays = 180) {
  const lock = await client.getMailboxLock(mailboxName);
  try {
    const since = new Date();
    since.setDate(since.getDate() - lookbackDays);

    let uids = await client.search({ since, from: 'rover.com' });
    if (uids.length === 0) {
      uids = await client.search({ since, subject: 'Rover' });
    }
    // If still 0 in last 180 days, search all time
    if (uids.length === 0) {
      uids = await client.search({ from: 'rover.com' });
    }

    const recentUids = uids.slice(-150);
    const priorityUids = [];
    const fallbackUids = [];

    if (recentUids.length > 0) {
      for await (const msg of client.fetch(recentUids, { envelope: true })) {
        const subj = msg.envelope?.subject || '';
        if (/(book|confirm|boarding|stay|itinerary|day\s*care|drop-in|sitting|walking|meet|cancel|request|upcoming|reserved)/i.test(subj)) {
          priorityUids.push(msg.uid);
        } else {
          fallbackUids.push(msg.uid);
        }
      }
    }

    return { totalMatched: uids.length, priorityUids, fallbackUids };
  } finally {
    lock.release();
  }
}

export async function testImapConnection(config) {
  const client = createImapClient(config);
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

/**
 * Inspect recent Rover emails in an account's mailbox without modifying bookings,
 * returning subjects, parse outcomes, and text snippets for instant debugging.
 */
export async function inspectAccountImap(accountId) {
  const account = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [accountId]);
  if (!account) throw new Error('Account not found');
  if (!account.imap_user || !account.imap_password) {
    throw new Error('请先保存 IMAP 邮箱账号和 16 位授权码');
  }

  const client = createImapClient(account);
  await client.connect();

  try {
    let mailboxUsed = account.imap_mailbox || 'INBOX';
    let searchRes = await searchRoverCandidates(client, mailboxUsed, 180);

    // On Gmail, if INBOX has no priority booking emails, also try [Gmail]/All Mail
    if (searchRes.priorityUids.length === 0 && (account.imap_host || '').includes('gmail')) {
      try {
        const allMailRes = await searchRoverCandidates(client, '[Gmail]/All Mail', 180);
        if (allMailRes.totalMatched > searchRes.totalMatched) {
          mailboxUsed = '[Gmail]/All Mail';
          searchRes = allMailRes;
        }
      } catch {
        // ignore if [Gmail]/All Mail is not exposed
      }
    }

    const inspectUids = (
      searchRes.priorityUids.length > 0 ? searchRes.priorityUids : searchRes.fallbackUids
    ).slice(-12);

    const items = [];
    if (inspectUids.length > 0) {
      const lock = await client.getMailboxLock(mailboxUsed);
      try {
        for await (const msg of client.fetch(inspectUids, { source: true, envelope: true })) {
          const parsedMail = await simpleParser(msg.source);
          const fromStr = parsedMail.from?.text || '';
          const subject = parsedMail.subject || '';
          const text = parsedMail.text || '';
          const html = typeof parsedMail.html === 'string' ? parsedMail.html : '';
          const plainPreview = (text && text.trim().length > 20 ? text : stripHtml(html)).slice(0, 320);

          const matchedFilter = isRoverBookingEmail({ from: fromStr, subject, text, html });
          const parsed = parseRoverEmail({
            subject,
            text,
            html,
            from: fromStr,
            messageId: parsedMail.messageId || `imap-${msg.uid}`,
            date: parsedMail.date,
          });

          items.push({
            date: parsedMail.date ? new Date(parsedMail.date).toISOString().slice(0, 10) : '',
            from: fromStr,
            subject,
            matchedFilter,
            parsedDog: parsed.dog_name,
            parsedOwner: parsed.owner_name,
            parsedStart: parsed.start_date,
            parsedEnd: parsed.end_date,
            parsedPrice: parsed.total_price,
            snippet: plainPreview,
          });
        }
      } finally {
        lock.release();
      }
    }

    await client.logout();
    return {
      ok: true,
      mailboxUsed,
      totalRoverEmailsFound: searchRes.totalMatched,
      priorityBookingEmailsFound: searchRes.priorityUids.length,
      inspected: items.reverse(),
    };
  } catch (err) {
    try { await client.logout(); } catch {}
    throw err;
  }
}

export async function syncAccountViaImap(accountId) {
  const account = await db.get('SELECT * FROM rover_accounts WHERE id = ?', [accountId]);
  if (!account) throw new Error('Account not found');
  if (!account.imap_user || !account.imap_password) {
    throw new Error('请先填写 IMAP 邮箱账号和授权码 (App Password)');
  }

  const client = createImapClient(account);

  let scanned = 0;
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const skippedSamples = [];

  try {
    await client.connect();

    let mailboxUsed = account.imap_mailbox || 'INBOX';
    let searchRes = await searchRoverCandidates(client, mailboxUsed, 180);

    // Fallback to [Gmail]/All Mail if INBOX has no Rover booking candidates (e.g. archived/labeled emails)
    if (searchRes.priorityUids.length === 0 && (account.imap_host || '').includes('gmail')) {
      try {
        const allMailRes = await searchRoverCandidates(client, '[Gmail]/All Mail', 180);
        if (allMailRes.totalMatched > searchRes.totalMatched) {
          mailboxUsed = '[Gmail]/All Mail';
          searchRes = allMailRes;
        }
      } catch {
        // ignore
      }
    }

    // Cap at 25 full-body fetches per run so Vercel 30s serverless timeout is never exceeded
    const targetUids = (
      searchRes.priorityUids.length > 0 ? searchRes.priorityUids : searchRes.fallbackUids
    ).slice(-25);

    if (targetUids.length > 0) {
      const lock = await client.getMailboxLock(mailboxUsed);
      try {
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
      } finally {
        lock.release();
      }
    }

    await client.logout();

    const summary = `[${mailboxUsed}] 找到 ${searchRes.totalMatched} 封 Rover 邮件，处理 ${scanned} 封：新增 ${imported} 单，更新 ${updated} 单，跳过 ${skipped} 封`;
    await db.run(
      `UPDATE rover_accounts
       SET last_sync_at = datetime('now'), last_sync_status = 'success', last_sync_message = ?
       WHERE id = ?`,
      [summary, account.id]
    );

    return { ok: true, mailboxUsed, scanned, imported, updated, skipped, skippedSamples, message: summary };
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
