CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  color TEXT,
  tick_only INTEGER DEFAULT 0,
  min_minutes INTEGER,
  sort INTEGER DEFAULT 0,
  archived INTEGER DEFAULT 0
);

CREATE TABLE class_times (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  weekday INTEGER NOT NULL,
  start TEXT NOT NULL,
  end TEXT NOT NULL
);

CREATE TABLE class_skips (
  class_time_id TEXT NOT NULL,
  date TEXT NOT NULL,
  PRIMARY KEY (class_time_id, date)
);

CREATE TABLE deadlines (
  id TEXT PRIMARY KEY,
  activity_id TEXT,
  title TEXT NOT NULL,
  due_at TEXT,
  kind TEXT,
  note TEXT,
  done INTEGER DEFAULT 0,
  cal_event_id TEXT,
  cal_dirty INTEGER DEFAULT 0,
  deleted INTEGER DEFAULT 0
);

CREATE TABLE breaks (
  id TEXT PRIMARY KEY,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  label TEXT
);

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  note TEXT,
  at_ms INTEGER
);

-- key: prayer:fajr, habit:<id>, meal:<id>, workout, buy:<week>:<item>
CREATE TABLE ticks (
  key TEXT NOT NULL,
  date TEXT NOT NULL,
  PRIMARY KEY (key, date)
);

CREATE TABLE weighins (
  date TEXT PRIMARY KEY,
  kg REAL NOT NULL
);

CREATE TABLE meals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  what TEXT,
  kcal INTEGER,
  sort INTEGER DEFAULT 0
);

CREATE TABLE shop_items (
  id TEXT PRIMARY KEY,
  store TEXT,
  title TEXT NOT NULL,
  qty TEXT,
  sort INTEGER DEFAULT 0
);

CREATE TABLE cook_sections (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  steps TEXT,
  sort INTEGER DEFAULT 0
);

-- value holds JSON text, so numbers and strings come back with their types.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE push_subs (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT,
  auth TEXT
);

CREATE TABLE sent (
  key TEXT PRIMARY KEY,
  at_ms INTEGER
);

INSERT INTO settings (key, value) VALUES
  ('base_min', '120'),
  ('workout_min', '45'),
  ('nudge_time', '"20:00"'),
  ('due_alert_time', '"19:00"'),
  ('shop_day', '6'),
  ('start_kg', '60'),
  ('goal_kg', '70'),
  ('health_from', '"2026-12-19"');
