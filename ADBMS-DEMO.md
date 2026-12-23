# Saad · ADBMS demonstration

## Run the project

1. Extract the ZIP. Install Node.js 22 LTS, MongoDB Community Server 7 or newer, and FFmpeg 8 or newer with libx264. Ensure MongoDB is running and `ffmpeg -version` works in the terminal.
2. From the extracted project directory run `npm ci` and then `npm start`. Keep this terminal open.
3. Open [Folio Docs](http://localhost:3000). Use this same address every time because the editor stores full upload URLs. Check [database health](http://localhost:3000/api/health) for `ok: true` and the database name. The local server uses 127.0.0.1 and has no accounts or authentication. Keep it on this computer.
4. Open a blank document, rename it, type some text and use **Insert → Image** and **Insert → Video** to upload two files. Wait for **Saved to MongoDB**. Click **MongoDB · Data flow** in the bottom bar. Read the current document ID, filenames, byte sizes, upload timestamps, file IDs and chunk counts. **Refresh** repeats the queries. A file larger than 255 KiB demonstrates multiple chunks.
5. Reload the page, play and seek in the video, and check the same IDs. Choose **File → Download → Video** or **Picture / Image**. Select the item and quality. You can also select a picture or a video's top bar and click its download icon.
6. Press Ctrl+Enter or type past the bottom margin to see the next sheet. Page gaps are screen-only. In Pageless mode the page is continuous. Balanced two- and three-column layouts use a continuous sheet. Large indivisible objects such as tall tables may extend a sheet.
7. Duplicate the test document, rename the copy, move it to trash and restore it. Permanent deletion removes the document record. GridFS files remain because other copies and history can still reference them.

## Follow one upload

Open browser developer tools → Network and filter for `api/`. Watch the requests while saving and reopening.

| Request | Processing | Persistent data |
|---|---|---|
| POST /api/media | Express checks the declared MIME type and byte limit (500 MB by default), streams into the MongoDB driver and returns a file URL | media.files contains metadata, media.chunks contains binary data linked by files_id and ordered by n |
| PUT /api/docs/:id | app.js takes an HTML snapshot, adds document settings, comments and versions. server.js performs replaceOne with upsert | docs._id is a string. The HTML references uploaded files by URL. The JSON request limit is 15 MB |
| GET /api/docs and GET /api/docs/:id | The editor loads the library and individual document | Reads docs |
| GET /api/media/:id | Converts the URL ID to ObjectId, looks up metadata and streams the file or requested byte range | Reads media.files and media.chunks |
| GET /api/trace/:id | features.js extracts references from the saved body. Aggregation uses $lookup and $count to match chunks, plus $group, $sum and $sort for database totals | Read-only. Totals include unreferenced files. Encrypted bodies hide links |
| GET /api/export/:id/:quality | Reads the uploaded source into an isolated temporary folder. FFmpeg creates H.264 MP4 with AAC when audio exists. Temporary files are removed after the response | The browser downloads a copy. MongoDB keeps the original |
| DELETE /api/docs/:id | deleteOne after permanent deletion | Removes only that docs record |

Images are converted in the browser with Canvas. JPG and WebP use adjustable quality. PNG is lossless. Animated pictures export a single frame. External images may require uploading a copy due to browser permissions. Linked players such as YouTube and Vimeo remain external. MP4 conversion accepts an uploaded video, one job at a time, with a 30-minute timeout. Scaling fits the full frame with padding. Larger dimensions cannot recover detail. Use a short clip for a 4K classroom demo.

## Inspect the database directly

Connect MongoDB Compass or mongosh to `mongodb://127.0.0.1:27017`. Choose folio. Paste the actual IDs from Data flow between the quotes. These are read-only examples.

```javascript
use folio
db.docs.find({}, {title:1, updated:1, trashed:1}).sort({updated:-1}).limit(10)
db.docs.findOne({_id:"DOCUMENT_ID"}, {title:1, html:1})
const fileId = ObjectId("FILE_ID")
db.getCollection("media.files").findOne({_id:fileId})
db.getCollection("media.chunks").find({files_id:fileId},{data:0}).sort({n:1}).limit(10)
db.getCollection("media.chunks").countDocuments({files_id:fileId})
db.getCollection("media.chunks").getIndexes()
db.getCollection("media.files").aggregate([
  {$group:{_id:"$metadata.contentType", files:{$sum:1}, bytes:{$sum:"$length"}}},
  {$sort:{bytes:-1}}
])
```

Opening index.html directly uses separate browser storage. Preferences stay in the browser. The project ZIP contains source and dependency manifests only. For a full data backup, use MongoDB Database Tools to back up all three collections together. An exported document JSON alone contains server links. Password protection of document text does not encrypt GridFS files.
