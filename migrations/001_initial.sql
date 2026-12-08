-- Step 1: initial schema for Arcametra Telegram bot

-- Staff (team members: admin, agent, co-worker). Role comes only from invites, never self-chosen.
CREATE TABLE staff (
  telegram_id BIGINT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'agent', 'co-worker')),
  name TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time invite codes (single-use, 24h expiry).
CREATE TABLE invites (
  code TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'agent', 'co-worker')),
  created_by BIGINT REFERENCES staff(telegram_id),
  expires_at TIMESTAMPTZ NOT NULL,
  used_by BIGINT REFERENCES staff(telegram_id),
  used_at TIMESTAMPTZ
);

-- Max customers linked to Arcametra accounts.
CREATE TABLE customers (
  telegram_id BIGINT PRIMARY KEY,
  arcametra_user_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_expires_at TIMESTAMPTZ NOT NULL,
  ai_count_today INTEGER NOT NULL DEFAULT 0,
  ai_count_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Support tickets (customer <-> live agent).
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(telegram_id),
  agent_id BIGINT REFERENCES staff(telegram_id),
  status TEXT NOT NULL CHECK (status IN ('open', 'claimed', 'closed')) DEFAULT 'open',
  rating INTEGER CHECK (rating >= 0 AND rating <= 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ
);

-- Ticket messages (text purged 30 days after ticket closes).
CREATE TABLE ticket_messages (
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  from_role TEXT NOT NULL CHECK (from_role IN ('customer', 'agent')),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (ticket_id, created_at)
);

-- Work reports from co-workers.
CREATE TABLE work_reports (
  id TEXT PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff(telegram_id),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Audit log for admin actions.
CREATE TABLE audit_log (
  actor_id BIGINT REFERENCES staff(telegram_id),
  action TEXT NOT NULL,
  target TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_invites_role_expires ON invites(role, expires_at);
CREATE INDEX idx_tickets_customer ON tickets(customer_id);
CREATE INDEX idx_tickets_agent ON tickets(agent_id);
CREATE INDEX idx_tickets_status ON tickets(status);
CREATE INDEX idx_ticket_messages_ticket ON ticket_messages(ticket_id);
CREATE INDEX idx_work_reports_staff ON work_reports(staff_id);
CREATE INDEX idx_audit_log_actor ON audit_log(actor_id);
