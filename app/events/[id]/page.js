import { notFound } from 'next/navigation';
import { runStatus } from '@/lib/engine';
import { ist } from '@/lib/emails';
import AutoRefresh from './AutoRefresh';

export const dynamic = 'force-dynamic';

const STATE_LABEL = {
  invited: 'waiting for reply', attending: 'coming', declined: 'declined', opted_out: 'asked to be left alone',
  clarifying: 'asked to clarify', unclear_final: 'still unclear (not attending)',
};

export default async function EventPage({ params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const s = await runStatus(Number(id));
  if (!s) notFound();
  const { run, guests, emails, replies } = s;
  const closed = run.status === 'closed';
  const coming = guests.filter((g) => g.state === 'attending');
  const wanted = coming.reduce((n, g) => n + 1 + g.plus_ones, 0);

  return (
    <>
      {!closed && <AutoRefresh seconds={15} />}
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>{run.event_id}{run.event_name ? ` · ${run.event_name}` : ''}</h2>
          <span className={`pill ${run.status}`}>{closed ? 'window closed' : 'RSVPs open'}</span>
        </div>
        <p className="muted small">
          Run #{run.id} · host {run.host_email} · reminders every {run.reminder_gap_min} min (max 2) · window {run.window_min} min, closes{' '}
          <b>{ist(run.closes_at)}</b>
        </p>
        {(run.warnings || []).map((w) => <div key={w} className="alert warn small">{w}</div>)}
        <div className="grid">
          <div className="stat"><span className="muted small">Guests</span><b>{guests.length}</b></div>
          <div className="stat"><span className="muted small">Venue capacity</span><b>{run.capacity}</b></div>
          <div className="stat"><span className="muted small">{closed ? 'Final headcount' : 'Seats wanted so far'}</span><b>{closed ? run.report?.total : wanted}</b></div>
          <div className="stat"><span className="muted small">Replied</span><b>{guests.filter((g) => g.state !== 'invited').length}</b></div>
        </div>
      </section>

      {closed && run.report && (
        <section className="card">
          <h2>Final headcount <span className="muted small">(emailed to {run.host_email} as "[{run.event_id}] Final headcount")</span></h2>
          <pre className="report">{run.report.text}</pre>
        </section>
      )}

      <section className="card">
        <h2>Guests</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>ID</th><th>Name</th><th>VIP</th><th>Now</th><th>Plus-ones</th><th>Dietary</th><th>Reminders</th>{closed && <th>Final</th>}</tr></thead>
            <tbody>
              {guests.map((g) => (
                <tr key={g.id}>
                  <td>{g.guest_id}</td>
                  <td>{g.name || '–'}<div className="muted small">{g.email}{g.undeliverable ? ' · bounced' : ''}</div></td>
                  <td>{g.vip ? '★ VIP' : ''}</td>
                  <td><span className={`pill ${g.state}`}>{STATE_LABEL[g.state] || g.state}</span></td>
                  <td>{g.state === 'attending' ? g.plus_ones : '–'}</td>
                  <td className="small">{(g.dietary || []).map((d) => `${d.requirement} ×${d.count}`).join(', ') || '–'}</td>
                  <td>{g.reminders_sent}{g.clarify_sent ? ' + clarify' : ''}</td>
                  {closed && <td><span className={`pill ${g.final_status}`}>{g.final_status}</span> {g.seats}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Replies read</h2>
        {replies.length === 0 ? <p className="muted small">No replies yet.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>When</th><th>Guest</th><th>What they wrote</th><th>Read as</th><th>Result</th></tr></thead>
              <tbody>
                {replies.map((r) => (
                  <tr key={r.id}>
                    <td className="small">{ist(r.received_at)}</td>
                    <td>{r.guest_id || '?'}</td>
                    <td className="small" style={{ maxWidth: 320, whiteSpace: 'pre-wrap' }}>{String(r.text || '').slice(0, 400)}</td>
                    <td className="small">
                      {r.parsed ? `${r.parsed.attendance}${r.parsed.plus_ones != null ? `, +${r.parsed.plus_ones}` : ''}${r.parsed.opt_out ? ', opt-out' : ''}` : '–'}
                      {r.reader && <div className="muted">{r.reader}</div>}
                    </td>
                    <td className="small">{r.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Emails ({emails.length})</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>Type</th><th>To</th><th>Subject</th><th>Status</th><th>When</th></tr></thead>
            <tbody>
              {emails.map((e) => (
                <tr key={e.id}>
                  <td>{e.kind}</td>
                  <td className="small">{e.to_addr}</td>
                  <td className="small">
                    <details><summary>{e.subject}</summary><pre className="report small">{e.body}</pre></details>
                  </td>
                  <td><span className={`pill ${e.status}`}>{e.status}</span>{e.error && <div className="muted small">{e.error.slice(0, 120)}</div>}</td>
                  <td className="small">{ist(e.sent_at || e.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
