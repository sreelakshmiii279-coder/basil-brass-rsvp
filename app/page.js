import { sql } from '@/lib/db';
import { ist } from '@/lib/emails';
import { mailConfigured } from '@/lib/mail';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }) {
  const { error } = await searchParams;
  let runs = [];
  let dbError = null;
  try {
    runs = await sql`SELECT id, event_id, event_name, status, closes_at, (report->>'total')::int AS total,
                     (SELECT count(*)::int FROM guests g WHERE g.run_id = runs.id) AS guests
                     FROM runs ORDER BY id DESC LIMIT 20`;
  } catch (e) {
    dbError = e.message;
  }

  return (
    <>
      {error && <div className="alert bad">{error}</div>}
      {dbError && <div className="alert bad">The database is unreachable right now: {dbError}</div>}

      <section className="card">
        <h2>Upload a guest list</h2>
        <p className="muted small">
          One Excel file per event, in the Basil &amp; Brass template: a <b>Guests</b> sheet (guest_id, name, email, vip) and an{' '}
          <b>Event</b> sheet (event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes).{' '}
          <a href="/api/template">Download the template</a>.
        </p>
        <form action="/api/events" method="post" encType="multipart/form-data" className="row">
          <input type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
          <button className="btn" type="submit">Upload and start RSVPs</button>
        </form>
        <p className="muted small" style={{ marginBottom: 0 }}>
          The file is checked first. If anything is wrong, nothing is sent to guests and the host is told what to fix.
          {!mailConfigured() && ' (Email is not connected on this deployment: emails are recorded on the event page instead of sent.)'}
        </p>
      </section>

      <section className="card">
        <h2>What happens next</h2>
        <ol className="steps small">
          <li>Every guest gets one email asking: coming? bringing anyone? any dietary needs?</li>
          <li>Guests who don't reply get a reminder after the event's reminder gap, at most two reminders.</li>
          <li>Replies are read in the guest's own words. A "maybe" or unclear reply gets one clarifying email; still unclear means not attending.</li>
          <li>Anyone who declines or asks to be left alone is never emailed again.</li>
          <li>When the RSVP window closes, seats go to VIPs first, then in reply order, up to venue capacity (plus-ones take seats). Anyone who doesn't fit is told they're on the waitlist.</li>
          <li>The host gets one <b>[EVENT] Final headcount</b> email, plus a separate <b>[EVENT] ESCALATION [Gxxx]</b> for every VIP who didn't reply. The caterer is never contacted.</li>
        </ol>
      </section>

      <section className="card">
        <h2>Recent events</h2>
        {runs.length === 0 ? (
          <p className="muted">No events yet.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead><tr><th>Run</th><th>Event</th><th>Guests</th><th>Status</th><th>Window closes</th><th>Headcount</th></tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td><a href={`/events/${r.id}`}>#{r.id}</a></td>
                    <td>{r.event_id}{r.event_name ? ` · ${r.event_name}` : ''}</td>
                    <td>{r.guests}</td>
                    <td><span className={`pill ${r.status}`}>{r.status}</span></td>
                    <td>{ist(r.closes_at)}</td>
                    <td>{r.total ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
