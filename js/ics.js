const DEFAULT_TITLE = '🧌 Vokabelmonster: Zeit für Vokabeln!';
const DEFAULT_DESCRIPTION = 'کلمه‌های امروز منتظرت هستند\nHeute warten deine Vokabeln auf dich.';
const DEFAULT_UID = 'daily-reminder@vokabelmonster';

function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function foldLine(line) {
  const chunks = [];
  let chunk = '';
  let bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > 75) {
      chunks.push(chunk);
      chunk = ' ';
      bytes = 1;
    }
    chunk += character;
    bytes += size;
  }
  chunks.push(chunk);
  return chunks.join('\r\n');
}

function formatLocalDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
}

function formatUtcStamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildDailyReminderIcs({
  time,
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
  url = '',
  uid = DEFAULT_UID,
} = {}) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(time ?? ''));
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new TypeError('time must be a valid HH:MM time.');
  }

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(match[1]), Number(match[2]), 0, 0);
  if (start.getTime() <= now.getTime()) start.setDate(start.getDate() + 1);
  const end = new Date(start.getTime());
  end.setMinutes(end.getMinutes() + 10);
  const safeUrl = String(url ?? '').replace(/[\r\n]/g, '');
  const alarmText = escapeText(description);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vokabelmonster//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${String(uid || DEFAULT_UID).replace(/[\r\n]/g, '')}`,
    `DTSTAMP:${formatUtcStamp(now)}`,
    `DTSTART:${formatLocalDateTime(start)}`,
    `DTEND:${formatLocalDateTime(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${alarmText}`,
    `URL:${safeUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:PT0S',
    `DESCRIPTION:${alarmText}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
