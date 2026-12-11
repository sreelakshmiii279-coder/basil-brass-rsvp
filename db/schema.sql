-- Basil & Brass RSVP desk. One "run" per uploaded file (the same event_id may be uploaded more than once).

CREATE TABLE IF NOT EXISTS runs (
  id               serial PRIMARY KEY,
  event_id         text NOT NULL,
  event_name       text,
  capacity         int  NOT NULL,
  host_email       text NOT NULL,
  reminder_gap_min int  NOT NULL,
  window_min       int  NOT NULL,
  status           text NOT NULL DEFAULT 'active',   -- active | closed
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,                      -- when the first invite went out
  closes_at        timestamptz,                      -- started_at + window
  closed_at        timestamptz,
  warnings         jsonb NOT NULL DEFAULT '[]',
  report           jsonb                              -- final lines, total, dietary
);

-- One row per guest: this is the per-guest state object, fixed before the run starts.
CREATE TABLE IF NOT EXISTS guests (
  id             serial PRIMARY KEY,
  run_id         int NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  row_order      int NOT NULL,
  guest_id       text NOT NULL,
  name           text,
  email          text NOT NULL,
  vip            boolean NOT NULL DEFAULT false,
  state          text NOT NULL DEFAULT 'invited',  -- invited | attending | declined | opted_out | clarifying | unclear_final
  plus_ones      int  NOT NULL DEFAULT 0,
  dietary        jsonb NOT NULL DEFAULT '[]',      -- [{requirement, count}]
  reminders_sent int  NOT NULL DEFAULT 0,
  clarify_sent   boolean NOT NULL DEFAULT false,
  replied_at     timestamptz,                      -- time of the reply that set the current answer (reply order)
  last_email_at  timestamptz,
  do_not_email   boolean NOT NULL DEFAULT false,
  undeliverable  boolean NOT NULL DEFAULT false,
  final_status   text,                             -- ATTENDING | DECLINED | WAITLISTED | NO_REPLY
  seats          int
);
CREATE INDEX IF NOT EXISTS guests_run ON guests(run_id);

-- Outbox: every email is queued here first, then sent. Nothing is lost if a send fails.
CREATE TABLE IF NOT EXISTS emails (
  id          serial PRIMARY KEY,
  run_id      int REFERENCES runs(id) ON DELETE CASCADE,
  guest_ref   int REFERENCES guests(id) ON DELETE CASCADE,
  kind        text NOT NULL,   -- invite | reminder | clarify | waitlist | escalation | final | input_problem
  to_addr     text NOT NULL,
  reply_to    text,
  subject     text NOT NULL,
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'queued',  -- queued | sending | sent | logged | failed
  attempts    int  NOT NULL DEFAULT 0,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX IF NOT EXISTS emails_status ON emails(status);
-- Optional HTML version of guest emails; body stays the plain-text fallback.
ALTER TABLE emails ADD COLUMN IF NOT EXISTS html text;
-- Message-ID from the mail provider (to match bounces), and earliest send time (for a delayed retry).
ALTER TABLE emails ADD COLUMN IF NOT EXISTS message_id text;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS not_before timestamptz;

-- Every inbound reply, what the reader made of it, and what the rules did with it.
CREATE TABLE IF NOT EXISTS replies (
  id          serial PRIMARY KEY,
  run_id      int REFERENCES runs(id) ON DELETE CASCADE,
  guest_ref   int REFERENCES guests(id) ON DELETE CASCADE,
  source_key  text UNIQUE,      -- IMAP message id, so a reply is never processed twice
  from_addr   text,
  received_at timestamptz NOT NULL,
  text        text,
  parsed      jsonb,
  reader      text,             -- gemini | keywords
  outcome     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Rejected uploads, kept so the host and the tester can see why.
CREATE TABLE IF NOT EXISTS rejected_uploads (
  id          serial PRIMARY KEY,
  event_id    text,
  host_email  text,
  errors      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meta (
  key   text PRIMARY KEY,
  value text,
  until timestamptz
);

ALTER TABLE guests ADD COLUMN IF NOT EXISTS opted_out boolean NOT NULL DEFAULT false;  -- asked to be left alone: permanent
