// Called every minute by cron-job.org (Authorization: Bearer CRON_SECRET, or ?key=CRON_SECRET).
import { tick } from '@/lib/engine';
import { json, isCron } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handle(req) {
  if (!isCron(req)) return json({ ok: false, error: 'unauthorized' }, 401);
  try {
    return json({ ok: true, ...(await tick({ budgetMs: 50_000 })) });
  } catch (e) {
    console.error('tick failed', e);
    return json({ ok: false, error: e.message }, 500);
  }
}

export const GET = handle;
export const POST = handle;
