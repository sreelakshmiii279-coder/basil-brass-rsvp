// A self-waking loop, so no outside scheduler is needed. While any event is open (or email is queued), each
// heartbeat runs one tick, waits until a minute has passed, then calls the next heartbeat. When nothing is
// pending the chain stops; the next upload starts it again. A lease with a token makes sure only ONE chain
// is ever alive: a new chain can only start once the old one has stopped renewing its lease.
import { sql } from './db.js';

// Kept short so a chain that died (killed instance, redeploy) is replaced quickly by the next nudge.
const LEASE_SECONDS = 45;

/** Take (or renew) the chain lease. Succeeds if no chain is alive, or if `token` is the live chain. */
export async function claimChain(token) {
  const rows = await sql`
    INSERT INTO meta (key, value, until) VALUES ('chain', ${token}, now() + make_interval(secs => ${LEASE_SECONDS}))
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, until = EXCLUDED.until
    WHERE meta.until IS NULL OR meta.until < now() OR meta.value = ${token}
    RETURNING key`;
  return rows.length > 0;
}

export const releaseChain = (token) => sql`UPDATE meta SET until = NULL WHERE key = 'chain' AND value = ${token}`;

export async function workPending() {
  const [r] = await sql`SELECT
      (SELECT count(*)::int FROM runs WHERE status = 'active') AS active,
      (SELECT count(*)::int FROM emails WHERE status IN ('queued', 'sending')) AS queued,
      (SELECT count(*)::int FROM emails WHERE sent_at > now() - interval '15 minutes') AS recent`;
  return r.active > 0 || r.queued > 0 || r.recent > 0; // recent: keep watching for bounces after an event closes
}

/** Fire a heartbeat request and don't wait for the work (the heartbeat answers at once and works afterwards). Retries once. */
export async function callHeartbeat(origin, token) {
  const url = `${origin}/api/heartbeat${token ? `?t=${encodeURIComponent(token)}` : ''}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(10_000), cache: 'no-store' });
      if (r.ok) return true;
    } catch (e) {
      console.error('heartbeat call failed', e.message);
    }
  }
  return false;
}

/** Called by any page or API view of an open event: restarts the loop if it has died (cheap no-op otherwise). */
export async function nudge(origin) {
  const [alive] = await sql`SELECT 1 FROM meta WHERE key = 'chain' AND until > now()`;
  if (alive) return;
  const [{ ok }] = await sql`SELECT EXISTS (SELECT 1 FROM runs WHERE status = 'active') AS ok`;
  if (ok) await callHeartbeat(origin);
}
