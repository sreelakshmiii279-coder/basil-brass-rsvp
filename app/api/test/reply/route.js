// Test only (needs the x-test-secret header): feed a guest reply in without a real mailbox.
import { processMessage } from '@/lib/engine';
import { sql } from '@/lib/db';
import { json, isTest } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req) {
  if (!isTest(req)) return json({ ok: false, error: 'not found' }, 404);
  const { run_id, guest_id, text, received_at } = await req.json();
  const [g] = await sql`SELECT * FROM guests WHERE run_id = ${run_id} AND guest_id = ${guest_id}`;
  if (!g) return json({ ok: false, error: 'no such guest' }, 404);
  const r = await processMessage({
    key: `test:${run_id}:${guest_id}:${Date.now()}:${Math.random()}`,
    from: g.email, to: [`x+bb${run_id}g${g.id}@test`], subject: '', text,
    receivedAt: received_at ? new Date(received_at) : new Date(), bounce: false,
  });
  return json({ ok: true, ...r });
}
