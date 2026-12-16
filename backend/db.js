const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'code_garden.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS leaderboard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_attempts INTEGER NOT NULL DEFAULT 0,
    accuracy REAL NOT NULL DEFAULT 100,
    completed_levels INTEGER NOT NULL DEFAULT 0,
    total_levels INTEGER NOT NULL DEFAULT 0,
    boss_completed INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'code',
    date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS game_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS codes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    lang TEXT NOT NULL,
    code TEXT NOT NULL,
    line_count INTEGER NOT NULL,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
`);

function extractPlayableLines(code) {
  if (!code || typeof code !== 'string') return [];
  return code
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);
}

function guessLang(code) {
  if (!code || typeof code !== 'string') return 'code';
  if (/#include\s*<[^>]+>|\b(std::|cout\b|cin\b|using\s+namespace\s+std|nullptr\b|vector\s*<)/.test(code)) {
    return /std::|cout\b|cin\b|namespace\s+std|class\s+\w+|nullptr/.test(code) ? 'cpp' : 'c';
  }
  if (/#include\s*"[^"]+"|\b(printf|scanf|malloc|free)\s*\(/.test(code)) return 'c';
  if (/\b(public\s+class|System\.out\.print|public\s+static\s+void\s+main|Scanner)\b/.test(code)) return 'java';
  if (/^\s*(def\s+\w+|from\s+\w+\s+import\b|elif\b)|\bprint\s*\(/m.test(code)) return 'python';
  if (/\b(console\.log|const\s+|let\s+|var\s+|function\s+\w+|=>)/.test(code)) return 'javascript';
  if (/<\/?[a-zA-Z]+[^>]*>/.test(code)) return 'html';
  return 'code';
}

function seedSamplesIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM codes').get();
  if (row && row.cnt > 0) return;

  const samples = [
    {
      id: 'sample-java',
      title: 'Hello Garden (Java)',
      lang: 'java',
      code:
        'public class Garden {\n' +
        '    public static void main(String[] args) {\n' +
        '        int flowers = 5;\n' +
        '        for (int i = 1; i <= flowers; i++) {\n' +
        '            System.out.println("Flower " + i);\n' +
        '        }\n' +
        '    }\n' +
        '}'
    },
    {
      id: 'sample-python',
      title: 'Count Seeds (Python)',
      lang: 'python',
      code:
        'def plant_seeds(count):\n' +
        '    total = 0\n' +
        '    for i in range(count):\n' +
        '        total = total + 1\n' +
        '        print("Planted seed", i + 1)\n' +
        '    return total\n' +
        '\n' +
        'plant_seeds(3)'
    },
    {
      id: 'sample-js',
      title: 'Sunny Greeting (JS)',
      lang: 'javascript',
      code:
        'function greet(name) {\n' +
        '    const msg = "Hello, " + name + "!";\n' +
        '    if (name.length > 0) {\n' +
        '        console.log(msg);\n' +
        '    }\n' +
        '    return msg;\n' +
        '}'
    }
  ];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO codes (id, title, lang, code, line_count, is_sample, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  const now = new Date().toISOString();
  for (const s of samples) {
    insert.run(s.id, s.title, s.lang, s.code, extractPlayableLines(s.code).length, now);
  }
}

seedSamplesIfEmpty();

function formatLeaderboardRow(r) {
  return {
    id: r.id,
    playerName: r.player_name,
    score: r.score,
    correctCount: r.correct_count,
    totalAttempts: r.total_attempts,
    accuracy: Number(r.accuracy),
    completedLevels: r.completed_levels,
    totalLevels: r.total_levels,
    bossCompleted: Boolean(r.boss_completed),
    language: r.language,
    date: r.date,
    createdAt: r.created_at
  };
}

function getLeaderboard(limit = 50) {
  const rows = db
    .prepare(`
      SELECT id, player_name, score, correct_count, total_attempts, accuracy,
             completed_levels, total_levels, boss_completed, language, date, created_at
      FROM leaderboard
      ORDER BY score DESC, accuracy DESC, completed_levels DESC, id DESC
      LIMIT ?
    `)
    .all(limit);
  return rows.map(formatLeaderboardRow);
}

function addLeaderboardEntry(input) {
  const rawName = String(input.playerName ?? input.n ?? 'Sprout').trim();
  const playerName = (rawName || 'Sprout').slice(0, 12);
  const score = Math.max(0, parseInt(input.score ?? input.s ?? 0, 10) || 0);
  const correctCount = Math.max(0, parseInt(input.correctCount ?? input.g ?? 0, 10) || 0);
  const totalAttempts = Math.max(correctCount, parseInt(input.totalAttempts ?? input.attempts ?? correctCount, 10) || 0);

  let accuracy;
  if (input.accuracy !== undefined && input.accuracy !== null && !Number.isNaN(Number(input.accuracy))) {
    accuracy = Math.max(0, Math.min(100, Math.round(Number(input.accuracy))));
  } else {
    accuracy = totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 100;
  }

  const completedLevels = Math.max(0, parseInt(input.completedLevels ?? input.completed_levels ?? 0, 10) || 0);
  const totalLevels = Math.max(completedLevels, parseInt(input.totalLevels ?? input.total_levels ?? completedLevels, 10) || 0);
  const bossCompleted = input.bossCompleted || input.b ? 1 : 0;
  const language = String(input.language || 'code').slice(0, 24);
  const nowIso = new Date().toISOString();
  const dateText = String(input.date ?? input.d ?? new Date().toLocaleDateString()).trim() || new Date().toLocaleDateString();

  const res = db
    .prepare(`
      INSERT INTO leaderboard (
        player_name, score, correct_count, total_attempts, accuracy,
        completed_levels, total_levels, boss_completed, language, date, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      playerName,
      score,
      correctCount,
      totalAttempts,
      accuracy,
      completedLevels,
      totalLevels,
      bossCompleted,
      language,
      dateText,
      nowIso
    );

  const inserted = db
    .prepare(`
      SELECT id, player_name, score, correct_count, total_attempts, accuracy,
             completed_levels, total_levels, boss_completed, language, date, created_at
      FROM leaderboard
      WHERE id = ?
    `)
    .get(res.lastInsertRowid);

  return {
    entry: inserted ? formatLeaderboardRow(inserted) : null,
    leaderboard: getLeaderboard(50)
  };
}

function clearLeaderboard() {
  db.exec('DELETE FROM leaderboard');
  return [];
}

const ALLOWED_STATE_KEYS = ['hero', 'settings', 'coins', 'levels', 'stickers', 'outputs', 'session'];

function getStateObject() {
  const state = {
    hero: null,
    settings: null,
    coins: 0,
    levels: {},
    stickers: 0,
    outputs: {},
    session: null
  };
  const rows = db.prepare('SELECT key, value FROM game_state').all();
  for (const r of rows) {
    if (!ALLOWED_STATE_KEYS.includes(r.key)) continue;
    try {
      state[r.key] = JSON.parse(r.value);
    } catch {
      // ignore malformed JSON
    }
  }
  return state;
}

function updateStateFields(payload) {
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO game_state (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  for (const key of ALLOWED_STATE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined) {
      upsert.run(key, JSON.stringify(payload[key]), now);
    }
  }
  return getStateObject();
}

function formatCodeRow(r) {
  return {
    id: r.id,
    title: r.title,
    lang: r.lang,
    code: r.code,
    lineCount: r.line_count,
    isSample: Boolean(r.is_sample),
    createdAt: r.created_at
  };
}

function listCodes() {
  const rows = db
    .prepare(`
      SELECT id, title, lang, code, line_count, is_sample, created_at
      FROM codes
      ORDER BY is_sample ASC, created_at DESC
    `)
    .all();
  return rows.map(formatCodeRow);
}

function saveCodeEntry(code, title) {
  const normalized = String(code || '').replace(/\r\n?/g, '\n');
  const playable = extractPlayableLines(normalized);
  if (!normalized.trim() || playable.length === 0) {
    return { error: 'Empty code' };
  }

  const existing = db
    .prepare('SELECT id, title, lang, code, line_count, is_sample, created_at FROM codes WHERE code = ? LIMIT 1')
    .get(normalized);
  if (existing) {
    return { item: formatCodeRow(existing), codes: listCodes() };
  }

  let cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    cleanTitle = playable[0].trim();
    if (cleanTitle.length > 36) cleanTitle = cleanTitle.slice(0, 36) + '...';
  }
  const lang = guessLang(normalized);
  const id = 'code-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO codes (id, title, lang, code, line_count, is_sample, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(id, cleanTitle, lang, normalized, playable.length, now);

  // Keep up to 25 non-sample programs
  const userRows = db
    .prepare('SELECT id FROM codes WHERE is_sample = 0 ORDER BY created_at DESC')
    .all();
  if (userRows.length > 25) {
    const del = db.prepare('DELETE FROM codes WHERE id = ?');
    for (const r of userRows.slice(25)) {
      del.run(r.id);
    }
  }

  const inserted = db
    .prepare('SELECT id, title, lang, code, line_count, is_sample, created_at FROM codes WHERE id = ?')
    .get(id);

  return { item: formatCodeRow(inserted), codes: listCodes() };
}

function deleteCodeEntry(id) {
  if (id) {
    db.prepare('DELETE FROM codes WHERE id = ? AND is_sample = 0').run(String(id));
  }
  return listCodes();
}

function saveProgramOutput(code, output) {
  const state = getStateObject();
  const outputs = state.outputs && typeof state.outputs === 'object' ? state.outputs : {};
  outputs[String(code)] = String(output ?? '');
  updateStateFields({ outputs });
  return outputs;
}

module.exports = {
  DB_PATH,
  db,
  extractPlayableLines,
  guessLang,
  getLeaderboard,
  addLeaderboardEntry,
  clearLeaderboard,
  getStateObject,
  updateStateFields,
  listCodes,
  saveCodeEntry,
  deleteCodeEntry,
  saveProgramOutput
};
