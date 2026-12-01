// The self-waking loop (see lib/heartbeat.js). Answers immediately, then ticks, waits out the interval and calls itself.
// The tick is time-boxed, so a slow Gmail check can never stop the chain.
import { after } from 'next/server';
import { randomUUID } from 'node:crypto';
import { tick } from '@/lib/engine';
import { claimChain, releaseChain, workPending, callHeartbeat } from '@/lib/heartbeat';
import { json, isCron } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const INTERVAL = 20_000; // a reply shows up within ~20–30 s
const TICK_LIMIT = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function GET(req) {
  if (!isCron(req)) return json({ ok: false, error: 'unauthorized' }, 401);
  const url = new URL(req.url);
  const token = url.searchParams.get('t') || randomUUID();
  if (!(await claimChain(token))) return json({ ok: true, chain: 'another heartbeat chain is already running' });

  after(async () => {
    const t0 = Date.now();
    try {
      await Promise.race([tick({ budgetMs: 25_000 }), sleep(TICK_LIMIT).then(() => { throw new Error('tick took too long; continuing the chain'); })]);
    } catch (e) {
      console.error('heartbeat tick failed', e);
    }
    if (!(await workPending())) {
      await releaseChain(token);
      return;
    }
    if (!(await claimChain(token))) return; // lost the lease: another chain took over
    await sleep(Math.max(1_000, INTERVAL - (Date.now() - t0)));
    await callHeartbeat(url.origin, token);
  });
  return json({ ok: true, chain: token }, 202);
}
