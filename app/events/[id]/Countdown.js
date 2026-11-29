'use client';
import { useEffect, useState } from 'react';

/** "Closes in 12:04" plus a progress bar across the RSVP window. */
export default function Countdown({ startedAt, closesAt, closed }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (closed) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [closed]);
  const start = new Date(startedAt).getTime();
  const end = new Date(closesAt).getTime();
  const left = Math.max(0, end - now);
  const pct = closed ? 100 : Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000);
  const label = closed
    ? 'RSVP window closed'
    : left === 0
      ? 'Closing now: tallying the final headcount…'
      : <>Closes in <span className="countdown">{mm >= 60 ? `${Math.floor(mm / 60)}h ${mm % 60}m` : `${mm}:${String(ss).padStart(2, '0')}`}</span></>;
  return (
    <div>
      <div className="progress"><i style={{ width: `${pct}%` }} /></div>
      <div className="small muted" style={{ marginTop: 8 }}>{label}</div>
    </div>
  );
}
