/* =========================================================
   Folio Docs — MongoDB backend
   - Serves the app (index.html, app.js, pro.js, CSS)
   - Stores documents in the "docs" collection
   - Stores uploaded images and videos in GridFS ("media" bucket),
     with HTTP Range support so videos can stream and seek
   ========================================================= */
'use strict';
const path = require('path');
const express = require('express');
const { MongoClient, GridFSBucket, ObjectId } = require('mongodb');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = process.env.DB_NAME || 'folio';
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 500;
const MAX_DOC_MB = 15; // MongoDB's document limit is 16 MB

const client = new MongoClient(MONGODB_URI);
let docs, bucket;

const app = express();
app.disable('x-powered-by');

const ID_RE = /^[\w-]{1,64}$/;
const toClient = d => { if (!d) return d; const { _id, ...rest } = d; return { ...rest, id: _id }; };
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

/* ---------- Health ---------- */
app.get('/api/health', wrap(async (req, res) => {
  await client.db(DB_NAME).command({ ping: 1 });
  res.json({ ok: true, db: DB_NAME });
}));

/* ---------- Documents ---------- */
app.get('/api/docs', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json((await docs.find({}).toArray()).map(toClient));
}));

app.get('/api/docs/:id', wrap(async (req, res) => {
  if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  res.set('Cache-Control', 'no-store');
  const d = await docs.findOne({ _id: req.params.id });
  if (!d) return res.status(404).json(null);
  res.json(toClient(d));
}));

app.put('/api/docs/:id', express.json({ limit: MAX_DOC_MB + 'mb' }), wrap(async (req, res) => {
  const id = req.params.id;
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Expected a document object' });
  const { id: _ignored, _id, ...rest } = body;
  await docs.replaceOne({ _id: id }, { _id: id, ...rest }, { upsert: true });
  res.json({ ok: true });
}));

app.delete('/api/docs/:id', wrap(async (req, res) => {
  if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  await docs.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

/* ---------- Media (images & videos in GridFS) ---------- */
const MEDIA_TYPE = /^(image\/(png|jpeg|gif|webp|bmp|svg\+xml|avif)|video\/(mp4|webm|ogg|quicktime|x-matroska|x-m4v))$/;

app.post('/api/media', (req, res, next) => {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!MEDIA_TYPE.test(type)) return res.status(415).json({ error: 'Only images and videos can be uploaded' });
  const declared = Number(req.headers['content-length']);
  const limit = MAX_UPLOAD_MB * 1024 * 1024;
  if (declared > limit) return res.status(413).json({ error: `File is larger than ${MAX_UPLOAD_MB} MB` });
  let name = 'upload';
  try { name = decodeURIComponent(String(req.headers['x-filename'] || 'upload')).slice(0, 200); } catch {}

  const up = bucket.openUploadStream(name, { metadata: { contentType: type } });
  let size = 0, failed = false;
  const fail = (code, msg) => {
    if (failed) return; failed = true;
    req.unpipe(up); up.abort().catch(() => {});
    if (!res.headersSent) res.status(code).json({ error: msg });
  };
  req.on('data', c => { size += c.length; if (size > limit) fail(413, `File is larger than ${MAX_UPLOAD_MB} MB`); });
  req.on('aborted', () => fail(400, 'Upload aborted'));
  up.on('error', e => { if (!failed) { failed = true; next(e); } });
  up.on('finish', () => { if (!failed) res.status(201).json({ id: String(up.id), url: '/api/media/' + up.id, size, type }); });
  req.pipe(up);
});

app.get('/api/media/:id', wrap(async (req, res) => {
  let oid;
  try { oid = new ObjectId(req.params.id); } catch { return res.status(404).end(); }
  const file = await bucket.find({ _id: oid }).next();
  if (!file) return res.status(404).end();
  const total = file.length;
  const type = file.metadata?.contentType || 'application/octet-stream';
  res.set({
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    // Uploaded files (e.g. SVG) can never run script, even if opened directly
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  });

  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && total > 0) {
    let start = m[1] === '' ? total - Number(m[2]) : Number(m[1]);
    let end = m[1] !== '' && m[2] !== '' ? Number(m[2]) : total - 1;
    start = Math.max(0, start); end = Math.min(end, total - 1);
    if (start > end) { res.set('Content-Range', `bytes */${total}`); return res.status(416).end(); }
    res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return bucket.openDownloadStream(oid, { start, end: end + 1 }).on('error', () => res.destroy()).pipe(res);
  }
  res.set('Content-Length', total);
  if (req.method === 'HEAD') return res.end();
  bucket.openDownloadStream(oid).on('error', () => res.destroy()).pipe(res);
}));

app.delete('/api/media/:id', wrap(async (req, res) => {
  try { await bucket.delete(new ObjectId(req.params.id)); } catch {}
  res.json({ ok: true });
}));

require('./features')(app, wrap, () => client.db(DB_NAME), () => bucket);

/* ---------- The app itself (only these files are public) ---------- */
const STATIC = new Set(['index.html', 'app.js', 'pro.js', 'styles.css', 'pro.css']);
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/:file', (req, res, next) => STATIC.has(req.params.file) ? res.sendFile(path.join(__dirname, req.params.file)) : next());

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return res.destroy();
  const status = err.status || err.statusCode || 500;
  res.status(status).json({ error: status === 413 ? `Document is larger than ${MAX_DOC_MB} MB` : (err.expose ? err.message : 'Server error') });
});

/* ---------- Start ---------- */
(async () => {
  try {
    await client.connect();
    const db = client.db(DB_NAME);
    await db.command({ ping: 1 });
    docs = db.collection('docs');
    bucket = new GridFSBucket(db, { bucketName: 'media' });
  } catch (e) {
    console.error(`Could not connect to MongoDB for ${DB_NAME}\n  ${e.message}\nStart MongoDB, or set MONGODB_URI, then try again.`);
    process.exit(1);
  }
  app.listen(PORT, HOST, () => console.log(`Folio Docs running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  (MongoDB: ${DB_NAME})`));
})();

const stop = () => client.close().finally(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
