# Basil & Brass · RSVP Headcount Desk

MESA PGP C4 · Term 2 · AI with Mihirr Sose.

The host uploads one Excel guest list per event. The system emails every guest, chases the ones who don't reply, reads replies written in the guest's own words, applies the venue capacity and VIP rules, and emails the host one **Final headcount**, plus an **ESCALATION** for every VIP who didn't reply. It talks to guests and the host only. **It never contacts the caterer.**

- **Live:** https://basil-brass-headcount.vercel.app
- **Design, worked through Meher's method first** (Nine Checks → Five Pre-Build Decisions → components map → rules → Evidence Map → input checks → tests): [`DESIGN.md`](DESIGN.md)

## Input

An `.xlsx` in the template shape ([download from the app](/api/template)):

| Sheet | Columns |
|---|---|
| `Guests` | `guest_id`, `name`, `email`, `vip` (Yes/No) |
| `Event` (one row) | `event_id`, `event_name`, `venue_capacity`, `host_email`, `reminder_gap_minutes`, `rsvp_window_minutes` |

Two ways in:
- **Web page:** upload on the home page.
- **API (for scripts):** `POST /api/events` with the file as multipart form data (any field name; `file` is the usual one) or as the raw request body.
  - `201` → `{ accepted: true, run_id, event_id, closes_at, status_url, … }`. Invites go out immediately.
  - `422` → `{ accepted: false, errors: [...], guests_emailed: 0, host_notified }`. Nothing is sent to guests; the host is emailed the problems if the file has a valid host email.
  - `400` → no file in the request.
- `GET /api/events/{run_id}` → live state of every guest, every email, every reply, and the final `report` once the window closes.

## Output

When the RSVP window closes, the host gets one email, subject `[EV-01] Final headcount`:

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

TOTAL HEADCOUNT: 2

DIETARY REQUIREMENTS:
Vegetarian: 1
```

Each VIP who didn't reply gets a separate host email, `[EV-01] ESCALATION [G004]`, and is not counted. Every email subject starts with `[EVENT_ID]`.

## Rules (all in code, `lib/rules.js`)

- One invite per guest at upload. A guest with no reply gets a reminder after `reminder_gap_minutes`, **at most 2**, never after the window closes.
- Declined, or asked to be left alone → never emailed again (counted as DECLINED).
- "Maybe" or unclear → **one** clarifying email. Still unclear → counted as not attending (DECLINED).
- Plus-ones take seats. At close: **VIPs first, then reply order**, up to `venue_capacity`. A party that doesn't fit whole is WAITLISTED and told so by email; a smaller party later in the order can still take the remaining seats.
- A reply arriving after the window closes is ignored.

**The only AI step** is reading a reply (`lib/reader.js`, Gemini, temperature 0, fixed JSON schema). Only the reply text is sent to the model, never names or emails. The reply is treated as data, not instructions. If Gemini is down, a keyword reader takes over; if that is unsure, the reply counts as unclear and the guest gets the clarifying email. Nothing is guessed.

## How it runs

- **Next.js on Vercel**, deployed from this repo. **Neon Postgres** holds every run, guest state, email (outbox) and reply. Tests use a separate database.
- **Gmail:** SMTP to send, IMAP to read replies. Each email's Reply-To carries a tag (`name+bb12g345@gmail.com`), so a reply always maps to exactly one guest.
- **A self-waking loop** (`/api/heartbeat`) runs every minute while any event is open: send queued email → read new replies → queue reminders → close windows that have passed. Each heartbeat ticks, waits out the minute and calls itself; a token lease keeps exactly one loop alive, and it stops when nothing is pending. Uploads and event-page views restart it. No outside scheduler is needed (`/api/tick` is still there for one). Proven on live: a 3-minute event sent its reminders and closed with nobody touching it.
- Failures: email sends retry with back-off, and a bounced address marks the guest undeliverable. Gemini retries three times, then falls back to keywords. Every email sits in the outbox until it's sent, so nothing is lost.

## Tests

```bash
npm test             # 54 unit tests: input checks, rules, reader helpers
npm run harness      # 66 end-to-end checks over HTTP (BASE=https://… for the live site)
```

The harness covers: valid flow · reply reading ("bring my wife" = +1, maybe → clarify, opt-out) · reminders capped at 2 · VIP priority · capacity boundaries · escalation · waitlist emails · subject prefixes · decliners never re-emailed · late replies · prompt injection · 15 kinds of bad file · Hinglish, bare "Yes", empty and dietary-only replies · raw and multipart uploads · auth on internal endpoints.

## Run locally

```bash
npm install
cp .env.example .env   # fill in the values
npm run schema
npm run dev            # http://localhost:3600
```
Without `GMAIL_*` settings the app still runs: emails are recorded on the event page instead of sent.
