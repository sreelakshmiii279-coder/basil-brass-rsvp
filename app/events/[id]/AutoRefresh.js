'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Re-render the page every few seconds while the RSVP window is open, and nudge the status API (which nudges the loop). */
export default function AutoRefresh({ seconds = 15 }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      const runId = location.pathname.split('/').pop();
      fetch(`/api/events/${runId}`, { cache: 'no-store' }).catch(() => {}).finally(() => router.refresh());
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
