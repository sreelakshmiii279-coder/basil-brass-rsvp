'use client';
import { useState } from 'react';
import { Sheet, Upload, Check } from './icons';

/** Drag-and-drop upload. Still a plain multipart form post, so it works without JavaScript too. */
export default function UploadForm() {
  const [file, setFile] = useState(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const pick = (f) => setFile(f && /\.xlsx$/i.test(f.name) ? f : f ? { name: f.name, bad: true } : null);

  return (
    <form action="/api/events" method="post" encType="multipart/form-data" onSubmit={() => setBusy(true)}>
      <label
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={() => setOver(false)}
      >
        <input
          type="file" name="file" required
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <div className="icon"><Sheet size={22} /></div>
        <b>{file ? 'Ready to upload' : 'Drop the guest list here'}</b>
        <span className="muted small">{file ? 'or click to choose a different file' : 'or click to browse · one .xlsx per event'}</span>
        {file && (
          <div>
            <span className="file" style={file.bad ? { color: 'var(--bad)' } : undefined}>
              {file.bad ? '⚠' : <Check size={14} />} {file.name}
              {file.size ? <span className="muted">· {(file.size / 1024).toFixed(1)} KB</span> : null}
            </span>
            {file.bad && <div className="small" style={{ color: 'var(--bad)', marginTop: 6 }}>This isn't an .xlsx file. It will be rejected with an explanation.</div>}
          </div>
        )}
      </label>
      <div className="spread" style={{ marginTop: 14 }}>
        <a href="/api/template" className="small">Download the template</a>
        <button className="btn" type="submit" disabled={!file || busy}>
          {busy ? <><span className="spin" /> Checking the file…</> : <><Upload size={17} /> Upload &amp; start RSVPs</>}
        </button>
      </div>
    </form>
  );
}
