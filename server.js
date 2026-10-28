'use strict';

/*
 * Office Signage Server
 * ---------------------
 * A tiny self-hosted digital-signage server.
 *   - HR logs into /admin to upload content (images + video) and manage the playlist.
 *   - Every TV player loads /screen and loops the same playlist, full screen.
 *   - Players poll /api/playlist, so new content appears automatically with no restart.
 *
 * Storage is a single JSON file (data/db.json) plus the uploaded files (data/uploads).
 * No database engine, no native modules: runs anywhere Node runs, builds cleanly in Docker.
 */

const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Config (override with environment variables in docker-compose.yml)
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT || '8080', 10);
const ADMIN_PASSWORD = process.env.SIGNAGE_PASSWORD || 'signage';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || '512', 10);

const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

if (ADMIN_PASSWORD === 'signage') {
  console.warn('\n  WARNING: using the default admin password "signage".');
  console.warn('  Set SIGNAGE_PASSWORD in docker-compose.yml before real use.\n');
}

// ---------------------------------------------------------------------------
// Tiny JSON persistence
// ---------------------------------------------------------------------------
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    return { items: [], version: 0 };
  }
}

function saveDb(db) {
  db.version = (db.version || 0) + 1; // bumped so players notice changes
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

let db = loadDb();

// ---------------------------------------------------------------------------
// Uploads (images + video only, size-limited, safe generated filenames)
// ---------------------------------------------------------------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, crypto.randomUUID() + ext);
  },
});

function fileFilter(req, file, cb) {
  const ok =
    /^image\//.test(file.mimetype) ||
    /^video\//.test(file.mimetype) ||
    file.mimetype === 'application/pdf';
  cb(ok ? null : new Error('Only image, video, and PDF files are allowed'), ok);
}

function typeFor(mimetype) {
  if (mimetype === 'application/pdf') return 'pdf';
  if (/^video\//.test(mimetype)) return 'video';
  return 'image';
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 12 },
  })
);

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'auth required' });
  return res.redirect('/login');
}

// --- Public: uploaded media (needed by the player) ---
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1h' }));

// --- Public: pdf.js library, served from node_modules (for rendering PDFs in the player) ---
app.use(
  '/vendor/pdfjs',
  express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'legacy', 'build'), {
    maxAge: '7d',
  })
);

// --- Public: the player page every TV loads ---
app.get('/screen', (req, res) => res.sendFile(path.join(__dirname, 'public', 'player.html')));
app.get('/', (req, res) => res.redirect(req.session && req.session.authed ? '/admin' : '/screen'));

// --- Public: the playlist the player polls ---
app.get('/api/playlist', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ version: db.version || 0, items: db.items });
});

// --- Auth ---
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.post('/login', (req, res) => {
  const supplied = String(req.body.password || '');
  // constant-time compare to avoid leaking length/timing
  const a = Buffer.from(supplied);
  const b = Buffer.from(ADMIN_PASSWORD);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (match) {
    req.session.authed = true;
    return res.redirect('/admin');
  }
  res.redirect('/login?error=1');
});
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));

// --- Protected admin area ---
app.get('/admin', requireAuth, (req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'admin.html'))
);

app.post('/api/upload', requireAuth, upload.array('files', 20), (req, res) => {
  const defaultDuration = parseInt(req.body.duration || '10', 10) || 10;
  for (const f of req.files || []) {
    db.items.push({
      id: crypto.randomUUID(),
      filename: f.filename,
      originalName: f.originalname,
      type: typeFor(f.mimetype),
      duration: defaultDuration, // seconds per image, or per PDF page; ignored for video
    });
  }
  saveDb(db);
  res.json({ ok: true, items: db.items });
});

app.delete('/api/items/:id', requireAuth, (req, res) => {
  const item = db.items.find((i) => i.id === req.params.id);
  if (item) {
    const p = path.join(UPLOAD_DIR, item.filename);
    fs.rm(p, { force: true }, () => {});
    db.items = db.items.filter((i) => i.id !== req.params.id);
    saveDb(db);
  }
  res.json({ ok: true, items: db.items });
});

app.patch('/api/items/:id', requireAuth, (req, res) => {
  const item = db.items.find((i) => i.id === req.params.id);
  if (item && req.body.duration != null) {
    item.duration = Math.max(1, parseInt(req.body.duration, 10) || item.duration);
    saveDb(db);
  }
  res.json({ ok: true, items: db.items });
});

// Reorder: move an item up or down
app.post('/api/items/:id/move', requireAuth, (req, res) => {
  const i = db.items.findIndex((x) => x.id === req.params.id);
  const dir = req.body.dir === 'up' ? -1 : 1;
  const j = i + dir;
  if (i >= 0 && j >= 0 && j < db.items.length) {
    [db.items[i], db.items[j]] = [db.items[j], db.items[i]];
    saveDb(db);
  }
  res.json({ ok: true, items: db.items });
});

// Multer / generic error handler (e.g. file too large, wrong type)
app.use((err, req, res, next) => {
  if (err) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${MAX_UPLOAD_MB} MB)` : err.message;
    if (req.path.startsWith('/api/')) return res.status(400).json({ error: msg });
    return res.status(400).send(msg);
  }
  next();
});

app.listen(PORT, () => {
  console.log(`Office Signage running on http://0.0.0.0:${PORT}`);
  console.log(`  Admin:  http://<this-laptop-ip>:${PORT}/admin`);
  console.log(`  Screen: http://<this-laptop-ip>:${PORT}/screen`);
});
