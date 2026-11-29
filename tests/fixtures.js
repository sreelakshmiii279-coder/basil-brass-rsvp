// Builds .xlsx files in memory for tests: the template shape by default, with overrides to break it.
import ExcelJS from 'exceljs';

export const GUEST_HEAD = ['guest_id', 'name', 'email', 'vip'];
export const EVENT_HEAD = ['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes'];
export const EVENT_ROW = ['EV-01', 'Annual Client Dinner', 60, 'host@example.com', 15, 45];

export function guestRows(n, vipEvery = 0) {
  return Array.from({ length: n }, (_, i) => {
    const id = `G${String(i + 1).padStart(3, '0')}`;
    return [id, `Guest ${i + 1}`, `guest${i + 1}@example.com`, vipEvery && (i + 1) % vipEvery === 0 ? 'Yes' : 'No'];
  });
}

export async function makeXlsx({ guests = guestRows(4), event = [EVENT_ROW], guestHead = GUEST_HEAD, eventHead = EVENT_HEAD, guestSheet = 'Guests', eventSheet = 'Event', extraSheets = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  if (guestSheet) {
    const ws = wb.addWorksheet(guestSheet);
    if (guestHead) ws.addRow(guestHead);
    for (const r of guests) ws.addRow(r);
  }
  if (eventSheet) {
    const ws = wb.addWorksheet(eventSheet);
    if (eventHead) ws.addRow(eventHead);
    for (const r of event) ws.addRow(r);
  }
  for (const s of extraSheets) wb.addWorksheet(s);
  if (!wb.worksheets.length) wb.addWorksheet('Sheet1');
  return Buffer.from(await wb.xlsx.writeBuffer());
}
