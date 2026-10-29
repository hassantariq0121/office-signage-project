'use strict';

/*
 * Office Signage Server
 * ---------------------
 * A tiny self-hosted digital-signage server with PER-SITE playlists.
 *   - HR logs into /admin, picks a site, and manages that site's playlist (images/video/PDF).
 *   - Each TV loads /screen?site=<KEY> and loops that site's playlist, full screen.
 *   - Players poll /api/playlist?site=<KEY>, so new content appears automatically.
 *
 * One server serves every site (e.g. a whole region) over the LAN/WAN.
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
// Config
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT || '8080', 10);
const ADMIN_PASSWORD = process.env.SIGNAGE_PASSWORD || 'signage';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || '512', 10);

const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// Sites (locations) this server drives. Add rows here to add a site.
// key = short code used in the player URL (?site=KEY). Keep it URL-safe.
const DEFAULT_SITES = [
  { key: '078', name: 'West Texas' },
  { key: '059', name: 'Denver' },
  { key: '066', name: 'New Mexico' },
];
// The site that legacy (single-playlist) content migrates into, if any.
const HOME_SITE = '078';

if (ADMIN_PASSWORD === 'signage') {
  console.warn('\n  WARNING: using the default admin password "signage".');
  console.warn('  Set SIGNAGE_PASSWORD in the .env file before real use.\n');
}

// ---------------------------------------------------------------------------
// Tiny JSON persistence (per-site playlists)
// ---------------------------------------------------------------------------
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function loadDb() {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') raw = {};

  // Migrate the old single-playlist format { items: [...] } into HOME_SITE.
  let legacyItems = null;
  if (Array.isArray(raw.items) && !raw.sites) {
    legacyItems = raw.items;
  }
  if (!raw.sites || typeof raw.sites !== 'object') raw.sites = {};

  // Ensure every default site exists.
  for (const s of DEFAULT_SITES) {
    if (!raw.sites[s.key]) raw.sites[s.key] = { name: s.name, version: 0, items: [] };
    if (!raw.sites[s.key].name) raw.sites[s.key].name = s.name;
    if (!Array.isArray(raw.sites[s.key].items)) raw.sites[s.key].items = [];
    if (typeof raw.sites[s.key].version !== 'number') raw.sites[s.key].version = 0;
  }

  if (legacyItems && raw.sites[HOME_SITE]) {
    raw.sites[HOME_SITE].items = legacyItems.concat(raw.sites[HOME_SITE].items);
  }
  delete raw.items;
  delete raw.version;
  return raw;
}

function saveDb() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

let db = loadDb();
saveDb(); // normalize the file on first run (adds any new sites)

function getSite(key) {
  if (!key) return null;
  return db.sites[String(key)] || null;
}

// ---------------------------------------------------------------------------
// Uploads (images + video + PDF, size-limited, safe generated filenames)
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

// --- Public: pdf.js library (for rendering PDFs in the player) ---
app.use(
  '/vendor/pdfjs',
  express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'legacy', 'build'), {
    maxAge: '7d',
  })
);

// --- Public: the player page every TV loads ---
app.get('/screen', (req, res) => res.sendFile(path.join(__dirname, 'public', 'player.html')));
app.get('/', (req, res) => res.redirect(req.session && req.session.authed ? '/admin' : '/admin'));

// --- Public: list of sites (used by player + admin) ---
app.get('/api/sites', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    sites: Object.entries(db.sites).map(([key, s]) => ({
      key,
      name: s.name,
      count: s.items.length,
    })),
  });
});

// --- Public: the playlist a player polls (per site) ---
app.get('/api/playlist', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const site = getSite(req.query.site);
  if (!site) {
    return res
      .status(404)
      .json({ error: 'unknown or missing site', sites: Object.keys(db.sites) });
  }
  res.json({ site: String(req.query.site), name: site.name, version: site.version, items: site.items });
});

// --- Auth ---
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.post('/login', (req, res) => {
  const supplied = String(req.body.password || '');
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

// Upload to a site's playlist. Site comes from the form field "site".
app.post('/api/upload', requireAuth, upload.array('files', 20), (req, res) => {
  const site = getSite(req.body.site);
  if (!site) return res.status(400).json({ error: 'unknown or missing site' });
  const defaultDuration = parseInt(req.body.duration || '10', 10) || 10;
  for (const f of req.files || []) {
    site.items.push({
      id: crypto.randomUUID(),
      filename: f.filename,
      originalName: f.originalname,
      type: typeFor(f.mimetype),
      duration: defaultDuration, // seconds per image / per PDF page; ignored for video
    });
  }
  site.version++;
  saveDb();
  res.json({ ok: true, items: site.items });
});

// Delete an item from a site. Site comes from ?site=KEY.
app.delete('/api/items/:id', requireAuth, (req, res) => {
  const site = getSite(req.query.site);
  if (!site) return res.status(400).json({ error: 'unknown or missing site' });
  const item = site.items.find((i) => i.id === req.params.id);
  if (item) {
    fs.rm(path.join(UPLOAD_DIR, item.filename), { force: true }, () => {});
    site.items = site.items.filter((i) => i.id !== req.params.id);
    site.version++;
    saveDb();
  }
  res.json({ ok: true, items: site.items });
});

// Change an item's duration. Site + duration come from the JSON body.
app.patch('/api/items/:id', requireAuth, (req, res) => {
  const site = getSite(req.body.site);
  if (!site) return res.status(400).json({ error: 'unknown or missing site' });
  const item = site.items.find((i) => i.id === req.params.id);
  if (item && req.body.duration != null) {
    item.duration = Math.max(1, parseInt(req.body.duration, 10) || item.duration);
    site.version++;
    saveDb();
  }
  res.json({ ok: true, items: site.items });
});

// Reorder within a site. Site + dir come from the JSON body.
app.post('/api/items/:id/move', requireAuth, (req, res) => {
  const site = getSite(req.body.site);
  if (!site) return res.status(400).json({ error: 'unknown or missing site' });
  const items = site.items;
  const i = items.findIndex((x) => x.id === req.params.id);
  const dir = req.body.dir === 'up' ? -1 : 1;
  const j = i + dir;
  if (i >= 0 && j >= 0 && j < items.length) {
    [items[i], items[j]] = [items[j], items[i]];
    site.version++;
    saveDb();
  }
  res.json({ ok: true, items: site.items });
});

// Multer / generic error handler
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
  console.log(`  Admin:  http://<server-ip>:${PORT}/admin`);
  for (const s of DEFAULT_SITES) {
    console.log(`  ${s.name} (${s.key}): http://<server-ip>:${PORT}/screen?site=${s.key}`);
  }
});
