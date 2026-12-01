// Called by the event page every few seconds while it is open: runs one tick right away (check the inbox,
// apply replies, send reminders, close if due), so replies show up in seconds even if the background loop
// has stalled. Safe to call from many tabs at once: the 'tick' lease lets only one run at a time, and a short
// 'sync' lease rate-limits it. A tick is idempotent, so calling it more often never changes the outcome.
import { after } from 'next/server';
import { tick } from '@/lib/engine';
import { takeLease, sql } from '@/lib/db';
import { nudge } from '@/lib/heartbeat';
import { json } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req, { params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return json({ ok: false, error: 'The run id must be a number.' }, 400);
  const [run] = await sql`SELECT status FROM runs WHERE id = ${Number(id)}`;
  if (!run) return json({ ok: false, error: `No event run ${id}.` }, 404);
  if (run.status !== 'active') return json({ ok: true, status: run.status, ran: false });
  after(() => nudge(new URL(req.url).origin).catch(() => {})); // also restart the background loop if it died
  if (!(await takeLease('sync', 6))) return json({ ok: true, status: run.status, ran: false, reason: 'synced moments ago' });
  const t = await tick({ budgetMs: 20_000 });
  return json({ ok: true, status: run.status, ran: !t.busy, replies: t.replies?.length ?? 0, closed: t.closed ?? [] });
}
