import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseWorkbook } from '../lib/validate.js';
import { applyReply, reminderDue, allocate, buildReport } from '../lib/rules.js';
import { stripQuoted, readWithKeywords, canonicalDiet } from '../lib/reader.js';
import { makeXlsx, guestRows, EVENT_ROW, EVENT_HEAD, GUEST_HEAD } from './fixtures.js';

const has = (errors, re) => assert.ok(errors.some((e) => re.test(e)), `expected an error matching ${re}, got: ${JSON.stringify(errors)}`);

// ---------- Input checks ----------
test('the provided template is accepted', async () => {
  const p = 'C:/Users/m s i/Downloads/BasilBrass_Input_Template.xlsx';
  if (!fs.existsSync(p)) return;
  const r = await parseWorkbook(fs.readFileSync(p));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.event.event_id, 'EV-01');
  assert.equal(r.event.capacity, 60);
  assert.equal(r.guests[0].vip, true);
});

test('valid file parses every field', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: guestRows(5, 2) }));
  assert.equal(r.ok, true);
  assert.equal(r.guests.length, 5);
  assert.deepEqual(r.guests.map((g) => g.vip), [false, true, false, true, false]);
  assert.equal(r.event.reminder_gap_min, 15);
  assert.equal(r.event.window_min, 45);
});

test('not an Excel file', async () => {
  const r = await parseWorkbook(Buffer.from('hello, this is a csv,file'));
  assert.equal(r.ok, false); has(r.errors, /could not be read as an Excel/);
});
test('empty file', async () => { const r = await parseWorkbook(Buffer.alloc(0)); assert.equal(r.ok, false); });
test('missing Event sheet', async () => { const r = await parseWorkbook(await makeXlsx({ eventSheet: null })); has(r.errors, /"Event" sheet is missing/); });
test('missing Guests sheet', async () => { const r = await parseWorkbook(await makeXlsx({ guestSheet: null })); has(r.errors, /"Guests" sheet is missing/); });
test('sheet names are case and space tolerant', async () => {
  const r = await parseWorkbook(await makeXlsx({ guestSheet: ' guests ', eventSheet: 'EVENT' })); assert.equal(r.ok, true, r.errors.join());
});
test('empty guest list', async () => { const r = await parseWorkbook(await makeXlsx({ guests: [] })); has(r.errors, /guest list is empty/); });
test('guest with no email', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', 'a@x.com', 'No'], ['G002', 'B', '', 'Yes']] }));
  has(r.errors, /G002 has no email/);
});
test('guest with invalid email', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', 'not-an-email', 'No']] })); has(r.errors, /invalid email/);
});
test('duplicate guest id and email', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', 'a@x.com', 'No'], ['G001', 'B', 'a@x.com', 'No']] }));
  has(r.errors, /appears more than once/); has(r.errors, /used by more than one guest/);
});
test('bad VIP value', async () => { const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', 'a@x.com', 'Sometimes']] })); has(r.errors, /must be Yes or No/); });
test('missing guest column', async () => { const r = await parseWorkbook(await makeXlsx({ guestHead: ['guest_id', 'name', 'vip'], guests: [['G001', 'A', 'No']] })); has(r.errors, /missing column\(s\): email/); });
test('event with no host email', async () => { const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', 60, '', 15, 45]] })); has(r.errors, /no host_email/); });
test('event with invalid host email', async () => { const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', 60, 'host@', 15, 45]] })); has(r.errors, /not a valid email/); });
test('event with no event id', async () => { const r = await parseWorkbook(await makeXlsx({ event: [['', 'X', 60, 'h@x.com', 15, 45]] })); has(r.errors, /no event_id/); });
test('event row missing', async () => { const r = await parseWorkbook(await makeXlsx({ event: [] })); has(r.errors, /no event row/); });
test('two event rows', async () => { const r = await parseWorkbook(await makeXlsx({ event: [EVENT_ROW, EVENT_ROW] })); has(r.errors, /exactly one event row/); });
test('capacity zero, negative, text, decimal', async () => {
  for (const cap of [0, -5, 'sixty', 12.5]) {
    const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', cap, 'h@x.com', 15, 45]] }));
    has(r.errors, /venue_capacity/);
  }
});
test('window and gap must be positive whole numbers', async () => {
  const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', 60, 'h@x.com', 'soon', 0]] }));
  has(r.errors, /reminder_gap_minutes/); has(r.errors, /rsvp_window_minutes/);
});
test('long window and gap >= window are warnings, not errors', async () => {
  const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', 60, 'h@x.com', 200, 180]] }));
  assert.equal(r.ok, true); assert.equal(r.warnings.length >= 2, true);
});
test('blank rows between guests are ignored', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', 'a@x.com', 'No'], [null, null, null, null], ['G002', 'B', 'b@x.com', 'yes']] }));
  assert.equal(r.ok, true); assert.equal(r.guests.length, 2);
});
test('capacity given as text "60" is accepted', async () => {
  const r = await parseWorkbook(await makeXlsx({ event: [['EV-01', 'X', '60', 'h@x.com', '15', '45']] })); assert.equal(r.ok, true);
});

// ---------- Rules ----------
const g0 = { id: 1, state: 'invited', clarify_sent: false, do_not_email: false, opted_out: false, replied_at: null };
const t = (m) => new Date(Date.UTC(2026, 10, 30, 10, m));

test('yes with wife = attending, 1 plus-one', () => {
  const r = applyReply(g0, { attendance: 'yes', plus_ones: 1, dietary: [], opt_out: false }, t(1));
  assert.equal(r.patch.state, 'attending'); assert.equal(r.patch.plus_ones, 1); assert.equal(r.sendClarify, false);
});
test('no = declined and never emailed again', () => {
  const r = applyReply(g0, { attendance: 'no', plus_ones: null, dietary: [], opt_out: false }, t(1));
  assert.equal(r.patch.state, 'declined'); assert.equal(r.patch.do_not_email, true);
});
test('opt-out wins even with yes', () => {
  const r = applyReply(g0, { attendance: 'yes', plus_ones: 0, dietary: [], opt_out: true }, t(1));
  assert.equal(r.patch.state, 'opted_out'); assert.equal(r.patch.do_not_email, true);
});
test('maybe → one clarifying email; maybe again → not attending', () => {
  const a = applyReply(g0, { attendance: 'maybe', plus_ones: null, dietary: [], opt_out: false }, t(1));
  assert.equal(a.sendClarify, true); assert.equal(a.patch.state, 'clarifying');
  const b = applyReply({ ...g0, ...a.patch }, { attendance: 'unclear', plus_ones: null, dietary: [], opt_out: false }, t(2));
  assert.equal(b.sendClarify, false); assert.equal(b.patch.state, 'unclear_final'); assert.equal(b.patch.do_not_email, true);
});
test('maybe then clear yes after clarifying → attending', () => {
  const a = applyReply(g0, { attendance: 'maybe', plus_ones: null, dietary: [], opt_out: false }, t(1));
  const b = applyReply({ ...g0, ...a.patch }, { attendance: 'yes', plus_ones: 0, dietary: [], opt_out: false }, t(2));
  assert.equal(b.patch.state, 'attending');
});
test('impossible plus-ones (40) is treated as unclear', () => {
  const r = applyReply(g0, { attendance: 'yes', plus_ones: 40, dietary: [], opt_out: false }, t(1));
  assert.equal(r.patch.state, 'clarifying');
});
test('attending guest who writes again keeps their place in the reply order', () => {
  const first = { ...g0, state: 'attending', replied_at: t(1) };
  const r = applyReply(first, { attendance: 'yes', plus_ones: 1, dietary: [{ requirement: 'Vegan', count: 1 }], opt_out: false }, t(9));
  assert.equal(r.patch.replied_at, first.replied_at);
});
test('opted-out guest stays un-emailable even if they later say yes', () => {
  const r = applyReply({ ...g0, state: 'opted_out', opted_out: true, do_not_email: true }, { attendance: 'yes', plus_ones: 0, dietary: [], opt_out: false }, t(5));
  assert.equal(r.patch.do_not_email, true);
});

const run = { status: 'active', reminder_gap_min: 15, closes_at: t(45) };
test('reminder due only after the gap, max 2, never after close or to decliners', () => {
  const g = { ...g0, reminders_sent: 0, last_email_at: t(0) };
  assert.equal(reminderDue(g, run, t(14)), false);
  assert.equal(reminderDue(g, run, t(15)), true);
  assert.equal(reminderDue({ ...g, reminders_sent: 2 }, run, t(40)), false);
  assert.equal(reminderDue(g, run, t(46)), false);
  assert.equal(reminderDue({ ...g, state: 'declined', do_not_email: true }, run, t(20)), false);
  assert.equal(reminderDue({ ...g, state: 'attending' }, run, t(20)), false);
});

const G = (id, extra) => ({ id, guest_id: `G00${id}`, row_order: id, vip: false, state: 'attending', plus_ones: 0, replied_at: t(id), dietary: [], ...extra });
test('capacity: VIPs first, then reply order; overflow waitlisted', () => {
  const guests = [G(1, { plus_ones: 1 }), G(2), G(3, { vip: true, replied_at: t(30), plus_ones: 1 }), G(4)];
  const res = Object.fromEntries(allocate(guests, 4).map((r) => [r.id, r]));
  assert.equal(res[3].final_status, 'ATTENDING'); assert.equal(res[3].seats, 2); // VIP replied last but goes first
  assert.equal(res[1].final_status, 'ATTENDING'); assert.equal(res[1].seats, 2);
  assert.equal(res[2].final_status, 'WAITLISTED'); assert.equal(res[4].final_status, 'WAITLISTED');
});
test('capacity exactly full', () => {
  const res = allocate([G(1, { plus_ones: 2 }), G(2)], 4);
  assert.deepEqual(res.map((r) => r.final_status), ['ATTENDING', 'ATTENDING']);
});
test('a party too big for the last seats is waitlisted; a smaller later party still fits', () => {
  const res = allocate([G(1, { plus_ones: 1 }), G(2, { plus_ones: 2 }), G(3)], 3);
  assert.deepEqual(res.map((r) => r.final_status), ['ATTENDING', 'WAITLISTED', 'ATTENDING']);
});
test('no reply → NO_REPLY; VIP no reply → escalate; declined/unclear → DECLINED', () => {
  const res = allocate([G(1, { state: 'invited' }), G(2, { state: 'invited', vip: true }), G(3, { state: 'declined' }), G(4, { state: 'unclear_final' }), G(5, { state: 'clarifying' }), G(6, { state: 'opted_out' })], 10);
  assert.deepEqual(res.map((r) => r.final_status), ['NO_REPLY', 'NO_REPLY', 'DECLINED', 'DECLINED', 'DECLINED', 'DECLINED']);
  assert.deepEqual(res.map((r) => r.escalate), [false, true, false, false, false, false]);
});
test('report format matches the brief', () => {
  const guests = [
    { ...G(1, { plus_ones: 1, dietary: [{ requirement: 'Vegetarian', count: 2 }] }), final_status: 'ATTENDING', seats: 2 },
    { ...G(2), final_status: 'DECLINED', seats: 0 },
    { ...G(3, { dietary: [{ requirement: 'Vegan', count: 1 }] }), final_status: 'WAITLISTED', seats: 0 },
    { ...G(4, { dietary: [{ requirement: 'Vegetarian', count: 1 }] }), final_status: 'ATTENDING', seats: 1 },
  ];
  const r = buildReport({ capacity: 60 }, guests);
  assert.deepEqual(r.lines, ['G001 | ATTENDING | 2', 'G002 | DECLINED | 0', 'G003 | WAITLISTED | 0', 'G004 | ATTENDING | 1']);
  assert.equal(r.total, 3);
  assert.deepEqual(r.dietary, [{ requirement: 'Vegetarian', count: 3 }]); // waitlisted guest's needs not counted
  assert.match(r.text, /TOTAL HEADCOUNT: 3/);
});

// ---------- Reader helpers ----------
test('quoted history is stripped', () => {
  const s = stripQuoted('Yes, coming with my wife.\n\nOn Mon, 30 Nov 2026 at 10:00, Basil & Brass <x@gmail.com> wrote:\n> Are you coming?\n> dietary?');
  assert.equal(s, 'Yes, coming with my wife.');
});
test('keyword reader: clear yes with wife', () => {
  const r = readWithKeywords('Yes! Will bring my wife. She is vegetarian.');
  assert.equal(r.attendance, 'yes'); assert.equal(r.plus_ones, 1); assert.equal(r.dietary[0].requirement, 'Vegetarian');
});
test('keyword reader: decline, maybe, opt-out, mixed', () => {
  assert.equal(readWithKeywords("Sorry, can't make it").attendance, 'no');
  assert.equal(readWithKeywords('maybe, let me check').attendance, 'maybe');
  assert.equal(readWithKeywords('Please stop emailing me').opt_out, true);
  assert.equal(readWithKeywords('yes no').attendance, 'unclear');
  assert.equal(readWithKeywords('what is the dress code?').attendance, 'unclear');
});
test('dietary labels are normalised', () => {
  assert.equal(canonicalDiet('veg'), 'Vegetarian');
  assert.equal(canonicalDiet('non veg'), 'Non-vegetarian');
  assert.equal(canonicalDiet('GLUTEN FREE'), 'Gluten-free');
  assert.equal(canonicalDiet('peanut allergy'), 'Nut allergy');
});

test('reserved test domains are recorded, not sent', async () => {
  const { undeliverableTestAddress } = await import('../lib/mail.js');
  assert.equal(undeliverableTestAddress('neha.joshi@example.com'), true);
  assert.equal(undeliverableTestAddress('a@foo.test'), true);
  assert.equal(undeliverableTestAddress('asree5729+guest1@gmail.com'), false);
});

// ---------- More negative / edge inputs ----------
test('columns in a different order and with capitals are still read', async () => {
  const r = await parseWorkbook(await makeXlsx({
    guestHead: ['Email', 'VIP', 'Guest ID', 'Name'], guests: [['A@X.COM ', 'yes', 'G001', 'A']],
    eventHead: ['Host Email', 'Event ID', 'RSVP Window Minutes', 'Venue Capacity', 'Reminder Gap Minutes', 'Event Name'],
    event: [['h@x.com', 'EV-9', 45, 60, 15, 'X']],
  }));
  assert.equal(r.ok, true, r.errors.join());
  assert.equal(r.guests[0].email, 'a@x.com'); assert.equal(r.guests[0].vip, true); assert.equal(r.event.capacity, 60);
});
test('sheets with the wrong names are reported as missing', async () => {
  const r = await parseWorkbook(await makeXlsx({ guestSheet: 'Sheet1', eventSheet: 'Sheet2' }));
  has(r.errors, /"Guests" sheet is missing/); has(r.errors, /"Event" sheet is missing/);
});
test('header row missing entirely', async () => {
  const r = await parseWorkbook(await makeXlsx({ guestHead: null, guests: [['G001', 'A', 'a@x.com', 'No']] }));
  assert.equal(r.ok, false); has(r.errors, /missing column/);
});
test('Guests sheet completely empty', async () => {
  const r = await parseWorkbook(await makeXlsx({ guestHead: null, guests: [] })); has(r.errors, /Guests" sheet is empty/);
});
test('Event sheet completely empty', async () => {
  const r = await parseWorkbook(await makeXlsx({ eventHead: null, event: [] })); has(r.errors, /Event" sheet is empty/);
});
test('guest row with no guest_id', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['', 'A', 'a@x.com', 'No']] })); has(r.errors, /has no guest_id/);
});
test('negative window and text gap', async () => {
  const r = await parseWorkbook(await makeXlsx({ event: [['EV-1', 'X', 10, 'h@x.com', 'ten', -5]] }));
  has(r.errors, /reminder_gap_minutes "ten"/); has(r.errors, /rsvp_window_minutes "-5"/);
});
test('more than 500 guests is refused', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: guestRows(501) })); has(r.errors, /limit is 500/);
});
test('every problem is reported at once, not just the first', async () => {
  const r = await parseWorkbook(await makeXlsx({ guests: [['G001', 'A', '', 'maybe']], event: [['', 'X', 0, '', 0, 0]] }));
  assert.ok(r.errors.length >= 6, JSON.stringify(r.errors));
});
test('a reply that only gives dietary info is unclear (asks to clarify)', () => {
  const r = applyReply(g0, { attendance: 'unclear', plus_ones: null, dietary: [{ requirement: 'Vegan', count: 1 }], opt_out: false }, t(1));
  assert.equal(r.sendClarify, true);
});
test('everyone over capacity: VIP seated, rest waitlisted, total never above capacity', () => {
  const res = allocate([G(1, { plus_ones: 3 }), G(2, { vip: true, plus_ones: 1 }), G(3, { plus_ones: 2 })], 2);
  assert.deepEqual(res.map((r) => r.final_status), ['WAITLISTED', 'ATTENDING', 'WAITLISTED']);
  assert.equal(res.reduce((s, r) => s + r.seats, 0), 2);
});
test('two silent VIPs → two separate escalations', () => {
  const res = allocate([G(1, { state: 'invited', vip: true }), G(2, { state: 'invited', vip: true })], 5);
  assert.deepEqual(res.map((r) => r.escalate), [true, true]);
});

// ---------- Send-error classification ----------
import { classifySendError } from '../lib/mail.js';
test('Gmail daily limit is a quota pause, not a bad address', () => {
  assert.equal(classifySendError(550, '550-5.4.5 Daily user sending limit exceeded. For more information on Gmail'), 'quota');
});
test('a spam/policy refusal is "blocked", not a bad address', () => {
  assert.equal(classifySendError(550, '550 5.7.1 Message rejected. For more information, go to https://support.google.com/mail/answer/69585'), 'blocked');
});
test('a nonexistent mailbox is a bad address', () => {
  assert.equal(classifySendError(550, "550-5.1.1 The email account that you tried to reach does not exist."), 'address');
});
test('timeouts and 4xx are transient', () => {
  assert.equal(classifySendError(421, '421 4.3.0 Temporary System Problem'), 'transient');
  assert.equal(classifySendError(0, 'Connection timeout'), 'transient');
});
