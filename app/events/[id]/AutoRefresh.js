'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** While the RSVP window is open: every few seconds ask the server to check for new replies now, then re-render. */
export default function AutoRefresh({ seconds = 10 }) {
  const router = useRouter();
  useEffect(() => {
    let busy = false;
    const id = setInterval(() => {
      if (busy || document.hidden) return;
      busy = true;
      const runId = location.pathname.split('/').pop();
      fetch(`/api/events/${runId}/sync`, { method: 'POST', cache: 'no-store' })
        .catch(() => {})
        .finally(() => { busy = false; router.refresh(); });
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
