// Test only: move a run's clock forward by N minutes (shifts its timestamps back), so tests don't wait in real time.
import { sql } from '@/lib/db';
import { json, isTest } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  if (!isTest(req)) return json({ ok: false, error: 'not found' }, 404);
  const { run_id, minutes } = await req.json();
  const m = Number(minutes);
  await sql`UPDATE runs SET started_at = started_at - make_interval(mins => ${m}), closes_at = closes_at - make_interval(mins => ${m}) WHERE id = ${run_id}`;
  await sql`UPDATE guests SET last_email_at = last_email_at - make_interval(mins => ${m}), replied_at = replied_at - make_interval(mins => ${m}) WHERE run_id = ${run_id}`;
  return json({ ok: true });
}
