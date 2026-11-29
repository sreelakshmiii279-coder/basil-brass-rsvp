import { notFound } from 'next/navigation';
import { sql } from '@/lib/db';
import { Alert, Shield, Upload } from '../../icons';

export const dynamic = 'force-dynamic';

export default async function Rejected({ params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [r] = await sql`SELECT * FROM rejected_uploads WHERE id = ${Number(id)}`;
  if (!r) notFound();
  return (
    <section className="card" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="eyebrow" style={{ color: 'var(--bad)' }}>File not accepted{r.event_id ? ` · ${r.event_id}` : ''}</div>
      <h1 style={{ fontSize: 30, margin: '6px 0 10px' }}>Let's fix the guest list first</h1>
      <div className="alert ok"><Shield size={18} /> No emails have been sent to any guest.</div>
      <p style={{ marginBottom: 0 }}>{r.errors.length === 1 ? 'One thing needs fixing:' : `${r.errors.length} things need fixing:`}</p>
      <ul className="issues">{r.errors.map((e) => <li key={e}><Alert size={18} /> {e}</li>)}</ul>
      <p className="small muted">
        {r.host_email ? <>The host (<b>{r.host_email}</b>) has been emailed this list.</> : 'There is no valid host email in the file, so this page is the only place these problems are shown.'}
      </p>
      <div className="row">
        <a className="btn" href="/#upload"><Upload size={17} /> Upload a corrected file</a>
        <a className="btn ghost" href="/api/template">Download the template</a>
      </div>
    </section>
  );
}
