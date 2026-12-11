// POST an .xlsx (multipart, any field name, or the raw file as the body) to start an event.
// 201 = accepted and invites are going out; 422 = the file has problems, nothing was sent to guests.
import { after } from 'next/server';
import { parseWorkbook } from '@/lib/validate';
import { createRun, rejectUpload, drainOutbox } from '@/lib/engine';
import { sql } from '@/lib/db';
import { json } from '@/lib/http';
import { callHeartbeat } from '@/lib/heartbeat';
import { ist } from '@/lib/emails';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function readUpload(req) {
  const type = req.headers.get('content-type') || '';
  if (type.includes('multipart/form-data')) {
    const form = await req.formData();
    for (const [, v] of form.entries()) {
      if (v && typeof v === 'object' && 'arrayBuffer' in v) {
        const buf = Buffer.from(await v.arrayBuffer());
        return { buf: buf.length ? buf : null };
      }
    }
    return { buf: null };
  }
  const ab = await req.arrayBuffer();
  return { buf: ab.byteLength ? Buffer.from(ab) : null };
}

export async function POST(req) {
  const fromBrowserForm =
    (req.headers.get('accept') || '').includes('text/html') && (req.headers.get('content-type') || '').includes('multipart/form-data');

  let upload;
  try {
    upload = await readUpload(req);
  } catch {
    upload = { buf: null };
  }
  if (!upload.buf) {
    const error = 'No file was uploaded. Send the .xlsx file as multipart form data (field "file") or as the request body.';
    if (fromBrowserForm) return Response.redirect(new URL(`/?error=${encodeURIComponent(error)}`, req.url), 303);
    return json({ ok: false, accepted: false, errors: [error], warnings: [], guests_emailed: 0 }, 400);
  }

  const parsed = await parseWorkbook(upload.buf);
  if (!parsed.ok) {
    const { hostNotified, rejectedId } = await rejectUpload(parsed, new URL(req.url).origin);
    if (hostNotified) after(() => drainOutbox({ budgetMs: 20_000 }));
    if (fromBrowserForm) return Response.redirect(new URL(`/rejected/${rejectedId}`, req.url), 303);
    return json(
      {
        ok: false, accepted: false, event_id: parsed.event?.event_id || null,
        errors: parsed.errors, warnings: parsed.warnings,
        host_notified: hostNotified, guests_emailed: 0, rejected_id: rejectedId,
        page_url: new URL(`/rejected/${rejectedId}`, req.url).toString(),
        message: 'The file was not accepted. No emails were sent to guests.' + (hostNotified ? ' The host has been emailed the list of problems.' : ''),
      },
      422,
    );
  }

  const run = await createRun(parsed);
  const origin = new URL(req.url).origin;
  after(async () => {
    await callHeartbeat(origin); // make sure the self-waking loop is running (no-op if it already is)
    await drainOutbox({ runId: run.id, budgetMs: 45_000 });
  });
  if (fromBrowserForm) return Response.redirect(new URL(`/events/${run.id}`, req.url), 303);
  return json(
    {
      ok: true, accepted: true, run_id: run.id, event_id: run.event_id, event_name: run.event_name,
      guests: parsed.guests.length, vip_guests: parsed.guests.filter((g) => g.vip).length,
      venue_capacity: run.capacity, reminder_gap_minutes: run.reminder_gap_min, rsvp_window_minutes: run.window_min,
      started_at: run.started_at, closes_at: run.closes_at, closes_at_ist: ist(run.closes_at),
      warnings: parsed.warnings,
      status_url: new URL(`/api/events/${run.id}`, req.url).toString(),
      page_url: new URL(`/events/${run.id}`, req.url).toString(),
      message: `Accepted. Invites are going out to ${parsed.guests.length} guests. The final headcount will be emailed to ${run.host_email} when the RSVP window closes at ${ist(run.closes_at)}.`,
    },
    201,
  );
}

export async function GET() {
  const runs = await sql`SELECT id AS run_id, event_id, event_name, status, created_at, closes_at, (report->>'total')::int AS total_headcount
                         FROM runs ORDER BY id DESC LIMIT 50`;
  return json({ ok: true, runs });
}
