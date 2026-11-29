// Live status of one event run, and the final report once the window has closed.
import { after } from 'next/server';
import { runStatus } from '@/lib/engine';
import { callHeartbeat } from '@/lib/heartbeat';
import { takeLease } from '@/lib/db';
import { json } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req, { params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return json({ ok: false, error: 'The run id must be a number.' }, 400);
  const s = await runStatus(Number(id));
  if (!s) return json({ ok: false, error: `No event run ${id}.` }, 404);
  // If someone is watching an open event, make sure the self-waking loop is alive (no-op if it already is).
  if (s.run.status === 'active') {
    const origin = new URL(req.url).origin;
    after(async () => { if (await takeLease('nudge', 30)) await callHeartbeat(origin); });
  }
  const { run, guests, emails, replies } = s;
  return json({
    ok: true, run_id: run.id, event_id: run.event_id, event_name: run.event_name, status: run.status,
    venue_capacity: run.capacity, host_email: run.host_email, started_at: run.started_at, closes_at: run.closes_at, closed_at: run.closed_at,
    warnings: run.warnings,
    guests: guests.map((g) => ({
      guest_id: g.guest_id, name: g.name, email: g.email, vip: g.vip, state: g.state, plus_ones: g.plus_ones, dietary: g.dietary,
      reminders_sent: g.reminders_sent, clarify_sent: g.clarify_sent, replied_at: g.replied_at, undeliverable: g.undeliverable,
      final_status: g.final_status, seats: g.seats,
    })),
    report: run.report,
    emails: emails.map((e) => ({ kind: e.kind, to: e.to_addr, subject: e.subject, status: e.status, created_at: e.created_at, sent_at: e.sent_at, error: e.error })),
    replies,
  });
}
