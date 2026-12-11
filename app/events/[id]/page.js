import { after } from 'next/server';
import { headers } from 'next/headers';
import { nudge } from '@/lib/heartbeat';
import { notFound } from 'next/navigation';
import { runStatus } from '@/lib/engine';
import { sql } from '@/lib/db';
import { pauseKey } from '@/lib/mail';
import { ist } from '@/lib/emails';
import { undeliverableTestAddress } from '@/lib/mail';
import AutoRefresh from './AutoRefresh';
import Countdown from './Countdown';
import { Alert, Star } from '../../icons';

export const dynamic = 'force-dynamic';

const STATE = {
  invited: ['Waiting', 'invited'], attending: ['Coming', 'attending'], declined: ['Declined', 'declined'],
  opted_out: ['Opted out', 'opted_out'], clarifying: ['Asked to clarify', 'clarifying'], unclear_final: ['Unclear: not coming', 'unclear_final'],
};
const FINAL = { ATTENDING: 'Attending', DECLINED: 'Declined', WAITLISTED: 'Waitlisted', NO_REPLY: 'No reply' };
const KIND = { invite: 'Invite', reminder: 'Reminder', clarify: 'Clarify', waitlist: 'Waitlist', escalation: 'Escalation', final: 'Final', input_problem: 'Problem' };
const initials = (g) => (g.name || g.guest_id).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const lineClass = (l) => (/ATTENDING/.test(l) ? 'att' : /DECLINED/.test(l) ? 'dec' : /WAITLISTED/.test(l) ? 'wl' : /NO_REPLY/.test(l) ? 'nr' : '');

export default async function EventPage({ params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const s = await runStatus(Number(id));
  if (!s) notFound();
  const hdrs = await headers();
  const origin = `${hdrs.get('x-forwarded-proto') || 'https'}://${hdrs.get('host')}`;
  after(() => nudge(origin).catch(() => {})); // revive the background loop if it has stopped
  const { run, guests, emails, replies } = s;
  const closed = run.status === 'closed';
  const replied = guests.filter((g) => g.state !== 'invited').length;
  const wanted = guests.filter((g) => g.state === 'attending').reduce((n, g) => n + 1 + g.plus_ones, 0);
  const seats = closed ? run.report?.total ?? 0 : wanted;
  const seatPct = Math.min(100, Math.round((seats / run.capacity) * 100));
  const vips = guests.filter((g) => g.vip).length;
  const report = run.report;
  const [mailPause] = await sql`SELECT until FROM meta WHERE key = ${pauseKey()} AND until > now()`;
  const queuedCount = emails.filter((e) => e.status === 'queued').length;
  const testAddrs = guests.filter((g) => undeliverableTestAddress(g.email)).length;

  return (
    <div className="stack">
      {!closed && <AutoRefresh seconds={10} />}

      <section className="card ev-head">
        <div className="spread">
          <span className="eyebrow">{run.event_id} · run #{run.id}</span>
          <span className={`pill ${run.status}`}>{closed ? 'Window closed' : 'RSVPs open'}</span>
        </div>
        <h1>{run.event_name || run.event_id}</h1>
        <div className="facts">
          <span>Host <b>{run.host_email}</b></span>
          <span>Reminders every <b>{run.reminder_gap_min} min</b> (max 2)</span>
          <span>Window <b>{run.window_min} min</b>, closes <b>{ist(run.closes_at)}</b></span>
        </div>
        <Countdown startedAt={run.started_at} closesAt={run.closes_at} closed={closed} />
        {mailPause && <div className="alert warn" style={{ marginTop: 12 }}><Alert size={16} /> The email provider has paused sending from this account for now (sending limit). {queuedCount ? `${queuedCount} email${queuedCount === 1 ? ' is' : 's are'} queued and` : 'Emails'} will go out automatically when sending resumes (next try at {ist(mailPause.until)}). Nothing is lost; replies are still being read.</div>}
        {testAddrs > 0 && <div className="alert warn" style={{ marginTop: 12 }}><Alert size={16} /> {testAddrs === guests.length ? 'All' : testAddrs} guest address{testAddrs === 1 ? '' : 'es'} {testAddrs === 1 ? 'is a placeholder' : 'are placeholders'} (example.com / .test), so no real email went to {testAddrs === 1 ? 'it' : 'them'} and no reply can come back. Use real addresses to try live replies.</div>}
        {(run.warnings || []).map((w) => <div key={w} className="alert warn" style={{ marginTop: 12 }}><Alert size={16} /> {w}</div>)}
      </section>

      <section className="tiles">
        <div className="tile"><div className="label">Guests invited</div><div className="value">{guests.length}</div><div className="small muted">{vips} VIP{vips === 1 ? '' : 's'}</div></div>
        <div className="tile">
          <div className="label">Replied</div><div className="value">{replied}<small> / {guests.length}</small></div>
          <div className="meter"><i style={{ width: `${guests.length ? (replied / guests.length) * 100 : 0}%` }} /></div>
        </div>
        <div className="tile">
          <div className="label">{closed ? 'Final headcount' : 'Seats wanted so far'}</div>
          <div className="value">{seats}<small> / {run.capacity}</small></div>
          <div className={`meter${seats >= run.capacity ? ' full' : ''}`}><i style={{ width: `${seatPct}%` }} /></div>
        </div>
        <div className="tile"><div className="label">Emails sent</div><div className="value">{emails.filter((e) => e.status === 'sent' || e.status === 'logged').length}</div><div className="small muted">{emails.filter((e) => e.status === 'queued').length} queued{emails.some((e) => e.status === 'blocked') ? ` · ${emails.filter((e) => e.status === 'blocked').length} blocked` : ''}</div></div>
      </section>

      {closed && report && (
        <section className="two">
          <div className="mail">
            <div className="mail-head">
              <div className="mail-dots"><i /><i /><i /></div>
              <span>To: <b>{run.host_email}</b></span>
              <span>Subject: <b>[{run.event_id}] Final headcount</b></span>
            </div>
            <pre className="mail-body">
              {report.lines.map((l) => <span key={l} className={lineClass(l)}>{l}{'\n'}</span>)}
              {'\n'}<span className="tot">TOTAL HEADCOUNT: {report.total}</span>{'\n\n'}DIETARY REQUIREMENTS:{'\n'}
              {report.dietary.length ? report.dietary.map((d) => `${d.requirement}: ${d.count}`).join('\n') : 'None'}
            </pre>
          </div>
          <div className="card">
            <h2>Sent to the host</h2>
            <p className="lede">The caterer is never contacted. The host passes this number on.</p>
            {emails.some((e) => e.status === 'blocked' && ['final', 'escalation'].includes(e.kind)) && (
              <div className="alert warn" style={{ marginBottom: 12 }}><Alert size={16} /> The mail provider blocked {emails.some((e) => e.status === 'blocked' && e.kind === 'final') ? 'the Final headcount email' : 'an escalation email'} to the host (spam filter). It is retried automatically (after 4, 15 and 45 minutes); the report on this page is the same.</div>
            )}
            <div className="mails">
              {emails.filter((e) => ['final', 'escalation'].includes(e.kind)).map((e) => (
                <div key={e.id} className="spread small" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                  <span><b>{e.subject}</b></span><span className={`pill ${e.status}`}>{e.status}</span>
                </div>
              ))}
            </div>
            {emails.some((e) => e.kind === 'waitlist') && (
              <p className="small muted" style={{ marginBottom: 0 }}>{emails.filter((e) => e.kind === 'waitlist').length} waitlisted guest(s) were told clearly that they're on the waitlist.</p>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <div className="spread"><h2>Guests</h2><span className="small muted">Seats go to VIPs first, then in reply order</span></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Guest</th><th>Status</th><th>Party</th><th>Dietary</th><th>Emails</th>{closed && <th>Final</th>}</tr></thead>
            <tbody>
              {guests.map((g) => {
                const [label, cls] = STATE[g.state] || [g.state, ''];
                return (
                  <tr key={g.id}>
                    <td>
                      <div className="who">
                        <div className={`avatar${g.vip ? ' vip' : ''}`}>{initials(g)}</div>
                        <div>
                          <div><b>{g.name || g.guest_id}</b> <span className="muted small">{g.guest_id}</span>{' '}{g.vip && <span className="pill vip"><Star size={11} /> VIP</span>}</div>
                          <div className="email">{g.email}{g.undeliverable ? ' · bounced' : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td><span className={`pill ${cls}`}>{label}</span></td>
                    <td>{g.state === 'attending' ? (g.plus_ones ? `1 + ${g.plus_ones}` : 'Just them') : <span className="muted">–</span>}</td>
                    <td>{(g.dietary || []).length ? g.dietary.map((d) => <span key={d.requirement} className="tag">{d.requirement}{d.count > 1 ? ` ×${d.count}` : ''}</span>) : <span className="muted">–</span>}</td>
                    <td className="small muted">{g.reminders_sent ? `${g.reminders_sent} reminder${g.reminders_sent > 1 ? 's' : ''}` : 'Invite'}{g.clarify_sent ? ' · clarify' : ''}</td>
                    {closed && <td><span className={`pill ${g.final_status}`}>{FINAL[g.final_status]}</span> <b style={{ marginLeft: 4 }}>{g.seats}</b></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="two">
        <div className="card">
          <h2>Replies</h2>
          <p className="lede">What guests wrote, and how it was read. Only the reply text is read by AI; rules decide everything else.</p>
          {replies.length === 0 ? <div className="empty">No replies yet.</div> : (
            <div className="feed">
              {[...replies].reverse().map((r) => (
                <div className="bubble" key={r.id}>
                  <div className="top"><b style={{ color: 'var(--ink)' }}>{r.guest_id || 'Unknown sender'}</b><span>{ist(r.received_at)}</span></div>
                  <q>{String(r.text || '').split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 260) || '(empty)'}</q>
                  <div className="read">
                    {r.parsed && <span className={`pill plain ${r.parsed.opt_out ? 'opted_out' : r.parsed.attendance === 'yes' ? 'attending' : r.parsed.attendance === 'no' ? 'declined' : 'clarifying'}`}>
                      {r.parsed.opt_out ? 'opt-out' : r.parsed.attendance}{r.parsed.plus_ones ? ` · +${r.parsed.plus_ones}` : ''}
                    </span>}
                    <span>{r.outcome}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Email log</h2>
          <p className="lede">Every email, in the order it went out. Click one to read it.</p>
          <div className="mails">
            {[...emails].reverse().map((e) => (
              <details key={e.id}>
                <summary>
                  <span className="kind">{KIND[e.kind] || e.kind}</span>
                  <span className="subj">{e.subject}<small>{e.to_addr} · {ist(e.sent_at || e.created_at)}</small></span>
                  <span className={`pill ${e.status}`}>{e.status}</span>
                </summary>
                <pre>{e.body}</pre>
              </details>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
