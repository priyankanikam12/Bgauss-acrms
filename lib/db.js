'use strict';
/* SQLite storage layer (uses Node's built-in node:sqlite — no native builds needed). */
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'acrms.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, name TEXT, role TEXT, hub TEXT, city TEXT, partner TEXT,
  email TEXT, pass_hash TEXT, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cases(
  id TEXT PRIMARY KEY, json TEXT NOT NULL, status TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS masters(key TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, json TEXT, at TEXT
);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
`);

const S = {
  getMaster: db.prepare('SELECT json FROM masters WHERE key=?'),
  setMaster: db.prepare('INSERT INTO masters(key,json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET json=excluded.json'),
  getMeta: db.prepare('SELECT value FROM meta WHERE key=?'),
  setMeta: db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'),
  getCase: db.prepare('SELECT json FROM cases WHERE id=?'),
  putCase: db.prepare('INSERT INTO cases(id,json,status,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json,status=excluded.status'),
  allCases: db.prepare('SELECT json FROM cases ORDER BY created_at DESC'),
  addLog: db.prepare('INSERT INTO logs(kind,json,at) VALUES(?,?,?)'),
  getLogs: db.prepare('SELECT json FROM logs WHERE kind=? ORDER BY id DESC LIMIT ?'),
  getUser: db.prepare('SELECT * FROM users WHERE id=?'),
  allUsers: db.prepare('SELECT id,name,role,hub,city,partner,email,active FROM users'),
  putUser: db.prepare(`INSERT INTO users(id,name,role,hub,city,partner,email,pass_hash,active)
    VALUES(?,?,?,?,?,?,?,?,1)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=excluded.role,hub=excluded.hub,
    city=excluded.city,partner=excluded.partner,email=excluded.email`),
  setPass: db.prepare('UPDATE users SET pass_hash=? WHERE id=?'),
  setActive: db.prepare('UPDATE users SET active=? WHERE id=?')
};

module.exports = {
  DATA_DIR,
  raw: db,
  master(key){ const r = S.getMaster.get(key); return r ? JSON.parse(r.json) : null; },
  setMaster(key, v){ S.setMaster.run(key, JSON.stringify(v)); },
  meta(key){ const r = S.getMeta.get(key); return r ? r.value : null; },
  setMeta(key, v){ S.setMeta.run(key, String(v)); },
  getCase(id){ const r = S.getCase.get(id); return r ? JSON.parse(r.json) : null; },
  saveCase(c){ S.putCase.run(c.id, JSON.stringify(c), c.status, c.createdAt); },
  allCases(){ return S.allCases.all().map(r => JSON.parse(r.json)); },
  log(kind, obj){ S.addLog.run(kind, JSON.stringify(obj), new Date().toISOString()); },
  logs(kind, limit=200){ return S.getLogs.all(kind, limit).map(r => JSON.parse(r.json)); },
  getUser(id){ return S.getUser.get(id); },
  allUsers(){ return S.allUsers.all(); },
  putUser(u, hash){ S.putUser.run(u.id, u.name, u.role, u.hub||null, u.city||null, u.partner||null, u.email||null, hash||null); if(hash) S.setPass.run(hash, u.id); },
  setPass(id, hash){ S.setPass.run(hash, id); },
  setActive(id, on){ S.setActive.run(on?1:0, id); }
};
