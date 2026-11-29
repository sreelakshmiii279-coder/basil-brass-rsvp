import { sql } from '@/lib/db';
import { ist } from '@/lib/emails';
import { mailConfigured } from '@/lib/mail';
import UploadForm from './UploadForm';
import { Mail, Bell, Chat, Users, Shield, Clock, Alert } from './icons';

export const dynamic = 'force-dynamic';

const STEPS = [
  { icon: Mail, title: 'Invite everyone', text: 'One email per guest: coming? bringing anyone? any dietary needs?' },
  { icon: Bell, title: 'Chase politely', text: 'No reply? A reminder after your gap, two at most. Decliners are never emailed again.' },
  { icon: Chat, title: 'Read real replies', text: '"Will bring my wife", "maybe": read in their words. Unclear gets one clarifying email.' },
  { icon: Users, title: 'Seat & report', text: 'VIPs first, then reply order, up to capacity. Overflow is waitlisted. You get one final email.' },
];

const SAMPLE = [
  ['G001 | ATTENDING | 2', 'att'], ['G002 | DECLINED | 0', 'dec'], ['G003 | WAITLISTED | 0', 'wl'], ['G004 | NO_REPLY | 0', 'nr'],
];

export default async function Home({ searchParams }) {
  const { error } = await searchParams;
  let runs = [];
  let dbError = null;
  try {
    runs = await sql`SELECT id, event_id, event_name, status, closes_at, capacity, (report->>'total')::int AS total,
                     (SELECT count(*)::int FROM guests g WHERE g.run_id = runs.id) AS guests,
                     (SELECT count(*)::int FROM guests g WHERE g.run_id = runs.id AND g.state <> 'invited') AS replied
                     FROM runs ORDER BY id DESC LIMIT 12`;
  } catch (e) {
    dbError = e.message;
  }

  return (
    <>
      {error && <div className="alert bad" style={{ marginBottom: 18 }}><Alert /> {error}</div>}
      {dbError && <div className="alert bad" style={{ marginBottom: 18 }}><Alert /> The database is unreachable right now: {dbError}</div>}

      <section className="hero" id="upload">
        <div>
          <div className="eyebrow">For event hosts</div>
          <h1>A headcount you can <span>actually trust</span>.</h1>
          <p className="sub">
            Upload the guest list. We email every guest, chase the quiet ones, read their replies in their own words and
            send you one final headcount with a dietary summary. Nobody on the team chases a single guest.
          </p>
          <div className="card">
            <UploadForm />
            {!mailConfigured() && (
              <p className="small muted" style={{ margin: '12px 0 0' }}>Email isn't connected on this deployment: emails are recorded on the event page instead of sent.</p>
            )}
          </div>
          <div className="trust">
            <span><Shield size={16} /> File checked first: if anything's wrong, no guest is emailed</span>
            <span><Clock size={16} /> Final headcount within your RSVP window</span>
          </div>
        </div>

        <div>
          <div className="mail">
            <div className="mail-head">
              <div className="mail-dots"><i /><i /><i /></div>
              <span>To: <b>host@yourcompany.com</b></span>
              <span>Subject: <b>[EV-01] Final headcount</b></span>
            </div>
            <pre className="mail-body">
              {SAMPLE.map(([l, c]) => <span key={l} className={c}>{l}{'\n'}</span>)}
              {'\n'}<span className="tot">TOTAL HEADCOUNT: 2</span>{'\n\n'}DIETARY REQUIREMENTS:{'\n'}Vegetarian: 1{'\n'}Jain: 1
            </pre>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            What lands in the host's inbox when the window closes. VIPs who didn't reply arrive separately as <b>[EV-01] ESCALATION [G004]</b>.
          </p>
        </div>
      </section>

      <section id="how" style={{ marginTop: 48 }}>
        <div className="eyebrow">How it works</div>
        <h2 style={{ fontSize: 28, margin: '6px 0 16px' }}>From spreadsheet to seat count, hands-free</h2>
        <div className="steps">
          {STEPS.map((s, i) => (
            <div className="step" key={s.title}>
              <div className="n"><s.icon size={16} /></div>
              <h3>{i + 1}. {s.title}</h3>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="events" style={{ marginTop: 48 }}>
        <div className="spread" style={{ marginBottom: 14 }}>
          <div>
            <div className="eyebrow">Your events</div>
            <h2 style={{ fontSize: 28, margin: '6px 0 0' }}>Recent RSVPs</h2>
          </div>
        </div>
        {runs.length === 0 ? (
          <div className="empty">No events yet. Upload a guest list to start the first one.</div>
        ) : (
          <div className="events">
            {runs.map((r) => {
              const pct = r.guests ? Math.round((r.replied / r.guests) * 100) : 0;
              return (
                <a key={r.id} href={`/events/${r.id}`} className="ev">
                  <div className="spread">
                    <span className="id">{r.event_id} · run #{r.id}</span>
                    <span className={`pill ${r.status}`}>{r.status === 'closed' ? 'Closed' : 'Open'}</span>
                  </div>
                  <h3>{r.event_name || r.event_id}</h3>
                  <div className="meter"><i style={{ width: `${pct}%` }} /></div>
                  <div className="meta">
                    <span>{r.replied}/{r.guests} replied</span>
                    <span>{r.status === 'closed' ? <b style={{ color: 'var(--ink)' }}>{r.total} / {r.capacity} seats</b> : `closes ${ist(r.closes_at)}`}</span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
