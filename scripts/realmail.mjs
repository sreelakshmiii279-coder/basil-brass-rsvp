// Real-email end-to-end test: guests are plus-addresses of the app's own Gmail (GMAIL_USER+guestN@gmail.com),
// replies are real emails sent to each invite's Reply-To, and the host is GMAIL_USER itself.
// Takes about 8 minutes: a 6-minute window with reminders every 2 minutes.
//   BASE=https://basil-brass-headcount.vercel.app node --use-system-ca --env-file=.env scripts/realmail.mjs
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { makeXlsx } from '../tests/fixtures.js';
import { sendMail } from '../lib/mail.js';

const BASE = (process.env.BASE || 'http://localhost:3600').replace(/\/$/, '');
const USER = process.env.GMAIL_USER.trim().toLowerCase();
const PASS = process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '');
const [local, domain] = USER.split('@');
const addr = (n) => `${local}+guest${n}@${domain}`;
const EV = `EV-RM${Date.now().toString().slice(-4)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const smtp = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: USER, pass: PASS } });
const tick = () => fetch(`${BASE}/api/tick`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((r) => r.json()).catch((e) => ({ error: e.message }));

// Sent by the app: Gmail SMTP sends as USER; Brevo rewrites From to a brevosend.com address.
const fromApp = (m) => m.from === USER || /\.brevosend\.com$/.test(m.from || "");

async function inbox(filter) {
  const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: USER, pass: PASS }, logger: false });
  await c.connect();
  const lock = await c.getMailboxLock('INBOX');
  const out = [];
  try {
    const uids = await c.search({ since: new Date(Date.now() - 86_400_000), subject: EV }, { uid: true });
    for (const uid of uids || []) {
      const m = await c.fetchOne(String(uid), { source: true }, { uid: true });
      const p = await simpleParser(m.source);
      const to = [].concat(p.to || []).flatMap((x) => x.value).map((v) => v.address.toLowerCase());
      const msg = { subject: p.subject, to, from: p.from?.value?.[0]?.address?.toLowerCase(), replyTo: p.replyTo?.value?.[0]?.address, messageId: p.messageId, text: p.text || '' };
      if (!filter || filter(msg)) out.push(msg);
    }
  } finally {
    lock.release();
    await c.logout();
  }
  return out;
}

async function replyTo(n, text) {
  const last = (await inbox((m) => m.to.includes(addr(n)) && /\+bb\d+g\d+@/.test(m.replyTo || ''))).at(-1);
  if (!last?.replyTo) throw new Error(`no email with a Reply-To found for guest ${n}`);
  const reply = {
    from: USER, to: last.replyTo, subject: `Re: ${last.subject}`,
    text: `${text}\n\nOn Sun, Basil & Brass RSVP wrote:\n> ${last.text.split('\n')[0]}`,
    inReplyTo: last.messageId, references: last.messageId,
  };
  // The "guest" reply goes through Brevo when configured (Gmail SMTP may be throttled). The app matches the
  // reply by the +bb tag in the To address, so Brevo rewriting the From does not matter.
  if (process.env.BREVO_API_KEY) await sendMail({ to: reply.to, subject: reply.subject, text: reply.text });
  else await smtp.sendMail(reply);
  log(`guest${n} replied: "${text}"`);
}

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`); };

// 4 guests, capacity 3, guest4 is a VIP who never replies
const xlsx = await makeXlsx({
  guests: [['G001', 'Asha', addr(1), 'No'], ['G002', 'Bilal', addr(2), 'No'], ['G003', 'Chitra', addr(3), 'No'], ['G004', 'Dev', addr(4), 'Yes']],
  event: [[EV, 'Real Mail Test Dinner', 3, USER, 2, 6]],
});
const fd = new FormData();
fd.append('file', new Blob([xlsx]), 'guests.xlsx');
const up = await (await fetch(`${BASE}/api/events`, { method: 'POST', body: fd })).json();
log('uploaded', EV, 'run', up.run_id, up.accepted ? 'accepted' : JSON.stringify(up.errors));
if (!up.accepted) process.exit(1);

await sleep(25_000);
await tick();
check('4 invites arrived in the inbox', (await inbox((m) => fromApp(m) && /invited/.test(m.subject))).length === 4);

await replyTo(1, "Yes, I'll come with my husband. I'm vegetarian.");
await sleep(3_000);
await replyTo(3, 'Count me in, I will bring a friend.');
await replyTo(2, 'maybe, let me check');

// tick every 30 s until the run closes (cron-job.org does this in production)
let s;
let clarified = false;
for (let i = 0; i < 24; i++) {
  await sleep(30_000);
  const t = await tick();
  s = await (await fetch(`${BASE}/api/events/${up.run_id}`)).json();
  log(`tick: replies=${t.replies?.length ?? 0} reminders=${t.reminders ?? 0} status=${s.status}${t.busy ? ' (busy)' : ''}`);
  if (!clarified && s.emails.some((e) => e.kind === 'clarify' && e.status === 'sent')) {
    await sleep(10_000);
    await replyTo(2, 'Yes, confirmed, just me.');
    clarified = true;
  }
  if (s.status === 'closed' && s.emails.filter((e) => ['final', 'escalation', 'waitlist'].includes(e.kind)).every((e) => e.status === 'sent')) break;
}
await sleep(20_000);

const lines = s.report?.lines || [];
check('report lines', JSON.stringify(lines) === JSON.stringify(['G001 | ATTENDING | 2', 'G002 | ATTENDING | 1', 'G003 | WAITLISTED | 0', 'G004 | NO_REPLY | 0']), JSON.stringify(lines));
check('total headcount 3', s.report?.total === 3, String(s.report?.total));
const hostMail = await inbox((m) => m.to.includes(USER) && fromApp(m));
check(`host inbox has "[${EV}] Final headcount"`, hostMail.some((m) => m.subject === `[${EV}] Final headcount`), hostMail.map((m) => m.subject).join(' / '));
check(`host inbox has "[${EV}] ESCALATION [G004]"`, hostMail.some((m) => m.subject === `[${EV}] ESCALATION [G004]`));
check('guest3 got the waitlist email', (await inbox((m) => m.to.includes(addr(3)) && /waitlist/i.test(m.subject))).length === 1);
check('guest2 got exactly one clarifying email', (await inbox((m) => m.to.includes(addr(2)) && /Quick check/.test(m.subject))).length === 1);
const rem4 = (await inbox((m) => m.to.includes(addr(4)) && /Reminder/.test(m.subject))).length;
check('silent VIP got 2 reminders, no more', rem4 === 2, `got ${rem4}`);
check('no reminders to guests who replied', (await inbox((m) => [1, 2, 3].some((n) => m.to.includes(addr(n))) && /Reminder/.test(m.subject))).length === 0);
console.log(`\n${results.filter(Boolean).length}/${results.length} passed · ${BASE}/events/${up.run_id}`);
process.exit(results.every(Boolean) ? 0 : 1);
