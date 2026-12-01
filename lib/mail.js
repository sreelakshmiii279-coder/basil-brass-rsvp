// Gmail: send with SMTP, read replies with IMAP. Without GMAIL_* settings the app still runs and every email is
// "logged" (stored and shown on the event page, not sent), which is how the local tests run.
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

export const mailConfigured = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
const user = () => process.env.GMAIL_USER.trim().toLowerCase();
const pass = () => process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '');

/** Reply-To address that tells us exactly which guest of which run is answering: name+bb12g345@gmail.com */
export function replyAddress(runId, guestRef) {
  if (!mailConfigured()) return null;
  const [local, domain] = user().split('@');
  return `${local}+bb${runId}g${guestRef}@${domain}`;
}

let transport;
function smtp() {
  transport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: user(), pass: pass() },
    pool: true, maxConnections: 3, maxMessages: 100,
  });
  return transport;
}

/** Sends one email. Returns { status: 'sent' | 'logged' } or throws an Error with .permanent = true/false. */
/** Reserved test domains (RFC 2606/6761) can never receive mail: record those emails instead of bouncing them. */
export const undeliverableTestAddress = (to) =>
  /@(example\.(com|org|net)|[^@]+\.(test|invalid|example|localhost))$/i.test(String(to).trim());

export async function sendMail({ to, subject, text, html, replyTo }) {
  if (!mailConfigured() || undeliverableTestAddress(to)) return { status: 'logged' };
  try {
    const info = await smtp().sendMail({
      from: { name: 'Basil & Brass RSVP', address: user() },
      to, subject, text, html: html || undefined, replyTo: replyTo || undefined,
    });
    return { status: 'sent', messageId: info.messageId };
  } catch (e) {
    const code = Number(e.responseCode) || 0;
    const err = new Error(e.message);
    // 550/553/501: the address itself is bad. Everything else (timeouts, 421, 454, Gmail's daily limit) is worth retrying.
    err.permanent = [501, 550, 551, 553].includes(code) && !/limit|rate|try again/i.test(e.message);
    throw err;
  }
}

/**
 * New messages in the inbox since `since` that are not in `seen` (a Set of source keys).
 * Returns [{ key, from, to: [..all recipient addresses..], subject, text, receivedAt, bounce }].
 */
export async function fetchInbox(since, seen) {
  if (!mailConfigured()) return [];
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: user(), pass: pass() }, logger: false,
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000 });
  await client.connect();
  const out = [];
  const lock = await client.getMailboxLock('INBOX');
  try {
    const uids = await client.search({ since: new Date(since.getTime() - 86_400_000) }, { uid: true });
    if (!uids || !uids.length) return out;
    const candidates = [];
    for await (const m of client.fetch(uids, { uid: true, envelope: true, internalDate: true }, { uid: true })) {
      const key = m.envelope?.messageId || `uid:${client.mailbox.uidValidity}:${m.uid}`;
      if (seen.has(key) || new Date(m.internalDate) < since) continue;
      const fromAddr = (m.envelope?.from?.[0]?.address || '').toLowerCase();
      // Our own outgoing mail can land in the inbox (host or test guests on this same account): skip it.
      // A message from this account addressed to a +bb reply tag is a reply (a test reply), so keep it;
      // we never send our own emails *to* a reply tag.
      const toTag = (m.envelope?.to || []).some((a) => /\+bb\d+g\d+@/i.test(a.address || ''));
      if (fromAddr === user() && !toTag) continue;
      candidates.push({ uid: m.uid, key, receivedAt: new Date(m.internalDate), from: fromAddr });
    }
    for (const c of candidates) {
      const msg = await client.fetchOne(String(c.uid), { source: true }, { uid: true });
      const p = await simpleParser(msg.source);
      const addrs = [];
      for (const field of [p.to, p.cc, p.bcc]) for (const a of [].concat(field || []).flatMap((x) => x.value || [])) addrs.push((a.address || '').toLowerCase());
      for (const h of ['delivered-to', 'x-original-to']) {
        const v = p.headers.get(h);
        for (const s of [].concat(v || [])) addrs.push(String(s?.text || s?.value?.[0]?.address || s).toLowerCase());
      }
      out.push({
        key: c.key, from: c.from, to: addrs, subject: p.subject || '', receivedAt: c.receivedAt,
        text: p.text || (p.html ? String(p.html).replace(/<[^>]+>/g, ' ') : ''),
        raw: msg.source.toString('utf8').slice(0, 20000),
        bounce: /mailer-daemon|postmaster/i.test(c.from),
      });
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return out;
}

/** "bb12g345" tag in any recipient address → { runId, guestRef } */
export function tagFromAddresses(addrs) {
  for (const a of addrs) {
    const m = String(a).match(/\+bb(\d+)g(\d+)@/i);
    if (m) return { runId: Number(m[1]), guestRef: Number(m[2]) };
  }
  return null;
}
