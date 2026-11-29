// The blank Basil & Brass input template, generated on the fly.
import ExcelJS from 'exceljs';

export async function GET() {
  const wb = new ExcelJS.Workbook();
  const g = wb.addWorksheet('Guests');
  g.addRow(['guest_id', 'name', 'email', 'vip']);
  g.addRow(['G001', 'Neha Joshi', 'neha.joshi@example.com', 'Yes']);
  const e = wb.addWorksheet('Event');
  e.addRow(['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes']);
  e.addRow(['EV-01', 'Annual Client Dinner', 60, 'host@example.com', 15, 45]);
  for (const ws of [g, e]) { ws.getRow(1).font = { bold: true }; ws.columns.forEach((c) => (c.width = 22)); }
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="BasilBrass_Input_Template.xlsx"',
    },
  });
}
