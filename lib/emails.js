import { inviteHtml, reminderHtml, clarifyHtml, waitlistHtml, inputProblemHtml } from './emailHtml.js';

// Every email the system sends. Every subject starts with [EVENT_ID] so the thread is easy to find.
const tag = (run) => `[${run.event_id}]`;
const hello = (g) => (g?.name ? `Hello ${g.name.split(' ')[0]},` : 'Hello,');
export function ist(d) {
  return new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST';
}
const eventName = (run) => run.event_name || run.event_id;

const ASK = `Just reply to this email in your own words and tell us:
  1. Are you coming?
  2. Are you bringing anyone? If so, how many people?
  3. Any dietary requirements, for you or anyone you bring?`;
const FOOT = `If you would rather not receive any more emails about this event, reply "please stop emailing me".`;

export function invite(run, g) {
  const subject = `${tag(run)} You're invited: ${eventName(run)} (please RSVP)`;
  return {
    subject,
    html: inviteHtml({ subject, eventName: eventName(run), closesIst: ist(run.closes_at), guest: g }),
    body: `${hello(g)}

You're invited to ${eventName(run)}.

${ASK}

Please reply by ${ist(run.closes_at)}, when the guest list closes.

${FOOT}

Basil & Brass`,
  };
}

export function reminder(run, g, n) {
  const subject = `${tag(run)} Reminder: please RSVP for ${eventName(run)}`;
  return {
    subject,
    html: reminderHtml({ subject, eventName: eventName(run), closesIst: ist(run.closes_at), guest: g, n }),
    body: `${hello(g)}

We haven't heard back from you about ${eventName(run)} yet. This is reminder ${n} of 2.

${ASK}

The guest list closes at ${ist(run.closes_at)}.

${FOOT}

Basil & Brass`,
  };
}

export function clarify(run, g) {
  const subject = `${tag(run)} Quick check on your RSVP for ${eventName(run)}`;
  return {
    subject,
    html: clarifyHtml({ subject, eventName: eventName(run), closesIst: ist(run.closes_at), guest: g }),
    body: `${hello(g)}

Thank you for your reply. We couldn't tell for sure whether you're coming, or how many people you're bringing, so we'd like to confirm.

Could you reply with a clear yes or no, and the number of people you're bringing (0 if it's just you)? Please also mention any dietary requirements.

We'll only ask once. If we can't tell from your next reply, we'll have to mark you as not attending so the caterer orders the right amount.

The guest list closes at ${ist(run.closes_at)}.

Basil & Brass`,
  };
}

export function waitlist(run, g) {
  const subject = `${tag(run)} You are on the waitlist for ${eventName(run)}`;
  return {
    subject,
    html: waitlistHtml({ eventName: eventName(run), guest: g }),
    body: `${hello(g)}

Thank you for replying. ${eventName(run)} is now full, so you are on the WAITLIST. Your seat is not confirmed.

If a seat opens up, the host will contact you. Please don't plan on attending unless you hear from the host.

Basil & Brass`,
  };
}

export function escalation(run, g) {
  return {
    subject: `${tag(run)} ESCALATION [${g.guest_id}]`,
    body: `The RSVP window for ${eventName(run)} closed at ${ist(run.closes_at)} and VIP guest ${g.guest_id}${g.name ? ` (${g.name}, ${g.email})` : ` (${g.email})`} has not replied${g.undeliverable ? ' (their email bounced)' : ''}.

They are NOT counted in the final headcount. Whether to hold a seat for them is your call.

Basil & Brass RSVP desk`,
  };
}

export function finalReport(run, report) {
  return {
    subject: `${tag(run)} Final headcount`,
    body: `${report.text}

Event: ${eventName(run)} | Venue capacity: ${run.capacity} | RSVP window closed: ${ist(run.closes_at)}
Waitlisted guests have been told they are on the waitlist. VIPs who did not reply were sent to you separately as ESCALATION emails and are not counted above.
This report goes to the host only; the caterer has not been contacted.`,
  };
}

export function inputProblem(eventId, errors, siteUrl = null) {
  return {
    html: inputProblemHtml({ eventId, errors, siteUrl }),
    subject: `[${eventId || 'NO-EVENT-ID'}] Guest list not accepted: please fix and re-upload`,
    body: `Your guest list could not be accepted, so no emails have been sent to any guest.

What needs fixing:
${errors.map((e) => `  - ${e}`).join('\n')}

Please correct the file and upload it again${siteUrl ? `: ${siteUrl}` : '.'}

Basil & Brass RSVP desk`,
  };
}
