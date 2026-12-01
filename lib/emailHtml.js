// HTML versions of the guest emails. Plain-text bodies stay the source of truth (and the fallback); these add
// one-tap reply buttons. Each button is a mailto: link that opens a pre-written reply to the guest's own reply
// address, so it comes back through the exact same inbox → reader → rules path as a typed reply. No tracking.
// {{REPLY}} is swapped for the guest's reply address when the email is queued (see engine.queue).
// Inline styles + tables only: that's what Gmail, Outlook and Apple Mail all render.

const C = { basil: '#2f4a3a', basilDeep: '#22372b', brass: '#b08d57', brassSoft: '#f3e9d6', cream: '#faf6ee', ink: '#1f2a24', muted: '#6b7a70', line: '#e6dfd0' };
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const firstName = (g) => (g?.name ? g.name.trim().split(/\s+/)[0] : '');

function mailto(subject, body) {
  return `mailto:{{REPLY}}?subject=${encodeURIComponent(`Re: ${subject}`)}&body=${encodeURIComponent(body)}`;
}

function button(href, label, { primary = false } = {}) {
  const bg = primary ? C.basil : '#ffffff';
  const fg = primary ? '#ffffff' : C.basil;
  return `<td style="padding:5px;" align="center">
    <a href="${href}" style="display:block;background:${bg};color:${fg};border:1.5px solid ${C.basil};border-radius:999px;padding:12px 18px;font:600 14px/1.2 ${FONT};text-decoration:none;">${label}</a>
  </td>`;
}

function shell({ preheader, eyebrow, title, inner, footer }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.cream};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream};">
<tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid ${C.line};">
    <tr><td style="background:${C.basilDeep};background-image:linear-gradient(135deg,${C.basilDeep},${C.basil});padding:30px 32px 26px;">
      <div style="font:600 12px/1 ${FONT};letter-spacing:3px;text-transform:uppercase;color:${C.brass};">Basil &amp; Brass</div>
      <div style="height:18px;"></div>
      <div style="font:600 12px/1 ${FONT};letter-spacing:1.5px;text-transform:uppercase;color:#cfd9d2;">${esc(eyebrow)}</div>
      <div style="font:400 30px/1.2 ${SERIF};color:#ffffff;margin-top:8px;">${esc(title)}</div>
      <div style="width:48px;height:3px;background:${C.brass};border-radius:2px;margin-top:16px;"></div>
    </td></tr>
    <tr><td style="padding:28px 32px 8px;font:400 15px/1.6 ${FONT};color:${C.ink};">${inner}</td></tr>
    <tr><td style="padding:8px 32px 28px;font:400 12px/1.6 ${FONT};color:${C.muted};border-top:1px solid ${C.line};">${footer}</td></tr>
  </table>
  <div style="font:400 11px/1.6 ${FONT};color:${C.muted};margin-top:14px;">Sent by the Basil &amp; Brass RSVP desk on behalf of your host.</div>
</td></tr></table></body></html>`;
}

function detailCard(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.brassSoft};border-radius:12px;margin:18px 0 22px;">
  ${rows.map(([k, v]) => `<tr><td style="padding:12px 18px;font:600 11px/1.3 ${FONT};letter-spacing:1px;text-transform:uppercase;color:${C.brass};width:38%;">${k}</td><td style="padding:12px 18px;font:600 15px/1.3 ${FONT};color:${C.ink};">${v}</td></tr>`).join('')}
</table>`;
}

function rsvpBlock(subject) {
  const q = (n, t) => `<tr><td width="30" valign="top" style="padding:5px 0;"><div style="width:22px;height:22px;border-radius:11px;background:${C.basil};color:#fff;font:700 12px/22px ${FONT};text-align:center;">${n}</div></td><td style="padding:5px 0;font:400 15px/1.5 ${FONT};color:${C.ink};">${t}</td></tr>`;
  return `
  <div style="font:600 13px/1.4 ${FONT};letter-spacing:1px;text-transform:uppercase;color:${C.muted};margin-bottom:6px;">Tap to reply</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    ${button(mailto(subject, "Yes, I'm coming. Just me.\nDietary requirements: none"), '✓&nbsp; Yes, just me', { primary: true })}
    ${button(mailto(subject, "Yes, I'm coming and bringing 1 guest.\nDietary requirements: none"), '+1&nbsp; Yes, with a guest', { primary: true })}
  </tr><tr>
    ${button(mailto(subject, "Sorry, I can't make it."), '✕&nbsp; Can’t make it')}
    ${button(mailto(subject, 'Not sure yet, I will confirm soon.'), '?&nbsp; Not sure yet')}
  </tr></table>
  <div style="font:400 13px/1.5 ${FONT};color:${C.muted};margin:10px 0 22px;text-align:center;">Each button opens a ready-made reply. Edit the number or dietary line before you send.</div>
  <div style="background:${C.cream};border:1px dashed ${C.line};border-radius:12px;padding:16px 18px;margin-bottom:20px;">
    <div style="font:600 14px/1.4 ${FONT};color:${C.ink};margin-bottom:6px;">Or just hit Reply and tell us in your own words:</div>
    <table role="presentation" cellpadding="0" cellspacing="0">
      ${q(1, 'Are you coming?')}
      ${q(2, 'Bringing anyone? If so, how many?')}
      ${q(3, 'Any dietary requirements, for you or your guests?')}
    </table>
  </div>`;
}

const stopFooter = (subject) =>
  `Rather not hear from us about this event? <a href="${mailto(subject, 'Please stop emailing me.')}" style="color:${C.muted};">Stop these emails</a>.`;

export function inviteHtml({ subject, eventName, closesIst, guest }) {
  const fn = firstName(guest);
  return shell({
    preheader: `You're invited to ${eventName}. Tap a button to RSVP by ${closesIst}.`,
    eyebrow: "You're invited",
    title: eventName,
    inner: `<p style="margin:0 0 6px;font:400 17px/1.5 ${SERIF};">${fn ? `Dear ${esc(fn)},` : 'Hello,'}</p>
      <p style="margin:0;">We'd love to have you at <b>${esc(eventName)}</b>. Let us know if you can make it so we can save your seat and plan the menu.</p>
      ${detailCard([['Event', esc(eventName)], ['RSVP by', esc(closesIst)], ['Guest list', 'Closes when the RSVP window ends']])}
      ${rsvpBlock(subject)}`,
    footer: stopFooter(subject),
  });
}

export function reminderHtml({ subject, eventName, closesIst, guest, n }) {
  const fn = firstName(guest);
  return shell({
    preheader: `Reminder ${n} of 2: please RSVP for ${eventName} by ${closesIst}.`,
    eyebrow: `Friendly reminder · ${n} of 2`,
    title: eventName,
    inner: `<p style="margin:0 0 6px;font:400 17px/1.5 ${SERIF};">${fn ? `Hi ${esc(fn)},` : 'Hi,'}</p>
      <p style="margin:0;">We haven't heard back from you yet, and we'd hate to miss you. One tap is all it takes.</p>
      ${detailCard([['RSVP by', esc(closesIst)], ['Reminder', `${n} of 2 (we won't chase more than twice)`]])}
      ${rsvpBlock(subject)}`,
    footer: stopFooter(subject),
  });
}

export function clarifyHtml({ subject, eventName, closesIst, guest }) {
  const fn = firstName(guest);
  return shell({
    preheader: `Quick check: are you coming to ${eventName}, and how many people?`,
    eyebrow: 'Quick check',
    title: 'Just to confirm…',
    inner: `<p style="margin:0 0 6px;font:400 17px/1.5 ${SERIF};">${fn ? `Hi ${esc(fn)},` : 'Hi,'}</p>
      <p style="margin:0 0 4px;">Thanks for your reply about <b>${esc(eventName)}</b>. We couldn't tell for sure whether you're coming, or how many people you're bringing.</p>
      <p style="margin:0;color:${C.muted};">We'll only ask once. If your next reply is still unclear, we'll mark you as not attending so the caterer orders the right amount.</p>
      ${detailCard([['Reply by', esc(closesIst)]])}
      ${rsvpBlock(subject)}`,
    footer: `Questions about the event itself? Your host will be happy to help.`,
  });
}

export function waitlistHtml({ eventName, guest }) {
  const fn = firstName(guest);
  return shell({
    preheader: `${eventName} is full. You're on the waitlist; your seat is not confirmed.`,
    eyebrow: 'Waitlist',
    title: "You're on the waitlist",
    inner: `<p style="margin:0 0 6px;font:400 17px/1.5 ${SERIF};">${fn ? `Hi ${esc(fn)},` : 'Hi,'}</p>
      <p style="margin:0;">Thank you for replying. <b>${esc(eventName)}</b> is now full, so you're on the <b>waitlist</b>.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;"><tr><td style="background:#fdf1e7;border-left:4px solid ${C.brass};border-radius:8px;padding:14px 18px;font:600 15px/1.5 ${FONT};color:${C.ink};">
        Your seat is not confirmed. Please don't plan on attending unless the host contacts you.
      </td></tr></table>
      <p style="margin:0 0 18px;">If a seat opens up, your host will be in touch directly.</p>`,
    footer: `With thanks, the Basil &amp; Brass team.`,
  });
}

// Host email for a rejected file: the same content as the dashboard's "File not accepted" page.
export function inputProblemHtml({ eventId, errors, siteUrl }) {
  const red = '#b4432f';
  const items = errors
    .map((e, i) => `<tr><td width="34" valign="top" style="padding:9px 0;"><div style="width:24px;height:24px;border-radius:12px;background:#fbe9e5;color:${red};font:700 12px/24px ${FONT};text-align:center;">${i + 1}</div></td><td style="padding:9px 0;font:400 15px/1.5 ${FONT};color:${C.ink};border-bottom:1px solid ${C.line};">${esc(e)}</td></tr>`)
    .join('');
  const btn = (href, label, primary) =>
    `<a href="${href}" style="display:inline-block;margin:4px 6px 4px 0;background:${primary ? C.basil : '#fff'};color:${primary ? '#fff' : C.basil};border:1.5px solid ${C.basil};border-radius:999px;padding:11px 18px;font:600 14px/1.2 ${FONT};text-decoration:none;">${label}</a>`;
  return shell({
    preheader: `Your guest list${eventId ? ` for ${eventId}` : ''} was not accepted. ${errors.length} thing${errors.length === 1 ? '' : 's'} to fix. No guest was emailed.`,
    eyebrow: `File not accepted${eventId ? ` · ${eventId}` : ''}`,
    title: "Let's fix the guest list first",
    inner: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr><td style="background:#e8f2ec;border-left:4px solid ${C.basil};border-radius:8px;padding:13px 16px;font:600 15px/1.4 ${FONT};color:${C.basilDeep};">
        &#10003;&nbsp; No emails have been sent to any guest.
      </td></tr></table>
      <p style="margin:0 0 6px;font-weight:600;">${errors.length === 1 ? 'One thing needs fixing:' : `${errors.length} things need fixing:`}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${items}</table>
      <p style="margin:0 0 12px;">Fix these in the Excel file and upload it again. Invites go out the moment a clean file is accepted.</p>
      ${siteUrl ? `<div style="margin:0 0 20px;">${btn(`${siteUrl}/#upload`, 'Upload a corrected file', true)}${btn(`${siteUrl}/api/template`, 'Download the template', false)}</div>` : ''}`,
    footer: 'You are receiving this because your address is the host_email in the uploaded file.',
  });
}
