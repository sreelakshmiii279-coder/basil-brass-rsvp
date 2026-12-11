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

/**
 * Why did a send fail? 'quota' = this account may not send right now (Gmail 5.4.5 daily limit, rate limits):
 * pause and resend later, it's not the recipient's fault. 'blocked' = the provider refused this message
 * (5.7.x spam/policy): retry later. 'address' = the recipient address itself is bad (5.1.x): stop emailing it.
 * Anything else (timeouts, 4xx) is 'transient'.
 */
export function classifySendError(code, message = '') {
  const s = String(message);
  if (/\b5\.4\.5\b|sending limit|rate limit|quota|too many/i.test(s)) return 'quota';
  if (/\b5\.7\.\d+\b|message rejected|blocked|spam|unsolicited|policy/i.test(s)) return 'blocked';
  if ([550, 551, 553, 501].includes(code) && /\b5\.1\.\d+\b|does not exist|no such user|user unknown|address not found|invalid (recipient|address)|recipient address rejected/i.test(s)) return 'address';
  if ([550, 551, 553, 501].includes(code)) return 'blocked';
  return 'transient';
}

/** Sends one email. Returns { status: 'sent' | 'logged' } or throws an Error with .permanent = true/false. */
/** Reserved test domains (RFC 2606/6761) can never receive mail: record those emails instead of bouncing them. */
export const undeliverableTestAddress = (to) =>
  /@(example\.(com|org|net)|[^@]+\.(test|invalid|example|localhost))$/i.test(String(to).trim());

/** Brevo (transactional email API) sends when BREVO_API_KEY is set; Gmail SMTP otherwise. Replies are read from Gmail either way. */
export const brevoConfigured = () => !!process.env.BREVO_API_KEY;
/** A sending pause belongs to the provider that hit its limit: a Gmail pause must not block Brevo. */
export const pauseKey = () => `mail_paused:${brevoConfigured() ? 'brevo' : 'gmail'}`;

async function sendViaBrevo({ to, subject, text, html, replyTo }) {
  const body = {
    sender: { name: 'Basil & Brass RSVP', email: (process.env.BREVO_SENDER || process.env.GMAIL_USER).trim() },
    to: [{ email: to }],
    subject,
    ...(html ? { htmlContent: html } : { textContent: text }),
    ...(replyTo ? { replyTo: { email: replyTo } } : {}),
  };
  let res;
  try {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY.trim(), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    const err = new Error(`Brevo unreachable: ${e.message}`); err.kind = 'transient'; err.permanent = false; throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { status: 'sent', messageId: data.messageId || data.messageIds?.[0] || null };
  const msg = `Brevo ${res.status}: ${data.code || ''} ${data.message || ''}`.trim();
  const err = new Error(msg);
  // 429 / out of credits: pause and resume later. Bad key or unverified sender: our setup, not the guest's address.
  err.kind = res.status === 429 || /credit|quota|limit/i.test(msg) ? 'quota'
    : res.status >= 500 ? 'transient'
    : /email.*(invalid|not valid)|invalid.*email/i.test(msg) && !/sender/i.test(msg) ? 'address'
    : 'blocked';
  err.permanent = err.kind === 'address';
  throw err;
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  if (!mailConfigured() || undeliverableTestAddress(to)) return { status: 'logged' };
  if (brevoConfigured()) return sendViaBrevo({ to, subject, text, html, replyTo });
  try {
    const info = await smtp().sendMail({
      from: { name: 'Basil & Brass RSVP', address: user() },
      to, subject, text, html: html || undefined, replyTo: replyTo || undefined,
    });
    return { status: 'sent', messageId: info.messageId };
  } catch (e) {
    const err = new Error(e.message);
    err.kind = classifySendError(Number(e.responseCode) || 0, e.message);
    err.permanent = err.kind === 'address'; // only a bad address is the guest's problem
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
