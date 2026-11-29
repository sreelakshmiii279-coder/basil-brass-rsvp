import { notFound } from 'next/navigation';
import { sql } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function Rejected({ params }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [r] = await sql`SELECT * FROM rejected_uploads WHERE id = ${Number(id)}`;
  if (!r) notFound();
  return (
    <section className="card">
      <h2>The guest list was not accepted</h2>
      <div className="alert bad">No emails have been sent to any guest.</div>
      <p>What needs fixing{r.event_id ? ` in ${r.event_id}` : ''}:</p>
      <ul>{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
      <p className="muted small">
        {r.host_email ? `The host (${r.host_email}) has been emailed this list.` : 'There is no valid host email in the file, so this page is the only place these problems are shown.'}
      </p>
      <a className="btn" href="/">Upload a corrected file</a>
    </section>
  );
}
