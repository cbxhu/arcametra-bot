-- Step 4: AI daily message counter + conversation history (last 4 turns).
-- One row per user. count resets daily at Asia/Kolkata midnight.
-- Do not edit migrations that already ran; this is a new numbered file.

CREATE TABLE ai_daily_counts (
  telegram_id BIGINT PRIMARY KEY,
  count_today INTEGER NOT NULL DEFAULT 0,
  count_date TEXT NOT NULL,          -- 'YYYY-MM-DD' in Asia/Kolkata
  history JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
