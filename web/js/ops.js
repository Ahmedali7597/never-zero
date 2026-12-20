// Shared op validation and local apply for Never Zero. Imported by the browser
// app and the Worker, so keep it plain ES module JS with no Node-only APIs.

const BAD = Symbol('bad');
const TEXT_MAX = 200;
const TEXT_LIMITS = { note: 140, steps: 4000 };
const ID_MAX = 200;
const TICK_KEY_MAX = 80;

// Own keys only, so 'constructor', 'toString' and '__proto__' are not tables.
const tableDef = (t) => (Object.prototype.hasOwnProperty.call(TABLES, t) ? TABLES[t] : null);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const TABLES = {
  activities: {
    pk: 'id',
    cols: {
      id: 'text', type: 'text', name: 'text', code: 'text', color: 'text',
      tick_only: 'int', min_minutes: 'int', sort: 'int', archived: 'int', per_week: 'int',
    },
  },
  class_times: {
    pk: 'id',
    cols: { id: 'text', activity_id: 'text', weekday: 'int', start: 'time', end: 'time' },
  },
  deadlines: {
    pk: 'id',
    cols: { id: 'text', activity_id: 'text', title: 'text', due_at: 'datetime', kind: 'text', note: 'text', done: 'int' },
  },
  breaks: {
    pk: 'id',
    cols: { id: 'text', start_date: 'date', end_date: 'date', label: 'text' },
  },
  entries: {
    pk: 'id',
    cols: { id: 'text', date: 'date', activity_id: 'text', minutes: 'int', note: 'text', at_ms: 'int' },
  },
  weighins: {
    pk: 'date',
    cols: { date: 'date', kg: 'real' },
  },
  meals: {
    pk: 'id',
    cols: { id: 'text', title: 'text', what: 'text', kcal: 'int', sort: 'int' },
  },
  shop_items: {
    pk: 'id',
    cols: { id: 'text', store: 'text', title: 'text', qty: 'text', sort: 'int' },
  },
  cook_sections: {
    pk: 'id',
    cols: { id: 'text', title: 'text', steps: 'text', sort: 'int' },
  },
};

const SETTINGS = {
  base_min: 'int',
  workout_min: 'int',
  nudge_time: 'time',
  due_alert_time: 'time',
  term_start: 'date',
  term_end: 'date',
  start_kg: 'real',
  goal_kg: 'real',
  shop_day: 'int',
  health_from: 'date',
  timer_activity: 'text',
  timer_start: 'int',
};

// Every NOT NULL column in worker/migrations/0001_init.sql, so a bad row fails here and not in D1.
const REQUIRED = {
  activities: ['type', 'name'],
  class_times: ['activity_id', 'weekday', 'start', 'end'],
  deadlines: ['title'],
  breaks: ['start_date', 'end_date'],
  entries: ['date', 'activity_id', 'minutes'],
  weighins: ['kg'],
  meals: ['title'],
  shop_items: ['title'],
  cook_sections: ['title'],
};

// Range rules for settings after the type check. shop_day is a weekday index, 0 = Sun ... 6 = Sat.
const SETTING_OK = { shop_day: (n) => n >= 0 && n <= 6 };

// Per-column range rules: entries clamp minutes, weighins reject out-of-range kg.
const FIT = {
  activities: { per_week: (n) => Math.min(7, Math.max(1, n)) },
  entries: { minutes: (n) => Math.min(720, Math.max(1, n)) },
  weighins: { kg: (n) => (n >= 30 && n <= 200 ? n : BAD) },
};

function coerce(type, v, col) {
  if (v === null || v === '') return null;
  if (type === 'text') {
    const s = String(v).trim();
    return s === '' ? null : s.slice(0, TEXT_LIMITS[col] ?? TEXT_MAX);
  }
  if (type === 'int') {
    if (typeof v !== 'number' && typeof v !== 'string') return BAD;
    const n = Number(v);
    return Number.isInteger(n) ? n : BAD;
  }
  if (type === 'real') {
    const n = Number(String(v).trim().replace(',', '.'));
    return Number.isFinite(n) ? n : BAD;
  }
  const s = String(v).trim();
  if (type === 'date') return DATE_RE.test(s) ? s : BAD;
  if (type === 'time') return TIME_RE.test(s) ? s : BAD;
  if (type === 'datetime') return DATETIME_RE.test(s) ? s : BAD;
  return BAD;
}

function validateRow(table, raw) {
  const def = tableDef(table);
  const out = {};
  for (const [col, type] of Object.entries(def.cols)) {
    if (raw[col] === undefined) continue;
    let v = coerce(type, raw[col], col);
    if (v === BAD) return null;
    const fit = FIT[table]?.[col];
    if (fit && v !== null) {
      v = fit(v);
      if (v === BAD) return null;
    }
    out[col] = v;
  }
  for (const col of REQUIRED[table] ?? []) {
    if (out[col] === null || out[col] === undefined) return null;
  }
  if (out[def.pk] === null || out[def.pk] === undefined) return null;
  // A class ends after it starts, on a weekday 1 (Mon) to 7 (Sun). A reversed class would lower the free-time balance.
  if (table === 'class_times' && (out.weekday < 1 || out.weekday > 7 || out.end <= out.start)) return null;
  return out;
}

function validateId(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s === '' || s.length > ID_MAX ? null : s;
}

function validatePut(op) {
  if (!tableDef(op.table) || !op.row || typeof op.row !== 'object') return null;
  const row = validateRow(op.table, op.row);
  return row ? { op: 'put', table: op.table, row } : null;
}

function validateDel(op) {
  const id = tableDef(op.table) ? validateId(op.id) : null;
  return id ? { op: 'del', table: op.table, id } : null;
}

function validateTick(op) {
  const key = typeof op.key === 'string' ? op.key.trim() : '';
  if (key === '' || key.length > TICK_KEY_MAX) return null;
  const date = coerce('date', op.date, 'date');
  if (date === BAD || date === null || typeof op.on !== 'boolean') return null;
  return { op: 'tick', key, date, on: op.on };
}

function validateSkip(op) {
  const classTimeId = validateId(op.class_time_id);
  const date = coerce('date', op.date, 'date');
  if (!classTimeId || date === BAD || date === null || typeof op.on !== 'boolean') return null;
  return { op: 'skip', class_time_id: classTimeId, date, on: op.on };
}

function validateSetting(op) {
  if (!Object.prototype.hasOwnProperty.call(SETTINGS, op.key)) return null;
  // Empty text is a real value: timer_activity '' means no timer.
  if (SETTINGS[op.key] === 'text') {
    return typeof op.value === 'string'
      ? { op: 'setting', key: op.key, value: op.value.trim().slice(0, TEXT_MAX) }
      : null;
  }
  const value = coerce(SETTINGS[op.key], op.value, op.key);
  if (value === BAD || value === null) return null;
  if (SETTING_OK[op.key] && !SETTING_OK[op.key](value)) return null;
  return { op: 'setting', key: op.key, value };
}

// Returns the cleaned op, or null if the op must be dropped.
export function validateOp(op) {
  if (!op || typeof op !== 'object') return null;
  switch (op.op) {
    case 'put': return validatePut(op);
    case 'del': return validateDel(op);
    case 'tick': return validateTick(op);
    case 'skip': return validateSkip(op);
    case 'setting': return validateSetting(op);
    default: return null;
  }
}

// Set or clear an item in a list. Setting twice keeps one; clearing an absent item is a no-op.
function setFlag(list, matches, on, item) {
  const i = list.findIndex(matches);
  if (on && i === -1) list.push(item);
  if (!on && i !== -1) list.splice(i, 1);
}

function applyPut(state, op) {
  const def = tableDef(op.table);
  if (!def) return;
  const pk = def.pk;
  const list = state[op.table];
  const i = list.findIndex((r) => r[pk] === op.row[pk]);
  if (i === -1) list.push({ ...op.row });
  else Object.assign(list[i], op.row);
}

function applyDel(state, op) {
  const def = tableDef(op.table);
  if (!def) return;
  const list = state[op.table];
  if (op.table === 'activities') {
    const a = list.find((r) => r.id === op.id);
    if (a) a.archived = 1;
    return;
  }
  const pk = def.pk;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i][pk] === op.id) list.splice(i, 1);
  }
}

// Mutates the JSON state the same way the server does.
export function applyOp(state, op) {
  switch (op.op) {
    case 'put':
      return applyPut(state, op);
    case 'del':
      return applyDel(state, op);
    case 'tick':
      return setFlag(state.ticks, (t) => t.key === op.key && t.date === op.date, op.on, { key: op.key, date: op.date });
    case 'skip':
      return setFlag(
        state.class_skips,
        (s) => s.class_time_id === op.class_time_id && s.date === op.date,
        op.on,
        { class_time_id: op.class_time_id, date: op.date },
      );
    case 'setting':
      state.settings[op.key] = op.value;
      return;
  }
}

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';

export function newId() {
  let s = Date.now().toString(36);
  for (let i = 0; i < 4; i++) s += B36[Math.floor(Math.random() * 36)];
  return s;
}
