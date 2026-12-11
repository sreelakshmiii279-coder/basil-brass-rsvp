// Test only: delete what the end-to-end harness created on this database (its "Harness Dinner" runs and the
// rejected uploads whose ids it passes in), so the live site doesn't fill up with test events.
// Never touches anything else: runs must be named "Harness Dinner", rejected uploads must be listed by id.
import { sql } from '@/lib/db';
import { json, isTest } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  if (!isTest(req)) return json({ ok: false, error: 'not found' }, 404);
  const { rejected_ids = [] } = await req.json().catch(() => ({}));
  const runs = await sql`DELETE FROM runs WHERE event_name = 'Harness Dinner' RETURNING id`;
  const ids = rejected_ids.map(Number).filter(Number.isInteger);
  const rej = ids.length ? await sql`DELETE FROM rejected_uploads WHERE id = ANY(${ids}) RETURNING id` : [];
  return json({ ok: true, runs_deleted: runs.length, rejected_deleted: rej.length });
}
