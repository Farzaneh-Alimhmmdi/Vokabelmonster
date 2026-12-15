import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyReminderIcs } from '../js/ics.js';

process.env.TZ = 'UTC';
const originalDate = globalThis.Date;
function withNow(iso, run) {
  const timestamp = originalDate.parse(iso);
  class FixedDate extends originalDate {
    constructor(...args) {
      super(...(args.length ? args : [timestamp]));
    }
    static now() { return timestamp; }
  }
  globalThis.Date = FixedDate;
  try { return run(); } finally { globalThis.Date = originalDate; }
}

test('builds a CRLF iCalendar daily event with Persian text and alarm', () => {
  const ics = withNow('2026-04-12T10:00:00.000Z', () => buildDailyReminderIcs({
    time: '19:00',
    url: 'https://example.test/app/',
  }));
  assert.ok(ics.includes('\r\n'));
  assert.ok(!/(^|[^\r])\n/.test(ics));
  assert.match(ics, /BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/Vokabelmonster\/\/EN/);
  const unfolded = ics.replace(/\r\n[ \t]/g, '');
  assert.match(unfolded, /RRULE:FREQ=DAILY/);
  assert.ok(unfolded.includes('DESCRIPTION:کلمه‌های امروز منتظرت هستند\\nHeute warten deine Vokabeln auf dich.'));
  assert.match(unfolded, /DTSTAMP:\d{8}T\d{6}Z/);
  assert.match(unfolded, /ACTION:DISPLAY\r\nTRIGGER:PT0S/);
  assert.match(unfolded, /URL:https:\/\/example\.test\/app\//);
});

test('folds lines at no more than 75 UTF-8 octets without splitting characters', () => {
  const ics = buildDailyReminderIcs({ time: '19:00', description: 'واژه '.repeat(40), title: '🧌'.repeat(30) });
  for (const line of ics.split('\r\n').filter(Boolean)) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `${Buffer.byteLength(line, 'utf8')} octets: ${line}`);
  }
  assert.match(ics, /\r\n /);
});

test('escapes backslash, comma, semicolon, and newlines in text values', () => {
  const ics = buildDailyReminderIcs({
    time: '19:00',
    title: 'A,B; C\\D\nE',
    description: 'one,two;three\\four\nfive',
  });
  assert.ok(ics.includes('SUMMARY:A\\,B\\; C\\\\D\\nE'));
  assert.ok(ics.includes('DESCRIPTION:one\\,two\\;three\\\\four\\nfive'));
  assert.equal((ics.match(/DESCRIPTION:one/g) || []).length, 2);
});

test('uses the next local occurrence when the chosen time is before or after now', () => {
  const before = withNow('2026-04-12T19:01:00.000Z', () => buildDailyReminderIcs({ time: '19:00' }));
  const after = withNow('2026-04-12T18:59:00.000Z', () => buildDailyReminderIcs({ time: '19:00' }));
  assert.match(before, /DTSTART:20260413T190000/);
  assert.match(before, /DTEND:20260413T191000/);
  assert.match(after, /DTSTART:20260412T190000/);
  assert.match(after, /DTEND:20260412T191000/);
  assert.doesNotMatch(after, /DTSTART;TZID=/);
  assert.doesNotMatch(after, /DTSTART:.*Z/);
});

test('UID is stable by default and can be explicitly supplied', () => {
  const first = buildDailyReminderIcs({ time: '19:00' });
  const second = buildDailyReminderIcs({ time: '08:30' });
  assert.equal(first.match(/UID:(.*)/)[1], second.match(/UID:(.*)/)[1]);
  assert.ok(buildDailyReminderIcs({ time: '19:00', uid: 'custom@example.test' }).includes('UID:custom@example.test'));
});

test('rejects malformed times', () => {
  assert.throws(() => buildDailyReminderIcs({ time: '24:00' }), /HH:MM/);
  assert.throws(() => buildDailyReminderIcs({ time: '9:00' }), /HH:MM/);
});
