import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import db from '../db.js';
import { isRoverBookingEmail, parseRoverEmail, parseRequestTimeEmail, parseStayMessageEmail, stripHtml } from './emailParser.js';
import { upsertBooking } from './bookingService.js';

function normalizeDogSet(name = '') {
  return String(name)
    .toLowerCase()
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort()
    .join('|');
}

function createImapClient(config) {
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
  // Prevent unhandled 'error' events on transient Gmail socket timeouts
  client.on('error', (err) => {
    console.warn('[ImapFlow] Connection error:', err.message);
  });
  return client;
}

async function searchRoverCandidates(client, mailboxName, lookbackDays = 365) {
  const lock = await client.getMailboxLock(mailboxName);
  try {
    const since = new Date();
    since.setDate(since.getDate() - lookbackDays);

    // Server-side targeted search across 365 days so chat emails NEVER crowd out older confirmed bookings or pick-up requests!
    const since180 = new Date(Date.now() - 180 * 86400000);
    const [confirmedUids, cancelledUids, modifiedUids, bookingStartReqUids, pickupReqUids, allRecentUids] = await Promise.all([
      client.search({ since, from: 'rover.com', subject: 'Confirmed:' }, { uid: true }).catch(() => []),
      client.search({ since, from: 'rover.com', subject: 'cancelled' }, { uid: true }).catch(() => []),
      client.search({ since, from: 'rover.com', subject: 'modified' }, { uid: true }).catch(() => []),
      client.search({ since: since180, from: 'rover.com', subject: 'about a booking starting' }, { uid: true }).catch(() => []),
      client.search({ since, from: 'rover.com', body: 'requested pick-up' }, { uid: true }).catch(() => []),
      client.search({ since: since180, from: 'rover.com' }, { uid: true }).catch(() => []),
    ]);

    const prioritySet = new Set([...confirmedUids, ...cancelledUids, ...modifiedUids]);
    const requestUidSet = new Set([...bookingStartReqUids, ...pickupReqUids]);
    const envelopeFetchSet = new Set([...allRecentUids.slice(-300), ...requestUidSet]);
    const envelopeFetchUids = Array.from(envelopeFetchSet).sort((a, b) => a - b);
    const fallbackUids = [];
    const requestEnvelopes = [];
    const stayMessageByKey = new Map();

    if (envelopeFetchUids.length > 0) {
      for await (const msg of client.fetch(envelopeFetchUids, { envelope: true }, { uid: true })) {
        const subj = msg.envelope?.subject || '';

        if (
          requestUidSet.has(msg.uid) ||
          /sent you a new message about a booking starting|new (?:boarding|day\s*care|drop-in|house sitting|walking) request/i.test(subj)
        ) {
          requestEnvelopes.push({ uid: msg.uid, subject: subj });
          continue;
        }

        // Track unique active-stay message threads ("New message from Richard about Maya's stay")
        const stayMsgMatch = subj.match(/^New\s+message\s+from\s+(.+?)\s+about\s+(.+?)'s\s+stay/i);
        if (stayMsgMatch) {
          const key = `${stayMsgMatch[1].trim().toLowerCase()}|${stayMsgMatch[2].trim().toLowerCase()}`;
          // Keep the latest UID for each (owner, dog) pair
          stayMessageByKey.set(key, { uid: msg.uid, subject: subj });
          continue;
        }

        const isChatOrNoise =
          /declined|expired|leave feedback|trust & safety|written statement/i.test(subj);
        if (isChatOrNoise) continue;

        if (/^confirmed:|your booking has been cancell?ed|is confirmed|booking.*(modified|updated|cancell?ed)/i.test(subj)) {
          prioritySet.add(msg.uid);
        } else {
          fallbackUids.push(msg.uid);
        }
      }
    }

    const priorityUids = Array.from(prioritySet).sort((a, b) => a - b);
    fallbackUids.sort((a, b) => a - b);
    requestEnvelopes.sort((a, b) => a.uid - b.uid);
    const stayMessageEnvelopes = Array.from(stayMessageByKey.values()).sort((a, b) => a.uid - b.uid);

    return {
      totalMatched: Math.max(allRecentUids.length, priorityUids.length),
      priorityUids,
      fallbackUids,
      requestEnvelopes,
      stayMessageEnvelopes,
    };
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
        for await (const msg of client.fetch(inspectUids, { source: true, envelope: true }, { uid: true })) {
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

    // Process up to 40 confirmed/cancelled booking emails in chronological order
    const targetUids = (
      searchRes.priorityUids.length > 0 ? searchRes.priorityUids : searchRes.fallbackUids
    ).slice(-40);

    if (targetUids.length > 0) {
      const lock = await client.getMailboxLock(mailboxUsed);
      const fetched = [];
      try {
        for await (const msg of client.fetch(targetUids, { source: true, envelope: true }, { uid: true })) {
          fetched.push({ uid: msg.uid, source: msg.source });
        }
      } finally {
        lock.release();
      }

      // Strictly process oldest -> newest so cancellations always override earlier confirmations
      fetched.sort((a, b) => a.uid - b.uid);

      const parsedBookings = [];
      for (const msg of fetched) {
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

        if (!bookingData.start_date || bookingData.dog_name === 'Unnamed Dog') {
          skipped += 1;
          if (skippedSamples.length < 5) {
            skippedSamples.push({ subject, reason: !bookingData.start_date ? '未识别到日期' : '未识别到狗狗名字' });
          }
          continue;
        }

        parsedBookings.push(bookingData);
      }

      // Enrich confirmed bookings with exact Drop-off / Pick-up time windows from matching Rover request emails
      const confirmedNeedTimes = parsedBookings.filter((b) => b.status === 'confirmed' && (!b.start_time || !b.end_time));
      if (confirmedNeedTimes.length > 0 && searchRes.requestEnvelopes?.length > 0) {
        const formatMDY = (iso) => {
          const [y, m, d] = iso.split('-');
          return `${m}/${d}/${y}`;
        };
        const matchedReqUids = [];
        for (const reqEnv of searchRes.requestEnvelopes) {
          const subjLower = reqEnv.subject.toLowerCase();
          const isRelevant = confirmedNeedTimes.some((b) => {
            const firstWord = (b.owner_name || '').split(/\s+/)[0].toLowerCase();
            if (!firstWord || firstWord === 'rover') return false;
            const mdy = formatMDY(b.start_date);
            return subjLower.includes(firstWord) && (subjLower.includes(mdy) || subjLower.includes('request'));
          });
          if (isRelevant) matchedReqUids.push(reqEnv.uid);
        }

        const timeByShortCode = new Map();
        const timeByOwnerDate = new Map();

        if (matchedReqUids.length > 0) {
          const reqLock = await client.getMailboxLock(mailboxUsed);
          try {
            for await (const msg of client.fetch(matchedReqUids.slice(-80), { source: true }, { uid: true })) {
              const parsedMail = await simpleParser(msg.source);
              const reqTime = parseRequestTimeEmail({
                subject: parsedMail.subject || '',
                text: parsedMail.text || '',
                html: typeof parsedMail.html === 'string' ? parsedMail.html : '',
              });
              if (reqTime) {
                if (reqTime.shortCode) timeByShortCode.set(reqTime.shortCode, reqTime);
                if (reqTime.owner && reqTime.startDate) {
                  timeByOwnerDate.set(`${reqTime.owner}|${reqTime.startDate}`, reqTime);
                }
              }
            }
          } finally {
            reqLock.release();
          }
        }

        for (const b of confirmedNeedTimes) {
          const ownerKey = `${(b.owner_name || '').toLowerCase()}|${b.start_date}`;
          const firstWordKey = `${(b.owner_name || '').split(/\s+/)[0].toLowerCase()}|${b.start_date}`;
          const matched =
            (b.short_code && timeByShortCode.get(b.short_code)) ||
            timeByOwnerDate.get(ownerKey) ||
            timeByOwnerDate.get(firstWordKey);
          if (matched) {
            if (matched.startTime) b.start_time = matched.startTime;
            if (matched.endTime) b.end_time = matched.endTime;
            if (matched.needsPickup) b.needs_pickup = 1;
          }
        }
      }

      for (const bookingData of parsedBookings) {
        const result = await upsertBooking(account.id, {
          ...bookingData,
          source: 'imap',
        });
        if (result.action === 'created') imported += 1;
        else updated += 1;
      }

      // Fallback: recover any active confirmed stays whose original "Confirmed:" email was archived/deleted
      // by checking unique "New message from <Owner> about <Dog>'s stay" threads!
      if (searchRes.stayMessageEnvelopes?.length > 0) {
        const stayUids = searchRes.stayMessageEnvelopes.slice(-20).map((e) => e.uid);
        const stayLock = await client.getMailboxLock(mailboxUsed);
        const stayMsgs = [];
        try {
          for await (const msg of client.fetch(stayUids, { source: true }, { uid: true })) {
            stayMsgs.push({ uid: msg.uid, source: msg.source });
          }
        } finally {
          stayLock.release();
        }

        for (const msg of stayMsgs) {
          const parsedMail = await simpleParser(msg.source);
          const stayBooking = parseStayMessageEmail({
            subject: parsedMail.subject || '',
            text: parsedMail.text || '',
            html: typeof parsedMail.html === 'string' ? parsedMail.html : '',
          });
          if (!stayBooking) continue;

          // Only insert if no booking already exists for this (account, start_date, end_date)
          // matching either normalized pet names (handles "Schmidt and Lady" vs "Lady and Schmidt") OR same owner
          const sameDateRows = await db.all(
            `SELECT id, dog_name, owner_name FROM bookings
             WHERE account_id = ? AND start_date = ? AND end_date = ?`,
            [account.id, stayBooking.start_date, stayBooking.end_date]
          );
          const stayDogNorm = normalizeDogSet(stayBooking.dog_name);
          const stayOwnerLower = (stayBooking.owner_name || '').trim().toLowerCase();
          const alreadyExists = sameDateRows.some(
            (r) =>
              normalizeDogSet(r.dog_name) === stayDogNorm ||
              (stayOwnerLower && (r.owner_name || '').trim().toLowerCase() === stayOwnerLower)
          );
          if (!alreadyExists) {
            const result = await upsertBooking(account.id, {
              ...stayBooking,
              source: 'imap',
            });
            if (result.action === 'created') imported += 1;
            else updated += 1;
          }
        }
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
