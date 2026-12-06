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

function parseTime12or24(str, fallback = '09:00') {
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

function parseFlexibleDate(str, referenceYear = new Date().getFullYear()) {
  if (!str) return null;
  const cleaned = str
    .trim()
    .replace(new RegExp(`^${WEEKDAY_PREFIX}`, 'i'), '')
    .trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let m = cleaned.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  }

  // MM/DD/YYYY or MM-DD-YYYY
  m = cleaned.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${pad2(m[1])}-${pad2(m[2])}`;
  }

  // "Dec 10, 2026" or "December 10" or "Dec 10th"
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

/**
 * Extract a field value whether formatted as "Label: Value" or HTML-table multiline "Label\nValue".
 */
function extractField(plainText, labelPattern) {
  const inline = plainText.match(new RegExp(`(?:${labelPattern})\\s*[:：]\\s*([^\\n]+)`, 'i'));
  if (inline && inline[1].trim()) return inline[1].trim();

  const multiline = plainText.match(new RegExp(`(?:^|\\n)\\s*(?:${labelPattern})\\s*[:：]?\\s*\\n\\s*([^\\n]+)`, 'i'));
  if (multiline && multiline[1].trim()) return multiline[1].trim();

  return '';
}

/**
 * Checks whether an email looks like a Rover booking/stay email (not a generic chat or promo email).
 */
export function isRoverBookingEmail({ from = '', subject = '', text = '', html = '' }) {
  const fromLower = (from || '').toLowerCase();
  const subjectLower = (subject || '').toLowerCase();
  const body = (text && text.trim() ? text : stripHtml(html)).toLowerCase();

  const fromRover = fromLower.includes('rover.com') || subjectLower.includes('rover');
  if (!fromRover) return false;

  // Exclude obvious non-booking notifications (pure chat replies, marketing, reviews, payouts)
  const isNoiseSubject =
    /^(re:\s*)?(new\s+message\s+from|you\s+have\s+a\s+new\s+message|leave\s+a\s+review|review\s+for|your\s+payout|you\s+received\s+a\s+tip|rover\s+card|how\s+did\s+your\s+stay\s+go)/i.test(
      subject.trim()
    );
  if (isNoiseSubject) return false;

  const hasBookingKeyword =
    /(booking|booked|boarding|day\s*care|drop[-\s]?in|house\s+sitting|dog\s+walking|meet\s*&\s*greet|itinerary|upcoming\s+stay|stay\s+with|drop[-\s]?off|pick[-\s]?up|cancell?ed|modified|reservation|confirmed)/i.test(
      `${subject}\n${body.slice(0, 1500)}`
    );

  return hasBookingKeyword;
}

/**
 * Parse a Rover confirmation / itinerary / modification / cancellation email into a structured booking object.
 */
export function parseRoverEmail({ subject = '', text = '', html = '', from = '', messageId = '', date = null }) {
  const plainText = (text && text.trim().length > 20 ? text : stripHtml(html)).replace(/\r\n/g, '\n');
  const combined = `${subject}\n${plainText}`;
  const refYear = date ? new Date(date).getFullYear() : new Date().getFullYear();

  // 1. Status
  let status = 'confirmed';
  if (/\b(cancell?ed|declined|withdrawn)\b/i.test(subject) || /booking\s+has\s+been\s+cancell?ed/i.test(plainText)) {
    status = 'cancelled';
  } else if (/\b(new\s+request|pending\s+request|wants\s+to\s+book|booking\s+request)\b/i.test(subject)) {
    status = 'pending';
  }

  // 2. Service type
  let serviceType = 'Boarding';
  const servicePatterns = [
    [/doggy\s+day\s*care|day\s*care/i, 'Doggy Day Care'],
    [/drop[-\s]?in\s+visits?/i, 'Drop-In Visits'],
    [/house\s+sitting/i, 'House Sitting'],
    [/dog\s+walking/i, 'Dog Walking'],
    [/meet\s*(&|and)\s*greet/i, 'Meet & Greet'],
    [/dog\s+boarding|boarding/i, 'Boarding'],
  ];
  for (const [regex, label] of servicePatterns) {
    if (regex.test(combined)) {
      serviceType = label;
      break;
    }
  }

  // 3. External Booking ID / Confirmation Code
  let externalId = null;
  const idMatch =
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
  const petField = extractField(plainText, 'Pet(?:s)?|Dog(?:s)?|Pet\\s+Name|Dog\\s+Name');
  if (petField) {
    const pm = petField.match(/^([^(]+?)(?:\s*\(([^)]+)\))?$/);
    if (pm) {
      dogName = pm[1].trim().replace(/[.!,]+$/, '');
      if (pm[2]) dogBreed = pm[2].trim();
    }
  }
  if (!dogName) {
    const subjPet =
      subject.match(/(?:for|with)\s+([A-Z][a-zA-Z0-9'& -]{1,30})(?:\s+on|\s+from|\s+is|\s*\(|\s*!|$)/) ||
      combined.match(/booked\s+(?:[A-Za-z\s-]+?)\s+for\s+([A-Z][a-zA-Z'&\s]{1,30}?)(?:\s+from|\s+on|\.|!|\n|$)/i);
    if (subjPet) dogName = subjPet[1].trim();
  }
  if (!dogBreed) {
    dogBreed = extractField(plainText, 'Breed');
  }
  if (!dogName) dogName = 'Unnamed Dog';

  // 5. Owner Name & Phone
  let ownerName = extractField(plainText, 'Owner|Client|Pet\\s+Parent|Booked\\s+by');
  if (!ownerName) {
    const om =
      subject.match(/(?:with|from)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z.]+)?)(?:\s+for|\s+is|\s+booked|\s+requested|\s+cancelled|!|$)/) ||
      plainText.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z.]+)?)\s+(?:booked|has\s+booked|requested)\s+/);
    if (om) ownerName = om[1].trim();
  }
  if (!ownerName) ownerName = 'Rover Client';

  let ownerPhone = '';
  const phoneMatch = plainText.match(/(?:Phone|Tel|Mobile|Rover\s+Number)\s*[:：]?\s*(\+?1?\s*\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/i);
  if (phoneMatch) ownerPhone = phoneMatch[1].trim();

  // 6. Dates & Times (supports inline, HTML-table multiline, weekday prefixes, same-month ranges, and standalone ranges)
  let startDate = null;
  let endDate = null;
  let startTime = '09:00';
  let endTime = '18:00';

  const dropoffVal = extractField(plainText, 'Drop[-\\s]?off|Check[-\\s]?in|Start(?:\\s+Date)?|Arrival');
  const pickupVal = extractField(plainText, 'Pick[-\\s]?up|Check[-\\s]?out|End(?:\\s+Date)?|Departure');

  if (dropoffVal) {
    startDate = parseFlexibleDate(dropoffVal, refYear);
    startTime = parseTime12or24(dropoffVal, '09:00');
  }
  if (pickupVal) {
    endDate = parseFlexibleDate(pickupVal, refYear);
    endTime = parseTime12or24(pickupVal, '18:00');
  }

  // Pattern B: Full date range anywhere (e.g. "Thu, Dec 10 - Mon, Dec 14, 2026" or "Dec 10, 2026 to Dec 14, 2026" or "12/10/2026 - 12/14/2026")
  if (!startDate || !endDate) {
    const singleDatePart = `(?:${WEEKDAY_PREFIX}${MONTH_NAME}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}\\/\\d{1,2}\\/\\d{2,4})`;
    const rangeRegex = new RegExp(`(${singleDatePart})\\s*(?:-|–|—|to|through)\\s*(${singleDatePart})`, 'i');
    const rangeMatch = combined.match(rangeRegex);
    if (rangeMatch) {
      const yearInEnd = rangeMatch[2].match(/(\d{4})/);
      const y = yearInEnd ? parseInt(yearInEnd[1], 10) : refYear;
      startDate = startDate || parseFlexibleDate(rangeMatch[1], y);
      endDate = endDate || parseFlexibleDate(rangeMatch[2], y);
    }
  }

  // Pattern C: Same-month shorthand range (e.g. "Dec 10 - 14, 2026" or "December 10–14")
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

  // Pattern D: Fallback — find any standalone dates in the body
  if (!startDate) {
    const allDateMatches = combined.match(
      new RegExp(`${MONTH_NAME}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}`, 'gi')
    );
    if (allDateMatches && allDateMatches.length > 0) {
      const parsedDates = allDateMatches.map((d) => parseFlexibleDate(d, refYear)).filter(Boolean);
      if (parsedDates.length >= 2) {
        startDate = parsedDates[0];
        endDate = parsedDates[1];
      } else if (parsedDates.length === 1) {
        startDate = parsedDates[0];
        endDate = parsedDates[0];
      }
    }
  }

  if (startDate && !endDate) endDate = startDate;
  if (!startDate && endDate) startDate = endDate;

  if (startDate && endDate && endDate < startDate) {
    const [ey, em, ed] = endDate.split('-').map(Number);
    endDate = `${ey + 1}-${pad2(em)}-${pad2(ed)}`;
  }

  // 7. Total Price
  let totalPrice = 0;
  const priceMatch = plainText.match(/(?:Total(?:\s+Earnings|\s+Payout|\s+Price)?|Your\s+Earnings|Payout|Price|Total)\s*[:：]?\s*\n?\s*\$\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (priceMatch) {
    totalPrice = parseFloat(priceMatch[1]);
  }

  // 8. Notes
  const feedingNotes = extractField(plainText, 'Feeding(?:\\s+Instructions|\\s+Notes)?|Food');
  const medNotes = extractField(plainText, 'Medication(?:s)?|Med(?:s)?');
  const specialNotes = extractField(plainText, 'Special\\s+Notes?|Care\\s+Notes?|Notes');

  const confidenceFields = [
    dogName !== 'Unnamed Dog',
    ownerName !== 'Rover Client',
    Boolean(startDate),
    Boolean(endDate),
    totalPrice > 0,
  ].filter(Boolean).length;

  return {
    external_id: externalId,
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
