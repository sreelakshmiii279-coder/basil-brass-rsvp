// The brief's rules, as plain code. No AI here: the same inputs always give the same answer.
export const MAX_REMINDERS = 2;
export const MAX_PLUS_ONES = 5;

/**
 * What a reader result does to a guest's state.
 * parsed: { attendance: 'yes'|'no'|'maybe'|'unclear', plus_ones: int|null, dietary: [{requirement,count}], opt_out: bool }
 * Returns { patch, outcome, sendClarify }.
 */
export function applyReply(guest, parsed, receivedAt) {
  const at = receivedAt instanceof Date ? receivedAt : new Date(receivedAt);

  if (parsed.opt_out) {
    return {
      patch: { state: 'opted_out', opted_out: true, do_not_email: true, plus_ones: 0, dietary: [], replied_at: at },
      outcome: 'opted out: never emailed again, counted as declined',
      sendClarify: false,
    };
  }

  const plus = parsed.plus_ones == null ? 0 : Number(parsed.plus_ones);
  const plusOk = Number.isInteger(plus) && plus >= 0 && plus <= MAX_PLUS_ONES;

  if (parsed.attendance === 'yes' && plusOk) {
    const keepOrder = guest.state === 'attending' && guest.replied_at; // a follow-up from someone already coming keeps their place
    return {
      patch: {
        state: 'attending', plus_ones: plus, dietary: parsed.dietary || [],
        replied_at: keepOrder ? guest.replied_at : at,
        do_not_email: !!guest.opted_out,
      },
      outcome: `attending with ${plus} plus-one${plus === 1 ? '' : 's'}`,
      sendClarify: false,
    };
  }

  if (parsed.attendance === 'no') {
    return {
      patch: { state: 'declined', do_not_email: true, plus_ones: 0, dietary: [], replied_at: at },
      outcome: 'declined: never emailed again',
      sendClarify: false,
    };
  }

  // maybe, unclear, or a yes with an impossible number of plus-ones
  const why = parsed.attendance === 'yes' ? `plus-ones "${parsed.plus_ones}" outside 0-${MAX_PLUS_ONES}` : parsed.attendance;
  if (!guest.clarify_sent && !guest.do_not_email) {
    return {
      patch: { state: 'clarifying', clarify_sent: true, replied_at: at },
      outcome: `unclear (${why}): one clarifying email sent`,
      sendClarify: true,
    };
  }
  return {
    patch: { state: 'unclear_final', do_not_email: true, plus_ones: 0, dietary: [], replied_at: at },
    outcome: `still unclear (${why}) after clarifying: counted as not attending`,
    sendClarify: false,
  };
}

/** Is a reminder due for this guest right now? */
export function reminderDue(guest, run, now = new Date()) {
  if (run.status !== 'active' || !run.closes_at) return false;
  if (now >= new Date(run.closes_at)) return false;
  if (guest.state !== 'invited' || guest.do_not_email || guest.undeliverable) return false;
  if (guest.reminders_sent >= MAX_REMINDERS || !guest.last_email_at) return false;
  return now.getTime() - new Date(guest.last_email_at).getTime() >= run.reminder_gap_min * 60_000;
}

/**
 * Seats at window close. VIPs first, then everyone else, each group in reply order.
 * A party that doesn't fit whole is waitlisted; a smaller party later in the order may still take the remaining seats.
 * Returns [{ id, final_status, seats, escalate }].
 */
export function allocate(guests, capacity) {
  const order = (a, b) =>
    (a.vip === b.vip ? 0 : a.vip ? -1 : 1) ||
    new Date(a.replied_at).getTime() - new Date(b.replied_at).getTime() ||
    a.row_order - b.row_order;

  const result = new Map();
  let free = capacity;
  for (const g of guests.filter((g) => g.state === 'attending').sort(order)) {
    const party = 1 + (g.plus_ones || 0);
    if (party <= free) {
      free -= party;
      result.set(g.id, { id: g.id, final_status: 'ATTENDING', seats: party, escalate: false });
    } else {
      result.set(g.id, { id: g.id, final_status: 'WAITLISTED', seats: 0, escalate: false });
    }
  }
  for (const g of guests) {
    if (result.has(g.id)) continue;
    if (g.state === 'invited') result.set(g.id, { id: g.id, final_status: 'NO_REPLY', seats: 0, escalate: !!g.vip });
    else result.set(g.id, { id: g.id, final_status: 'DECLINED', seats: 0, escalate: false }); // declined, opted out, unclear
  }
  return guests.map((g) => result.get(g.id));
}

/** Merge [{requirement,count}] lists of seated guests into one count per requirement. */
export function dietaryTotals(guests) {
  const totals = new Map();
  for (const g of guests) {
    if (g.final_status !== 'ATTENDING') continue;
    for (const d of g.dietary || []) {
      const key = String(d.requirement || '').trim();
      const n = Number.isInteger(d.count) && d.count > 0 ? d.count : 1;
      if (!key) continue;
      totals.set(key, (totals.get(key) || 0) + n);
    }
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([requirement, count]) => ({ requirement, count }));
}

/** The final report, exactly in the brief's format. guests must carry final_status and seats. */
export function buildReport(run, guests) {
  const sorted = [...guests].sort((a, b) => a.row_order - b.row_order);
  const lines = sorted.map((g) => `${g.guest_id} | ${g.final_status} | ${g.seats}`);
  const total = sorted.reduce((s, g) => s + (g.seats || 0), 0);
  const dietary = dietaryTotals(sorted);
  const text = [
    ...lines,
    '',
    `TOTAL HEADCOUNT: ${total}`,
    '',
    'DIETARY REQUIREMENTS:',
    ...(dietary.length ? dietary.map((d) => `${d.requirement}: ${d.count}`) : ['None']),
  ].join('\n');
  return { lines, total, dietary, capacity: run.capacity, text };
}
