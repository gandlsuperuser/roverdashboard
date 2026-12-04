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

function pad2(n) {
  return String(n).padStart(2, '0');
}

function parseTime12or24(str, fallback = '09:00') {
  if (!str) return fallback;
  const m = str.trim().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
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
  const cleaned = str.trim().replace(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s*/i, '');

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

  // "Dec 10, 2026" or "December 10" or "Dec 10"
  m = cleaned.match(/([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) {
      const year = m[3] ? parseInt(m[3], 10) : referenceYear;
      return `${year}-${pad2(month)}-${pad2(parseInt(m[2], 10))}`;
    }
  }

  return null;
}

function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Checks whether an email looks like a Rover booking/stay email.
 */
export function isRoverBookingEmail({ from = '', subject = '', text = '' }) {
  const hay = `${from} ${subject}`.toLowerCase();
  const body = (text || '').toLowerCase();
  const fromRover = hay.includes('rover.com') || hay.includes('rover');
  const hasBookingKeyword =
    /(booking|booked|boarding|day care|drop-in|house sitting|dog walking|meet\s*&\s*greet|stay|drop-off|pick-up|canceled|cancelled|modified|request)/i.test(
      `${subject} ${body.slice(0, 600)}`
    );
  return fromRover && hasBookingKeyword;
}

/**
 * Parse a Rover confirmation / modification / cancellation email into a structured booking object.
 * Supports common Rover email templates as well as generic key-value email bodies.
 */
export function parseRoverEmail({ subject = '', text = '', html = '', from = '', messageId = '', date = null }) {
  const plainText = (text && text.trim().length > 0 ? text : stripHtml(html)).replace(/\r\n/g, '\n');
  const combined = `${subject}\n${plainText}`;
  const refYear = date ? new Date(date).getFullYear() : new Date().getFullYear();

  // 1. Determine status
  let status = 'confirmed';
  if (/\b(cancell?ed|declined|withdrawn)\b/i.test(subject) || /booking\s+has\s+been\s+cancell?ed/i.test(plainText)) {
    status = 'cancelled';
  } else if (/\b(new\s+request|pending\s+request|wants\s+to\s+book)\b/i.test(subject)) {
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
    combined.match(/rover\.com\/(?:members\/[^/]+\/)?stays\/([A-Za-z0-9_-]+)/i);
  if (idMatch) {
    externalId = `ROVER-${idMatch[1].toUpperCase()}`;
  } else if (messageId) {
    externalId = `EMAIL-${crypto.createHash('sha1').update(messageId).digest('hex').slice(0, 12).toUpperCase()}`;
  } else {
    externalId = `EMAIL-${crypto.createHash('sha1').update(`${subject}|${plainText.slice(0, 200)}`).digest('hex').slice(0, 12).toUpperCase()}`;
  }

  // 4. Dog Name(s) & Breed
  let dogName = '';
  let dogBreed = '';
  const dogExplicit =
    plainText.match(/(?:Pet(?:s)?|Dog(?:s)?|Pet\s+Name|Dog\s+Name)\s*[:：]\s*([^\n(]+?)(?:\s*\(([^)]+)\))?(?:\n|$)/i) ||
    subject.match(/(?:for|with)\s+([A-Z][a-zA-Z0-9' -]{1,30})(?:\s+on|\s+from|\s*\(|\s*!|$)/);
  if (dogExplicit) {
    dogName = dogExplicit[1].trim().replace(/[.!,]+$/, '');
    if (dogExplicit[2]) dogBreed = dogExplicit[2].trim();
  }
  if (!dogBreed) {
    const breedMatch = plainText.match(/(?:Breed)\s*[:：]\s*([^\n]+)/i);
    if (breedMatch) dogBreed = breedMatch[1].trim();
  }
  if (!dogName) {
    // Fallback: "Sarah booked Boarding for Max"
    const m = combined.match(/booked\s+(?:[A-Za-z\s-]+?)\s+for\s+([A-Z][a-zA-Z'&\s]{1,30}?)(?:\s+from|\s+on|\.|!|\n|$)/i);
    if (m) dogName = m[1].trim();
  }
  if (!dogName) dogName = 'Unnamed Dog';

  // 5. Owner Name & Phone
  let ownerName = '';
  const ownerExplicit =
    plainText.match(/(?:Owner|Client|Pet\s+Parent|Booked\s+by)\s*[:：]\s*([^\n]+)/i) ||
    subject.match(/(?:from|with)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z.]+)?)\s+(?:is\s+confirmed|booked|requested|cancelled)/i) ||
    plainText.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z.]+)?)\s+(?:booked|has\s+booked|requested)\s+/);
  if (ownerExplicit) {
    ownerName = ownerExplicit[1].trim();
  }
  if (!ownerName) ownerName = 'Rover Client';

  let ownerPhone = '';
  const phoneMatch = plainText.match(/(?:Phone|Tel|Mobile|Rover\s+Number)\s*[:：]?\s*(\+?1?\s*\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/i);
  if (phoneMatch) ownerPhone = phoneMatch[1].trim();

  // 6. Dates & Times
  let startDate = null;
  let endDate = null;
  let startTime = '09:00';
  let endTime = '18:00';

  // Pattern A: Drop-off / Pick-up lines
  const dropoffLine = plainText.match(/(?:Drop[-\s]?off|Check[-\s]?in|Start(?:\s+Date)?|Arrival)\s*[:：]\s*([^\n]+)/i);
  const pickupLine = plainText.match(/(?:Pick[-\s]?up|Check[-\s]?out|End(?:\s+Date)?|Departure)\s*[:：]\s*([^\n]+)/i);

  if (dropoffLine) {
    startDate = parseFlexibleDate(dropoffLine[1], refYear);
    const t = dropoffLine[1].match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})/i);
    if (t) startTime = parseTime12or24(t[1], '09:00');
  }
  if (pickupLine) {
    endDate = parseFlexibleDate(pickupLine[1], refYear);
    const t = pickupLine[1].match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})/i);
    if (t) endTime = parseTime12or24(t[1], '18:00');
  }

  // Pattern B: Date range "Dec 10, 2026 - Dec 14, 2026" or "Dates: Dec 10 - Dec 14, 2026"
  if (!startDate || !endDate) {
    const rangeMatch = combined.match(
      /(?:Dates?|Stay)\s*[:：]?\s*([A-Za-z]{3,9}\.?\s+\d{1,2}(?:,?\s+\d{4})?|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})\s*(?:-|–|—|to|through)\s*([A-Za-z]{3,9}\.?\s+\d{1,2}(?:,?\s+\d{4})?|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})/i
    );
    if (rangeMatch) {
      const yearInEnd = rangeMatch[2].match(/(\d{4})/);
      const y = yearInEnd ? parseInt(yearInEnd[1], 10) : refYear;
      startDate = startDate || parseFlexibleDate(rangeMatch[1], y);
      endDate = endDate || parseFlexibleDate(rangeMatch[2], y);
    }
  }

  // Fallback if single date found (e.g., Day Care)
  if (startDate && !endDate) endDate = startDate;
  if (!startDate && endDate) startDate = endDate;

  // Handle year rollover (e.g., Dec 29 -> Jan 3)
  if (startDate && endDate && endDate < startDate) {
    const [ey, em, ed] = endDate.split('-').map(Number);
    endDate = `${ey + 1}-${pad2(em)}-${pad2(ed)}`;
  }

  // 7. Total Price
  let totalPrice = 0;
  const priceMatch = plainText.match(/(?:Total(?:\s+Earnings|\s+Payout|\s+Price)?|Your\s+Earnings|Payout|Price)\s*[:：]?\s*\$\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  if (priceMatch) {
    totalPrice = parseFloat(priceMatch[1]);
  }

  // 8. Notes (Feeding / Medication / Care notes)
  const feedingMatch = plainText.match(/(?:Feeding(?:\s+Instructions|\s+Notes)?|Food)\s*[:：]\s*([^\n]+)/i);
  const medMatch = plainText.match(/(?:Medication(?:s)?|Med(?:s)?)\s*[:：]\s*([^\n]+)/i);
  const notesMatch = plainText.match(/(?:Special\s+Notes?|Care\s+Notes?|Message|Notes)\s*[:：]\s*([^\n]+(?:\n(?![A-Z][a-z]+\s*[:：])[^\n]+)*)/i);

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
    feeding_notes: feedingMatch ? feedingMatch[1].trim() : '',
    medication_notes: medMatch ? medMatch[1].trim() : '',
    special_notes: notesMatch ? notesMatch[1].trim().slice(0, 800) : '',
    raw_email_subject: subject.slice(0, 300),
    raw_email_snippet: plainText.slice(0, 1200),
    parse_confidence: Math.round((confidenceFields / 5) * 100),
    warnings: !startDate ? ['未能从邮件中识别到入住日期，请手动核对或补充 start_date / end_date'] : [],
  };
}
