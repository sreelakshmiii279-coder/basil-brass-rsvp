// Ties it together: create a run from a checked file, then every tick: send queued email, read replies,
// queue reminders, and close runs whose window has passed.
import { sql, takeLease, releaseLease } from './db.js';
import { sendMail, fetchInbox, tagFromAddresses, replyAddress, mailConfigured, pauseKey } from './mail.js';
import { readReply } from './reader.js';
import { applyReply, reminderDue, allocate, buildReport, MAX_REMINDERS } from './rules.js';
import * as T from './emails.js';

const GUEST_KINDS = ['invite', 'reminder', 'clarify'];

// Columns added after launch: created once per process on older DBs (no-op when present).
let emailColumns;
const ensureEmailColumns = () =>
  (emailColumns ??= sql`ALTER TABLE emails ADD COLUMN IF NOT EXISTS html text, ADD COLUMN IF NOT EXISTS message_id text, ADD COLUMN IF NOT EXISTS not_before timestamptz`
    .catch((e) => { emailColumns = null; throw e; }));
// Emails to the host matter most: if the mail provider blocks one, try again once after a cool-down.
const HOST_KINDS = ['final', 'escalation', 'input_problem'];
// Back-off for a blocked host email: spam/rate blocks usually lift after a while, so try again later, up to 3 times.
const RETRY_AFTER_MIN = [4, 15, 45];
// Guest emails refused by the provider get one more try later (reminders aren't retried: the next one follows anyway).
const GUEST_RETRY_MIN = [15];
const RETRYABLE_GUEST = ['invite', 'clarify', 'waitlist'];
const QUOTA_PAUSE_MIN = 15;
const PACE_MS = 2000; // space out sends: bursts from one account look like spam to Gmail

async function queue(run, kind, to, { subject, body, html = null }, guestRef = null) {
  await ensureEmailColumns();
  const replyTo = guestRef && run ? replyAddress(run.id, guestRef) : null;
  const finalHtml = html ? html.replaceAll('{{REPLY}}', replyTo || process.env.GMAIL_USER || '') : null;
  await sql`INSERT INTO emails (run_id, guest_ref, kind, to_addr, reply_to, subject, body, html)
            VALUES (${run?.id ?? null}, ${guestRef}, ${kind}, ${to}, ${replyTo}, ${subject}, ${body}, ${finalHtml})`;
}

/** Rejected file: tell the host (if there is a usable host email) and keep a record. Nothing goes to guests. */
export async function rejectUpload(parsed, siteUrl = null) {
  const eventId = parsed.event?.event_id || null;
  const host = parsed.event?.host_email && !parsed.errors.some((e) => /host_email/.test(e)) ? parsed.event.host_email : null;
  const [rej] = await sql`INSERT INTO rejected_uploads (event_id, host_email, errors) VALUES (${eventId}, ${host}, ${JSON.stringify(parsed.errors)}) RETURNING id`;
  if (host) await queue(null, 'input_problem', host, T.inputProblem(eventId, parsed.errors, siteUrl));
  return { hostNotified: !!host, rejectedId: rej.id };
}

/** Accepted file: store the run and its guests, queue one invite per guest. The window starts now. */
export async function createRun(parsed) {
  const e = parsed.event;
  const [run] = await sql`
    INSERT INTO runs (event_id, event_name, capacity, host_email, reminder_gap_min, window_min, started_at, closes_at, warnings)
    VALUES (${e.event_id}, ${e.event_name || null}, ${e.capacity}, ${e.host_email}, ${e.reminder_gap_min}, ${e.window_min},
            now(), now() + make_interval(mins => ${e.window_min}), ${JSON.stringify(parsed.warnings)})
    RETURNING *`;
  for (const g of parsed.guests) {
    const [row] = await sql`INSERT INTO guests (run_id, row_order, guest_id, name, email, vip, last_email_at)
                            VALUES (${run.id}, ${g.row_order}, ${g.guest_id}, ${g.name || null}, ${g.email}, ${g.vip}, now())
                            RETURNING *`;
    await queue(run, 'invite', g.email, T.invite(run, row), row.id);
  }
  return run;
}

/** Send queued email (oldest first) until the time budget runs out. Safe to run from two places at once. */
export async function drainOutbox({ budgetMs = 40_000, runId = null } = {}) {
  await ensureEmailColumns();
  const [paused] = await sql`SELECT until FROM meta WHERE key = ${pauseKey()} AND until > now()`;
  if (paused) return { sent: 0, failed: 0, paused_until: paused.until };
  const t0 = Date.now();
  let sent = 0, failed = 0;
  await sql`UPDATE emails SET status = 'queued' WHERE status = 'sending' AND created_at < now() - interval '5 minutes'`;
  while (Date.now() - t0 < budgetMs) {
    const batch = runId
      ? await sql`UPDATE emails SET status = 'sending', attempts = attempts + 1
                  WHERE id IN (SELECT id FROM emails WHERE status = 'queued' AND run_id = ${runId} AND (not_before IS NULL OR not_before <= now()) ORDER BY id LIMIT 3 FOR UPDATE SKIP LOCKED)
                  RETURNING *`
      : await sql`UPDATE emails SET status = 'sending', attempts = attempts + 1
                  WHERE id IN (SELECT id FROM emails WHERE status = 'queued' AND (not_before IS NULL OR not_before <= now()) ORDER BY id LIMIT 3 FOR UPDATE SKIP LOCKED)
                  RETURNING *`;
    if (!batch.length) break;
    for (const m of batch.sort((a, b) => a.id - b.id)) {
      try {
        const r = await sendMail({ to: m.to_addr, subject: m.subject, text: m.body, html: m.html || undefined, replyTo: m.reply_to });
        await sql`UPDATE emails SET status = ${r.status}, sent_at = now(), error = NULL, message_id = ${r.messageId || null} WHERE id = ${m.id}`;
        if (r.status === 'sent') await new Promise((res) => setTimeout(res, PACE_MS));
        if (m.guest_ref && GUEST_KINDS.includes(m.kind)) await sql`UPDATE guests SET last_email_at = now() WHERE id = ${m.guest_ref}`;
        sent++;
      } catch (err) {
        failed++;
        const msg = err.message.slice(0, 500);
        if (err.kind === 'quota') {
          // The account may not send right now. Not this email's fault: put it (and this batch) back untouched,
          // pause all sending for a while, and carry on later. Nothing is lost or marked failed.
          await sql`UPDATE emails SET status = 'queued', attempts = GREATEST(attempts - 1, 0), error = ${msg} WHERE id = ${m.id} OR (status = 'sending' AND id = ANY(${batch.map((b) => b.id)}))`;
          await sql`INSERT INTO meta (key, value, until) VALUES (${pauseKey()}, ${msg}, now() + make_interval(mins => ${QUOTA_PAUSE_MIN}))
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, until = EXCLUDED.until`;
          return { sent, failed, paused: true };
        }
        if (err.kind === 'blocked') {
          await sql`UPDATE emails SET status = 'blocked', error = ${`Blocked by the mail provider: ${msg}`.slice(0, 500)} WHERE id = ${m.id}`;
          await scheduleRetry(m);
          continue;
        }
        const giveUp = err.permanent || m.attempts >= 5;
        await sql`UPDATE emails SET status = ${giveUp ? 'failed' : 'queued'}, error = ${msg} WHERE id = ${m.id}`;
        if (err.permanent && m.guest_ref) await sql`UPDATE guests SET undeliverable = true, do_not_email = true WHERE id = ${m.guest_ref}`;
        if (!err.permanent) {
          // transient (timeout, 4xx): back to the queue now, retry next tick
          await sql`UPDATE emails SET status = 'queued' WHERE status = 'sending' AND id = ANY(${batch.map((b) => b.id)})`;
          break;
        }
      }
    }
  }
  return { sent, failed };
}

/** Queue one more try of a refused email after a back-off (host emails up to 3 times, some guest emails once). */
async function scheduleRetry(row) {
  const plan = HOST_KINDS.includes(row.kind) ? RETRY_AFTER_MIN : RETRYABLE_GUEST.includes(row.kind) ? GUEST_RETRY_MIN : [];
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM emails WHERE to_addr = ${row.to_addr} AND subject = ${row.subject} AND kind = ${row.kind} AND run_id IS NOT DISTINCT FROM ${row.run_id}`;
  if (n > plan.length) return false;
  await sql`INSERT INTO emails (run_id, guest_ref, kind, to_addr, reply_to, subject, body, html, not_before)
            VALUES (${row.run_id}, ${row.guest_ref}, ${row.kind}, ${row.to_addr}, ${row.reply_to}, ${row.subject}, ${row.body}, ${row.html}, now() + make_interval(mins => ${plan[n - 1]}))`;
  return true;
}

/**
 * A bounce names the message it rejects (X-Original-Message-ID / Message-ID of the returned headers). Mark that
 * outbox row 'blocked' so the dashboard never shows a rejected email as sent, and retry host emails once.
 */
async function markBlocked(raw) {
  await ensureEmailColumns();
  const ids = [...raw.matchAll(/^(?:X-Original-Message-ID|Message-ID):\s*(<[^>\s]+>)/gim)].map((m) => m[1]);
  if (!ids.length) return null;
  const why = (raw.match(/^Diagnostic-Code:\s*(?:smtp;\s*)?(.+)$/im)?.[1] || raw.match(/^Status:\s*(\S+)/im)?.[1] || 'rejected').trim();
  const status = raw.match(/^Status:\s*(\S+)/im)?.[1];
  const [row] = await sql`UPDATE emails SET status = 'blocked', error = ${`Blocked by the mail provider${status ? ` (${status})` : ''}: ${why}`.slice(0, 500)}
                          WHERE message_id = ANY(${ids}) AND status = 'sent' RETURNING *`;
  if (!row) return null;
  const retry = await scheduleRetry(row);
  return { id: row.id, kind: row.kind, retry };
}

/** Handle one inbound message: match it to a guest, read it, apply the rules. */
export async function processMessage(msg) {
  const ins = await sql`INSERT INTO replies (source_key, from_addr, received_at, text)
                        VALUES (${msg.key}, ${msg.from}, ${msg.receivedAt}, ${String(msg.text || '').slice(0, 8000)})
                        ON CONFLICT (source_key) DO NOTHING RETURNING id`;
  if (!ins.length) return { skipped: true };
  const replyId = ins[0].id;
  const done = (outcome, extra = {}) =>
    sql`UPDATE replies SET outcome = ${outcome}, run_id = ${extra.runId ?? null}, guest_ref = ${extra.guestRef ?? null},
        parsed = ${extra.parsed ? JSON.stringify(extra.parsed) : null}, reader = ${extra.reader ?? null} WHERE id = ${replyId}`;

  // Bounce: mark every guest of an active run whose address appears in the bounce as undeliverable.
  if (msg.bounce) {
    const raw = String(msg.raw || msg.text || '');
    const blocked = await markBlocked(raw);
    // Only a bad address (5.1.x, "address not found") is the guest's problem. A spam/policy block (5.7.x) is about
    // the sender, so the guest keeps getting reminders and the email itself is retried.
    const badAddress = /^Status:\s*5\.[12]\.\d+/im.test(raw) || /address not found|does not exist|no such user|user unknown/i.test(raw);
    const addrs = [...new Set(String(msg.raw || msg.text || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [])];
    const hit = !badAddress ? [] : await sql`UPDATE guests SET undeliverable = true, do_not_email = true
                          WHERE email = ANY(${addrs}) AND run_id IN (SELECT id FROM runs WHERE status = 'active') AND state = 'invited'
                          RETURNING id`;
    await done(`bounce: ${hit.length} guest(s) marked undeliverable${blocked ? `; email #${blocked.id} (${blocked.kind}) marked blocked${blocked.retry ? ', retry queued' : ''}` : ''}`);
    return { bounce: hit.length, blocked: blocked?.id ?? null };
  }

  // Which guest? The Reply-To tag first; otherwise the sender's address in the newest active run (subject tag narrows it).
  let guest = null;
  const tagged = tagFromAddresses(msg.to);
  if (tagged) [guest] = await sql`SELECT g.* FROM guests g WHERE g.id = ${tagged.guestRef} AND g.run_id = ${tagged.runId}`;
  if (!guest) {
    const ev = (msg.subject.match(/\[([^\]]+)\]/) || [])[1] || null;
    [guest] = await sql`SELECT g.* FROM guests g JOIN runs r ON r.id = g.run_id
                        WHERE g.email = ${msg.from} AND (${ev}::text IS NULL OR r.event_id = ${ev})
                        ORDER BY (r.status = 'active') DESC, r.id DESC LIMIT 1`;
  }
  if (!guest) { await done('not matched to any guest'); return { unmatched: true }; }

  const [run] = await sql`SELECT * FROM runs WHERE id = ${guest.run_id}`;
  const ids = { runId: run.id, guestRef: guest.id };
  if (run.status !== 'active' || new Date(msg.receivedAt) > new Date(run.closes_at)) {
    await done('arrived after the RSVP window closed: ignored', ids);
    return { late: true };
  }

  const { parsed, reader } = await readReply(msg.text);
  const { patch, outcome, sendClarify } = applyReply(guest, parsed, msg.receivedAt);
  const next = { ...guest, ...patch };
  await sql`UPDATE guests SET state = ${next.state}, plus_ones = ${next.plus_ones}, dietary = ${JSON.stringify(next.dietary || [])},
            clarify_sent = ${next.clarify_sent}, replied_at = ${next.replied_at}, do_not_email = ${next.do_not_email},
            opted_out = ${next.opted_out} WHERE id = ${guest.id}`;
  if (sendClarify) {
    await queue(run, 'clarify', guest.email, T.clarify(run, guest), guest.id);
    await sql`UPDATE guests SET last_email_at = now() WHERE id = ${guest.id}`;
  }
  await done(outcome, { ...ids, parsed, reader });
  return { outcome };
}

async function queueReminders(now) {
  const runs = await sql`SELECT * FROM runs WHERE status = 'active' AND closes_at > ${now}`;
  let n = 0;
  for (const run of runs) {
    const guests = await sql`SELECT * FROM guests WHERE run_id = ${run.id} AND state = 'invited' AND NOT do_not_email AND reminders_sent < ${MAX_REMINDERS}`;
    for (const g of guests) {
      if (!reminderDue(g, run, now)) continue;
      // claim it: only one tick can move reminders_sent from k to k+1
      const claimed = await sql`UPDATE guests SET reminders_sent = reminders_sent + 1, last_email_at = now()
                                WHERE id = ${g.id} AND reminders_sent = ${g.reminders_sent} RETURNING reminders_sent`;
      if (!claimed.length) continue;
      await queue(run, 'reminder', g.email, T.reminder(run, g, claimed[0].reminders_sent), g.id);
      n++;
    }
  }
  return n;
}

/** Window closed: seats, escalations, waitlist notices, final report. Runs once per run. */
export async function closeRun(runId) {
  const [run] = await sql`UPDATE runs SET status = 'closed', closed_at = now() WHERE id = ${runId} AND status = 'active' RETURNING *`;
  if (!run) return null;
  const guests = await sql`SELECT * FROM guests WHERE run_id = ${run.id} ORDER BY row_order`;
  const seats = allocate(guests, run.capacity);
  const byId = new Map(seats.map((s) => [s.id, s]));
  for (const g of guests) {
    const s = byId.get(g.id);
    g.final_status = s.final_status;
    g.seats = s.seats;
    await sql`UPDATE guests SET final_status = ${s.final_status}, seats = ${s.seats} WHERE id = ${g.id}`;
  }
  const report = buildReport(run, guests);
  await sql`UPDATE runs SET report = ${JSON.stringify(report)} WHERE id = ${run.id}`;

  // Order matters: escalations first ("straight away"), then the report, then waitlist notices.
  for (const g of guests) if (byId.get(g.id).escalate) await queue(run, 'escalation', run.host_email, T.escalation(run, g));
  await queue(run, 'final', run.host_email, T.finalReport(run, report));
  for (const g of guests) if (g.final_status === 'WAITLISTED' && !g.opted_out) await queue(run, 'waitlist', g.email, T.waitlist(run, g), g.id);
  return report;
}

/** One pass of the loop. Called every minute by the scheduler, and after each upload. */
export async function tick({ budgetMs = 50_000 } = {}) {
  if (!(await takeLease('tick', 40))) return { busy: true };
  const t0 = Date.now();
  const out = { mail: mailConfigured() ? 'gmail' : 'logged (no GMAIL_* settings)' };
  try {
    out.sentBefore = await drainOutbox({ budgetMs: budgetMs * 0.4 });

    // Read the inbox while any event is open, and for 30 min after the last send (bounces arrive after closing).
    const active = await sql`SELECT LEAST((SELECT min(started_at) FROM runs WHERE status = 'active'),
                                          (SELECT min(sent_at) FROM emails WHERE sent_at > now() - interval '30 minutes')) AS since`;
    if (active[0]?.since && mailConfigured()) {
      const seen = new Set((await sql`SELECT source_key FROM replies WHERE received_at >= ${active[0].since}`).map((r) => r.source_key));
      const msgs = await fetchInbox(new Date(active[0].since), seen);
      msgs.sort((a, b) => a.receivedAt - b.receivedAt);
      out.replies = [];
      for (const m of msgs) out.replies.push(await processMessage(m));
    }

    const now = new Date();
    out.reminders = await queueReminders(now);
    const due = await sql`SELECT id FROM runs WHERE status = 'active' AND closes_at <= ${now}`;
    out.closed = [];
    for (const r of due) if (await closeRun(r.id)) out.closed.push(r.id);

    out.sentAfter = await drainOutbox({ budgetMs: Math.max(5_000, budgetMs - (Date.now() - t0)) });
  } finally {
    await releaseLease('tick');
  }
  out.ms = Date.now() - t0;
  return out;
}

/** Everything the event page and GET /api/events/:id show. */
export async function runStatus(runId) {
  const [run] = await sql`SELECT * FROM runs WHERE id = ${runId}`;
  if (!run) return null;
  const guests = await sql`SELECT * FROM guests WHERE run_id = ${runId} ORDER BY row_order`;
  const emails = await sql`SELECT id, kind, to_addr, subject, body, status, attempts, error, created_at, sent_at FROM emails WHERE run_id = ${runId} ORDER BY id`;
  const replies = await sql`SELECT r.id, g.guest_id, r.from_addr, r.received_at, r.created_at AS recorded_at, r.text, r.parsed, r.reader, r.outcome
                            FROM replies r LEFT JOIN guests g ON g.id = r.guest_ref WHERE r.run_id = ${runId} ORDER BY r.received_at`;
  return { run, guests, emails, replies };
}
