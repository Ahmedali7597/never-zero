-- Weekly habit target: NULL = daily, 1..7 = times a week.
ALTER TABLE activities ADD COLUMN per_week INTEGER;
