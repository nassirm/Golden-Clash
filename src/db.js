const path = require("path");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const dbPath = path.join(__dirname, "..", "data", "golden-clash.sqlite");
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'user')) DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_a TEXT NOT NULL,
    team_b TEXT NOT NULL,
    kickoff_at TEXT,
    status TEXT NOT NULL CHECK(status IN ('open', 'closed', 'finished')) DEFAULT 'open',
    score_a INTEGER,
    score_b INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    score_a INTEGER NOT NULL,
    score_b INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, match_id)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('open', 'closed', 'finished')) DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS group_teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    team_name TEXT NOT NULL,
    initial_position INTEGER NOT NULL CHECK(initial_position BETWEEN 1 AND 4),
    final_position INTEGER CHECK(final_position BETWEEN 1 AND 4),
    UNIQUE(group_id, initial_position)
  );

  CREATE TABLE IF NOT EXISTS group_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES group_teams(id) ON DELETE CASCADE,
    predicted_position INTEGER NOT NULL CHECK(predicted_position BETWEEN 1 AND 4),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, group_id, team_id),
    UNIQUE(user_id, group_id, predicted_position)
  );
`);

const defaultGroups = [
  ["A", ["Mexico", "South Africa", "South Korea", "Czechia"]],
  ["B", ["Canada", "Bosnia", "Qatar", "Switzerland"]],
  ["C", ["Brazil", "Morocco", "Haiti", "Scotland"]],
  ["D", ["United States", "Paraguay", "Australia", "Turkiye"]],
  ["E", ["Germany", "Curacao", "Ivory Coast", "Ecuador"]],
  ["F", ["Netherlands", "Japan", "Sweden", "Tunisia"]],
  ["G", ["Belgium", "Egypt", "Iran", "New Zealand"]],
  ["H", ["Spain", "Cabo Verde", "Saudi Arabia", "Uruguay"]],
  ["I", ["France", "Senegal", "Iraq", "Norway"]],
  ["J", ["Argentina", "Algeria", "Austria", "Jordan"]],
  ["K", ["Portugal", "DR Congo", "Uzbekistan", "Colombia"]],
  ["L", ["England", "Croatia", "Ghana", "Panama"]]
];

function seedAdmin() {
  const username = process.env.ADMIN_USERNAME || "admin";
  const existing = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
  if (existing) return;

  const password = process.env.ADMIN_PASSWORD || "admin123";
  const name = process.env.ADMIN_NAME || "المدير";
  const passwordHash = bcrypt.hashSync(password, 12);
  db.prepare(`
    INSERT INTO users (name, username, password_hash, role)
    VALUES (?, ?, ?, 'admin')
  `).run(name, username, passwordHash);
}

function seedGroups() {
  const existing = db.prepare("SELECT COUNT(*) AS count FROM groups").get();
  if (existing.count > 0) return;

  const insertGroup = db.prepare("INSERT INTO groups (code, name) VALUES (?, ?)");
  const insertTeam = db.prepare(`
    INSERT INTO group_teams (group_id, team_name, initial_position, final_position)
    VALUES (?, ?, ?, ?)
  `);

  const seed = db.transaction(() => {
    defaultGroups.forEach(([code, teams]) => {
      const group = insertGroup.run(code, `Group ${code}`);
      teams.forEach((teamName, index) => {
        const position = index + 1;
        insertTeam.run(group.lastInsertRowid, teamName, position, position);
      });
    });
  });

  seed();
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    createdAt: user.created_at
  };
}

module.exports = { db, seedAdmin, seedGroups, publicUser };
