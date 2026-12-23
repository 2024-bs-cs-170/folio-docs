'use strict';
const { spawn } = require('node:child_process');
const { createWriteStream, promises: fs } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { ObjectId } = require('mongodb');

let busy = false;
module.exports = function install(app, wrap, getDb, getBucket) {
  app.get('/api/trace/:id', wrap(async (req, res) => {
    const db = getDb();
    const [doc, totals, count] = await Promise.all([
      db.collection('docs').findOne({ _id: req.params.id }, { projection: { html:1, updated:1, enc:1 } }),
      db.collection('media.files').aggregate([
        { $group: { _id:'$metadata.contentType', files:{ $sum:1 }, bytes:{ $sum:'$length' } } },
        { $sort: { bytes:-1 } }
      ]).toArray(),
      db.collection('docs').countDocuments()
    ]);
    if (!doc) return res.status(404).json({error:'Document not found'});
    const ids = [...new Set(Array.from(String(doc.html || '').matchAll(/\/api\/media\/([a-f0-9]{24})/gi), m => m[1]))];
    const files = await db.collection('media.files').aggregate([
      { $match: { _id:{ $in:ids.map(id => new ObjectId(id)) } } },
      { $lookup: { from:'media.chunks', localField:'_id', foreignField:'files_id', pipeline:[{ $count:'n' }], as:'chunks' } },
      { $project:{ filename:1, length:1, type:'$metadata.contentType', uploadDate:1, chunks:{ $ifNull:[{ $first:'$chunks.n' },0] } } }
    ]).toArray();
    res.set('Cache-Control','no-store').json({db:db.databaseName, count, totals, id:doc._id, updated:doc.updated, encrypted:!!doc.enc, files, missing:ids.filter(id => !files.some(f=>String(f._id)===id))});
  }));

  app.get('/api/export/:id/:quality', wrap(async (req,res) => {
    const { id, quality } = req.params;
    if (!/^[a-f0-9]{24}$/i.test(id) || !['720','1080','2160'].includes(quality)) return res.status(400).json({error:'Invalid video ID or resolution'});
    const bucket = getBucket(), _id = new ObjectId(id);
    const file = await bucket.find({_id}).next();
    if (!file?.metadata?.contentType?.startsWith('video/')) return res.status(404).json({error:'Uploaded video not found'});
    if (busy) return res.status(429).json({error:'Another video is converting. Please retry shortly.'});
    busy = true;
    const controller = new AbortController();
    const signal = controller.signal;
    res.once('close', () => controller.abort());
    const timeout = setTimeout(() => controller.abort(), 30*60*1000);
    let dir;
    try {
      dir = await fs.mkdtemp(path.join(tmpdir(),'folio-'));
      const src = path.join(dir,'source'), dst = path.join(dir,'result.mp4');
      await pipeline(bucket.openDownloadStream(_id), createWriteStream(src), {signal});
      const width = Number(quality)*16/9;
      const filter = 'scale='+width+':'+quality+':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,pad='+width+':'+quality+':(ow-iw)/2:(oh-ih)/2';
      await new Promise((resolve,reject) => {
        const proc = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
          '-nostdin','-v','error','-protocol_whitelist','file','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg',
          '-threads','2','-i',src,'-map','0:V:0','-map','0:a:0?','-map_metadata','-1',
          '-vf',filter,'-c:v','libx264','-threads','4','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',
          '-c:a','aac','-b:a','160k','-movflags','+faststart',dst
        ], {windowsHide:true, stdio:['ignore','ignore','pipe'], signal, killSignal:'SIGKILL'});
        let error = '';
        proc.stderr.on('data', b => error=(error+b).slice(-1000));
        proc.once('error', reject);
        proc.once('close', code => code===0 ? resolve() : reject(new Error(error || 'Conversion failed')));
      });
      clearTimeout(timeout);
      await new Promise((resolve,reject)=>res.download(dst,'video-'+quality+'p.mp4',err=>err?reject(err):resolve()));
    } catch(e) {
      if (!res.destroyed && !res.headersSent) {
        console.error(e.message);
        res.status(422).json({error:e.code==='ENOENT'?'Install FFmpeg 8 or later and restart the server.':signal.aborted?'Conversion timed out.':'Conversion failed. Check the file and FFmpeg installation.'});
      }
    } finally {
      clearTimeout(timeout);
      busy=false;
      if (dir) await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
    }
  }));
};
