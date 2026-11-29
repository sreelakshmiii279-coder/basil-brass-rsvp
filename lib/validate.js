// Reads the uploaded Excel file and checks it before anything is sent to anyone.
// Returns { ok, event, guests, errors, warnings }. Every error is a sentence the host can act on.
import ExcelJS from 'exceljs';

export const LIMITS = { maxGuests: 500, maxPlusOnes: 5, maxWindowMin: 7 * 24 * 60 };
const EMAIL = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[A-Za-z]{2,}$/;

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[\s\-.]+/g, '_');

const SHEETS = {
  guests: ['guests', 'guest', 'guest_list', 'guestlist'],
  event: ['event', 'events', 'event_details', 'details'],
};
const GUEST_COLS = {
  guest_id: ['guest_id', 'id', 'guestid', 'guest'],
  name: ['name', 'guest_name', 'full_name'],
  email: ['email', 'email_id', 'e_mail', 'email_address', 'mail'],
  vip: ['vip', 'is_vip'],
};
const EVENT_COLS = {
  event_id: ['event_id', 'eventid', 'id'],
  event_name: ['event_name', 'name', 'event'],
  venue_capacity: ['venue_capacity', 'capacity'],
  host_email: ['host_email', 'host', 'host_email_id'],
  reminder_gap_minutes: ['reminder_gap_minutes', 'reminder_gap', 'reminder_minutes', 'reminder_gap_mins'],
  rsvp_window_minutes: ['rsvp_window_minutes', 'rsvp_window', 'window_minutes', 'rsvp_window_mins'],
};

/** Plain text from any ExcelJS cell value (hyperlinks, rich text, formulas, dates). */
export function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString();
    if ('result' in v) return cellText(v.result);
    if ('text' in v) return cellText(v.text);
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('hyperlink' in v) return String(v.hyperlink).replace(/^mailto:/i, '');
    if ('error' in v) return '';
  }
  return String(v).trim();
}

function findSheet(wb, names) {
  return wb.worksheets.find((ws) => names.includes(norm(ws.name)));
}

/** Rows as arrays of text, skipping fully blank rows. The first non-blank row is the header. */
function readRows(ws) {
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = [];
    for (let c = 1; c <= Math.max(row.cellCount, ws.columnCount); c++) vals.push(cellText(row.getCell(c).value));
    if (vals.some((v) => v !== '')) rows.push(vals);
  });
  return rows;
}

function mapHeader(header, spec) {
  const idx = {};
  const h = header.map(norm);
  for (const [key, aliases] of Object.entries(spec)) {
    const i = h.findIndex((x) => aliases.includes(x));
    if (i >= 0) idx[key] = i;
  }
  return idx;
}

function wholeNumber(raw) {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (s === '') return { missing: true };
  const n = Number(s);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { bad: true };
  return { n };
}

function vipValue(raw) {
  const s = norm(raw);
  if (['yes', 'y', 'true', '1', 'vip'].includes(s)) return true;
  if (['no', 'n', 'false', '0', ''].includes(s)) return false;
  return null;
}

export async function parseWorkbook(buffer) {
  const errors = [];
  const warnings = [];
  const wb = new ExcelJS.Workbook();
  try {
    if (!buffer || buffer.length === 0) throw new Error('empty');
    await wb.xlsx.load(buffer);
  } catch {
    return { ok: false, errors: ['The file could not be read as an Excel (.xlsx) workbook. Please upload the Basil & Brass template saved as .xlsx.'], warnings };
  }

  const gs = findSheet(wb, SHEETS.guests);
  const es = findSheet(wb, SHEETS.event);
  if (!gs) errors.push(`The "Guests" sheet is missing. Sheets found: ${wb.worksheets.map((w) => `"${w.name}"`).join(', ') || 'none'}.`);
  if (!es) errors.push(`The "Event" sheet is missing. Sheets found: ${wb.worksheets.map((w) => `"${w.name}"`).join(', ') || 'none'}.`);

  // ----- Event sheet -----
  let event = null;
  if (es) {
    const rows = readRows(es);
    if (rows.length === 0) errors.push('The "Event" sheet is empty. It needs a header row and one row of event details.');
    else {
      const idx = mapHeader(rows[0], EVENT_COLS);
      const missingCols = Object.keys(EVENT_COLS).filter((k) => idx[k] == null && k !== 'event_name');
      if (missingCols.length) errors.push(`The "Event" sheet is missing column(s): ${missingCols.join(', ')}.`);
      const data = rows.slice(1);
      if (data.length === 0) errors.push('The "Event" sheet has no event row under the header.');
      else if (data.length > 1) errors.push(`The "Event" sheet must have exactly one event row; it has ${data.length}.`);
      if (data.length >= 1 && !missingCols.length) {
        const r = data[0];
        const get = (k) => (idx[k] == null ? '' : r[idx[k]] ?? '');
        event = {
          event_id: String(get('event_id')).trim(),
          event_name: String(get('event_name')).trim(),
          host_email: String(get('host_email')).trim().toLowerCase(),
        };
        if (!event.event_id) errors.push('The event has no event_id.');
        if (!event.host_email) errors.push('The event has no host_email, so there is nobody to report to.');
        else if (!EMAIL.test(event.host_email)) errors.push(`The host_email "${event.host_email}" is not a valid email address.`);

        const cap = wholeNumber(get('venue_capacity'));
        if (cap.missing) errors.push('venue_capacity is empty. It must be a whole number above 0.');
        else if (cap.bad || cap.n <= 0) errors.push(`venue_capacity "${get('venue_capacity')}" must be a whole number above 0.`);
        else event.capacity = cap.n;

        const gap = wholeNumber(get('reminder_gap_minutes'));
        if (gap.missing) errors.push('reminder_gap_minutes is empty. It must be a whole number of minutes above 0.');
        else if (gap.bad || gap.n <= 0) errors.push(`reminder_gap_minutes "${get('reminder_gap_minutes')}" must be a whole number of minutes above 0.`);
        else event.reminder_gap_min = gap.n;

        const win = wholeNumber(get('rsvp_window_minutes'));
        if (win.missing) errors.push('rsvp_window_minutes is empty. It must be a whole number of minutes above 0.');
        else if (win.bad || win.n <= 0) errors.push(`rsvp_window_minutes "${get('rsvp_window_minutes')}" must be a whole number of minutes above 0.`);
        else if (win.n > LIMITS.maxWindowMin) errors.push(`rsvp_window_minutes ${win.n} is longer than 7 days.`);
        else event.window_min = win.n;

        if (event.window_min && event.window_min > 120) warnings.push(`The RSVP window is ${event.window_min} minutes; the owner expects the final headcount within 2 hours.`);
        if (event.window_min && event.reminder_gap_min && event.reminder_gap_min >= event.window_min)
          warnings.push('The reminder gap is as long as the RSVP window, so no reminders will go out before it closes.');
      }
    }
  }

  // ----- Guests sheet -----
  const guests = [];
  if (gs) {
    const rows = readRows(gs);
    if (rows.length === 0) errors.push('The "Guests" sheet is empty. The guest list needs a header row and at least one guest.');
    else {
      const idx = mapHeader(rows[0], GUEST_COLS);
      const missingCols = ['guest_id', 'email'].filter((k) => idx[k] == null);
      if (missingCols.length) errors.push(`The "Guests" sheet is missing column(s): ${missingCols.join(', ')}.`);
      const data = rows.slice(1);
      if (data.length === 0) errors.push('The guest list is empty: the "Guests" sheet has no guest rows.');
      if (data.length > LIMITS.maxGuests) errors.push(`The guest list has ${data.length} guests; the limit is ${LIMITS.maxGuests}.`);
      if (!missingCols.length && data.length && data.length <= LIMITS.maxGuests) {
        const seenIds = new Map();
        const seenEmails = new Map();
        data.forEach((r, i) => {
          const rowNo = i + 2;
          const get = (k) => (idx[k] == null ? '' : String(r[idx[k]] ?? '').trim());
          const g = { row_order: i, guest_id: get('guest_id'), name: get('name'), email: get('email').toLowerCase(), vip: false };
          const label = g.guest_id || `row ${rowNo}`;
          if (!g.guest_id) errors.push(`Guests row ${rowNo} has no guest_id.`);
          if (!g.email) errors.push(`Guest ${label} has no email.`);
          else if (!EMAIL.test(g.email)) errors.push(`Guest ${label} has an invalid email "${g.email}".`);
          const vip = vipValue(get('vip'));
          if (vip === null) errors.push(`Guest ${label} has VIP "${get('vip')}"; it must be Yes or No.`);
          else g.vip = vip;
          if (idx.vip == null && i === 0) warnings.push('No "vip" column found; every guest is treated as not VIP.');
          if (!g.name) warnings.push(`Guest ${label} has no name; the emails will say "Hello".`);
          if (g.guest_id) {
            if (seenIds.has(g.guest_id)) errors.push(`guest_id ${g.guest_id} appears more than once (rows ${seenIds.get(g.guest_id)} and ${rowNo}).`);
            else seenIds.set(g.guest_id, rowNo);
          }
          if (g.email && EMAIL.test(g.email)) {
            if (seenEmails.has(g.email)) errors.push(`The email ${g.email} is used by more than one guest (${seenEmails.get(g.email)} and ${label}).`);
            else seenEmails.set(g.email, label);
          }
          guests.push(g);
        });
      }
    }
  }

  return { ok: errors.length === 0, event, guests, errors, warnings };
}
