import crypto from 'node:crypto';

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAY_PREFIX = '(?:(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)[a-z]*\\.?\\s*,?\\s*)?';
const MONTH_NAME = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function parseTime12or24(str, fallback = '') {
  if (!str) return fallback;
  const m = str.trim().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i) || str.trim().match(/\b(\d{1,2}):(\d{2})\b/);
  if (!m) return fallback;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ampm = m[3] ? m[3].toLowerCase() : null;
  if (ampm === 'pm' && h < 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${pad2(h)}:${pad2(min)}`;
}

/**
 * Parse a time window like "Tue, Dec 22 at 9:30 AM - 10:30 AM" or "8:00 AM" into compact "09:30-10:30" or "08:00".
 */
export function parseTimeWindow(str) {
  if (!str) return '';
  const rangeMatch = str.match(
    /(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\b\d{1,2}:\d{2}\b)\s*(?:-|–|—|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\b\d{1,2}:\d{2}\b)/i
  );
  if (rangeMatch) {
    const t1 = parseTime12or24(rangeMatch[1], '');
    const t2 = parseTime12or24(rangeMatch[2], '');
    if (t1 && t2) return `${t1}-${t2}`;
    if (t1) return t1;
  }
  return parseTime12or24(str, '');
}

export function extractRoverShortLink(text = '') {
  const m = text.match(/https?:\/\/r\.rover\.com\/([A-Za-z0-9]+)/i);
  return m ? m[1] : '';
}

/**
 * Parse a Rover active-stay message email:
 * Subject: "New message from Richard about Maya's stay"
 * Body:    "Richard sent you a message about a stay from 12/16/2026 to 12/24/2026."
 * Rover only sends this template (with a start->end date range and NO "Book this stay" CTA) for CONFIRMED stays.
 */
export function parseStayMessageEmail({ subject = '', text = '', html = '' }) {
  const subjMatch = subject.match(/^New\s+message\s+from\s+(.+?)\s+about\s+(.+?)'s\s+stay/i);
  if (!subjMatch) return null;

  const plainText = (text && text.trim().length > 10 ? text : stripHtml(html)).replace(/\r\n/g, '\n');
  if (/Book\s+this\s+stay/i.test(plainText)) return null;

  const rangeMatch = plainText.match(
    /about\s+a\s+stay\s+from\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+to\s+(\d{1,2}\/\d{1,2}\/\d{4})/i
  );
  if (!rangeMatch) return null;

  const startDate = parseFlexibleDate(rangeMatch[1]);
  const endDate = parseFlexibleDate(rangeMatch[2]);
  if (!startDate || !endDate) return null;

  const ownerName = subjMatch[1].trim();
  const dogName = subjMatch[2].trim();
  const shortCode = extractRoverShortLink(plainText);
  const externalId = shortCode
    ? `ROVER-STAY-${shortCode.toUpperCase()}`
    : `ROVER-STAY-${crypto.createHash('sha1').update(`${ownerName}|${dogName}|${startDate}|${endDate}`).digest('hex').slice(0, 10).toUpperCase()}`;

  return {
    external_id: externalId,
    short_code: shortCode,
    dog_name: dogName,
    dog_breed: '',
    owner_name: ownerName,
    owner_phone: '',
    service_type: 'Boarding',
    status: 'confirmed',
    start_date: startDate,
    start_time: '',
    end_date: endDate,
    end_time: '',
    total_price: 0,
    currency: 'USD',
    feeding_notes: '',
    medication_notes: '',
    special_notes: '通过 Rover 在途订单对话邮件自动发现（原始确认邮件不在收件箱内）',
    raw_email_subject: subject.slice(0, 300),
    raw_email_snippet: plainText.slice(0, 1200),
  };
}

/**
 * Extract Drop-off / Pick-up time windows from a Rover "Boarding Request" message email.
 */
export function parseRequestTimeEmail({ subject = '', text = '', html = '' }) {
  const plainText = (text && text.trim().length > 10 ? text : stripHtml(html)).replace(/\r\n/g, '\n');
  const dropoffLine = extractField(plainText, 'Drop[-\\s]?off');
  const pickupLine = extractField(plainText, 'Pick[-\\s]?up');
  if (!dropoffLine && !pickupLine) return null;

  const dropoffDate = parseFlexibleDate(dropoffLine);
  const pickupDate = parseFlexibleDate(pickupLine);
  const explicitPickupAddon = /requested\s+pick[-\s]?up\s+and\s+drop[-\s]?off/i.test(plainText);
  const reversedDates = Boolean(pickupDate && dropoffDate && pickupDate < dropoffDate);
  const needsPickup = explicitPickupAddon || reversedDates;

  // When sitter does pick-up & drop-off, Rover puts Pick-up on start_date and Drop-off on end_date!
  const startTime = needsPickup ? parseTimeWindow(pickupLine) : parseTimeWindow(dropoffLine);
  const endTime = needsPickup ? parseTimeWindow(dropoffLine) : parseTimeWindow(pickupLine);
  if (!startTime && !endTime && !needsPickup) return null;

  const shortCode = extractRoverShortLink(plainText);
  const ownerMatch =
    subject.match(/^([A-Za-z0-9 .'-]+?)\s+sent\s+you\s+a\s+new\s+message/i) ||
    subject.match(/from\s+([A-Za-z0-9 .'-]+?)\s*\(/i);
  const dateMatch = subject.match(/starting\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);

  return {
    shortCode,
    owner: ownerMatch ? ownerMatch[1].trim().toLowerCase() : '',
    startDate: dateMatch ? parseFlexibleDate(dateMatch[1]) : (needsPickup ? pickupDate : dropoffDate),
    startTime,
    endTime,
    needsPickup,
  };
}

function parseFlexibleDate(str, referenceYear = new Date().getFullYear()) {
  if (!str) return null;
  const cleaned = str
    .trim()
    .replace(new RegExp(`^${WEEKDAY_PREFIX}`, 'i'), '')
    .trim();

  let m = cleaned.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;

  m = cleaned.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${pad2(m[1])}-${pad2(m[2])}`;
  }

  m = cleaned.match(new RegExp(`(${MONTH_NAME})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, 'i'));
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) {
      const year = m[3] ? parseInt(m[3], 10) : referenceYear;
      return `${year}-${pad2(month)}-${pad2(parseInt(m[2], 10))}`;
    }
  }

  return null;
}

export function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|td|th|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractField(plainText, labelPattern) {
  const inline = plainText.match(new RegExp(`(?:^|\\n)\\s*(?:${labelPattern})\\s*[:：]\\s*([^\\n]+)`, 'i'));
  if (inline && inline[1].trim()) return inline[1].trim();

  const multiline = plainText.match(new RegExp(`(?:^|\\n)\\s*(?:${labelPattern})\\s*[:：]?\\s*\\n\\s*([^\\n]+)`, 'i'));
  if (multiline && multiline[1].trim()) return multiline[1].trim();

  return '';
}

/**
 * Checks whether an email is a confirmed, modified, or cancelled Rover booking email
 * (strictly filters out chat messages, unconfirmed inquiries, declined/expired requests, and feedback emails).
 */
export function isRoverBookingEmail({ from = '', subject = '', text = '', html = '' }) {
  const fromLower = (from || '').toLowerCase();
  const subj = (subject || '').trim();
  const subjLower = subj.toLowerCase();
  const body = (text && text.trim() ? text : stripHtml(html)).toLowerCase();

  const fromRover = fromLower.includes('rover.com') || subjLower.includes('rover');
  if (!fromRover) return false;

  // Exclude chat messages, unconfirmed inquiries, declined/expired requests, reviews, trust & safety
  const isNonConfirmedNoise =
    /sent you a new message|new message from|booking request has been declined|booking request has expired|new (?:boarding|day\s*care|drop-in|house sitting|walking) request|leave feedback|leave a review|trust & safety|written statement|your payout|received a tip|rover card/i.test(
      subj
    );
  if (isNonConfirmedNoise) return false;

  // Match real Rover confirmed / cancelled / modified booking emails
  if (/^confirmed:/i.test(subj)) return true;
  if (/your booking has been cancell?ed/i.test(subj)) return true;
  if (/booking.*(confirmed|modified|updated|cancell?ed)|is confirmed/i.test(subj)) return true;
  if (/your booking with .+ is confirmed|your booking from .+ has been cancell?ed/i.test(body.slice(0, 600))) return true;

  return false;
}

/**
 * Parse a Rover confirmation / modification / cancellation email into a structured booking object.
 */
export function parseRoverEmail({ subject = '', text = '', html = '', from = '', messageId = '', date = null }) {
  const plainText = (text && text.trim().length > 20 ? text : stripHtml(html)).replace(/\r\n/g, '\n');
  const combined = `${subject}\n${plainText}`;
  const refYear = date ? new Date(date).getFullYear() : new Date().getFullYear();

  // 1. Status
  let status = 'confirmed';
  if (/\bcancell?ed\b/i.test(subject) || /booking.*has\s+been\s+cancell?ed/i.test(plainText)) {
    status = 'cancelled';
  }

  // 2. Service type
  let serviceType = 'Boarding';
  const servicePatterns = [
    [/doggy\s+day\s*care|day\s*care/i, 'Doggy Day Care'],
    [/drop[-\s]?in\s+visits?/i, 'Drop-In Visits'],
    [/house\s+sitting/i, 'House Sitting'],
    [/dog\s+walking/i, 'Dog Walking'],
    [/meet\s*(&|and)\s*greet/i, 'Meet & Greet'],
    [/dog\s+boarding|boarding|location:\s*your\s+home/i, 'Boarding'],
  ];
  for (const [regex, label] of servicePatterns) {
    if (regex.test(combined)) {
      serviceType = label;
      break;
    }
  }

  // 3. External Booking ID (prefer Rover conversation/stay ID so edits deduplicate cleanly)
  let externalId = null;
  const idMatch =
    combined.match(/rover\.com\/api\/v\d+\/conversations\/([A-Za-z0-9_-]+)/i) ||
    combined.match(/(?:Booking\s*(?:ID|#|Code)|Confirmation\s*(?:ID|#|Code)|Stay\s*ID)\s*[:#]?\s*([A-Z0-9_-]{4,24})/i) ||
    combined.match(/rover\.com\/(?:members\/[^/]+\/)?(?:stays|bookings|messages)\/([A-Za-z0-9_-]+)/i);
  if (idMatch) {
    externalId = `ROVER-${idMatch[1].toUpperCase()}`;
  } else if (messageId) {
    externalId = `EMAIL-${crypto.createHash('sha1').update(messageId).digest('hex').slice(0, 12).toUpperCase()}`;
  } else {
    externalId = `EMAIL-${crypto.createHash('sha1').update(`${subject}|${plainText.slice(0, 200)}`).digest('hex').slice(0, 12).toUpperCase()}`;
  }

  // 4. Dog Name & Breed
  let dogName = '';
  let dogBreed = '';

  // Pattern 1: "Pet(s): Eve" or "Pet(s): Blue, Maui, and Bella"
  const petField = extractField(plainText, 'Pet\\(s\\)|Pets?|Dogs?|Pet\\s+Name|Dog\\s+Name');
  if (petField) {
    const pm = petField.match(/^([^(]+?)(?:\s*\(([^)]+)\))?$/);
    if (pm) {
      dogName = pm[1].trim().replace(/[.!,]+$/, '');
      if (pm[2]) dogBreed = pm[2].trim();
    }
  }

  // Pattern 2: Cancellation email "Your booking from 12/26/2026 to 01/01/2027 with Eve has been cancelled."
  if (!dogName) {
    const cancelDog = plainText.match(/booking\s+from\s+[^\n]+?\s+with\s+([^\n.]+?)\s+has\s+been\s+cancell?ed/i);
    if (cancelDog) dogName = cancelDog[1].trim();
  }

  // Pattern 3: Confirmed subject "Confirmed: Kida's upcoming booking from Dec 19, 2026 - Dec 27, 2026"
  if (!dogName) {
    const subjConfirmed = subject.match(/^Confirmed:\s*(.+?)'s\s+upcoming\s+booking/i);
    if (subjConfirmed) dogName = subjConfirmed[1].trim();
  }

  if (!dogBreed) {
    dogBreed = extractField(plainText, 'Breed');
  }
  if (!dogName) dogName = 'Unnamed Dog';

  // 5. Owner Name & Phone
  let ownerName = extractField(plainText, 'Owner|Client|Pet\\s+Parent|Booked\\s+by');
  if (!ownerName) {
    const om =
      plainText.match(/Your\s+booking\s+with\s+([A-Z][a-zA-Z .'-]{1,40}?)\s+is\s+confirmed/i) ||
      plainText.match(/([A-Z][a-zA-Z .'-]{1,30}?)\s+has\s+been\s+refunded/i);
    if (om) ownerName = om[1].trim();
  }
  if (!ownerName) ownerName = 'Rover Client';

  let ownerPhone = extractField(plainText, 'Phone\\s+number|Phone|Tel|Mobile|Rover\\s+Number');
  if (!ownerPhone) {
    const phoneMatch = plainText.match(/(\+?1?\s*\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/);
    if (phoneMatch) ownerPhone = phoneMatch[1].trim();
  }

  // 6. Dates & Times
  let startDate = null;
  let endDate = null;
  let startTime = '';
  let endTime = '';

  const dropoffVal = extractField(plainText, 'Drop[-\\s]?off|Check[-\\s]?in|Start(?:\\s+Date)?|Arrival');
  const pickupVal = extractField(plainText, 'Pick[-\\s]?up|Check[-\\s]?out|End(?:\\s+Date)?|Departure');

  if (dropoffVal) {
    startDate = parseFlexibleDate(dropoffVal, refYear);
    startTime = parseTimeWindow(dropoffVal);
  }
  if (pickupVal) {
    endDate = parseFlexibleDate(pickupVal, refYear);
    endTime = parseTimeWindow(pickupVal);
  }

  // Pattern B: Date range (e.g. "Dates: Dec 26, 2026 - Jan 1, 2027" or "from 12/26/2026 to 01/01/2027")
  if (!startDate || !endDate) {
    const singleDatePart = `(?:${WEEKDAY_PREFIX}${MONTH_NAME}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}\\/\\d{1,2}\\/\\d{2,4})`;
    const rangeRegex = new RegExp(`(${singleDatePart})\\s*(?:-|–|—|to|through)\\s*(${singleDatePart})`, 'i');
    const rangeMatch = combined.match(rangeRegex);
    if (rangeMatch) {
      const yearInStart = rangeMatch[1].match(/(\d{4})/);
      const yearInEnd = rangeMatch[2].match(/(\d{4})/);
      const sy = yearInStart ? parseInt(yearInStart[1], 10) : (yearInEnd ? parseInt(yearInEnd[1], 10) : refYear);
      const ey = yearInEnd ? parseInt(yearInEnd[1], 10) : sy;
      startDate = startDate || parseFlexibleDate(rangeMatch[1], sy);
      endDate = endDate || parseFlexibleDate(rangeMatch[2], ey);
    }
  }

  // Pattern C: Same-month shorthand range (e.g. "Dec 10 - 14, 2026")
  if (!startDate || !endDate) {
    const sameMonthRegex = new RegExp(
      `(${MONTH_NAME})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`,
      'i'
    );
    const sm = combined.match(sameMonthRegex);
    if (sm) {
      const month = MONTHS[sm[1].toLowerCase()];
      const year = sm[4] ? parseInt(sm[4], 10) : refYear;
      if (month) {
        startDate = startDate || `${year}-${pad2(month)}-${pad2(parseInt(sm[2], 10))}`;
        endDate = endDate || `${year}-${pad2(month)}-${pad2(parseInt(sm[3], 10))}`;
      }
    }
  }

  if (startDate && !endDate) endDate = startDate;
  if (!startDate && endDate) startDate = endDate;

  if (startDate && endDate && endDate < startDate) {
    const [ey, em, ed] = endDate.split('-').map(Number);
    endDate = `${ey + 1}-${pad2(em)}-${pad2(ed)}`;
  }

  // 7. Total Earnings (prefer "Your earnings" over gross "Booking price")
  let totalPrice = 0;
  const earningsMatch =
    plainText.match(/Your\s+earnings\s*[:：]?\s*\n?\s*\$\s*([0-9]+(?:\.[0-9]{1,2})?)/i) ||
    plainText.match(/(?:Booking\s+price|Total(?:\s+Earnings|\s+Payout|\s+Price)?|Payout|Price)\s*[:：]?\s*\n?\s*\$\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (earningsMatch) {
    totalPrice = parseFloat(earningsMatch[1]);
  }

  // 8. Notes + Emergency contact
  const feedingNotes = extractField(plainText, 'Feeding(?:\\s+Instructions|\\s+Notes)?|Food');
  const medNotes = extractField(plainText, 'Medication(?:s)?|Med(?:s)?');
  const emergencyContact = extractField(plainText, 'Emergency\\s+contact');
  const careNotes = extractField(plainText, 'Special\\s+Notes?|Care\\s+Notes?|Notes');
  const specialNotes = [
    emergencyContact ? `紧急联系人：${emergencyContact}` : '',
    careNotes,
  ].filter(Boolean).join('\n');

  const confidenceFields = [
    dogName !== 'Unnamed Dog',
    ownerName !== 'Rover Client',
    Boolean(startDate),
    Boolean(endDate),
    totalPrice > 0,
  ].filter(Boolean).length;

  return {
    external_id: externalId,
    short_code: extractRoverShortLink(plainText),
    dog_name: dogName,
    dog_breed: dogBreed,
    owner_name: ownerName,
    owner_phone: ownerPhone,
    service_type: serviceType,
    status,
    start_date: startDate,
    start_time: startTime,
    end_date: endDate,
    end_time: endTime,
    total_price: totalPrice,
    currency: 'USD',
    feeding_notes: feedingNotes,
    medication_notes: medNotes,
    special_notes: specialNotes.slice(0, 800),
    raw_email_subject: subject.slice(0, 300),
    raw_email_snippet: plainText.slice(0, 1200),
    parse_confidence: Math.round((confidenceFields / 5) * 100),
    warnings: !startDate ? ['未能从邮件中识别到入住日期，请手动核对或补充 start_date / end_date'] : [],
  };
}
