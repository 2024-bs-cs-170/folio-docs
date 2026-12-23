# Folio Docs · MongoDB and media exports

See [ADBMS-DEMO.md](ADBMS-DEMO.md) for setup, the classroom walkthrough, database queries and limitations. MP4 conversion requires FFmpeg 8+ with libx264 on PATH.

## How to run

### With the MongoDB backend (recommended)

You need [Node.js](https://nodejs.org) 20.19 or newer and MongoDB running (by default at `mongodb://127.0.0.1:27017`).

```powershell
npm install
npm start
```

Then open **http://localhost:3000**. Documents are saved in the `docs` collection of the `folio` database. Uploaded pictures and videos are saved in GridFS (the `media.files` and `media.chunks` collections). Videos stream with seeking support.

Settings (all optional, see `.env.example`): `PORT`, `HOST`, `MONGODB_URI`, `DB_NAME`, `MAX_UPLOAD_MB` (default 500). For example:

```powershell
$env:MONGODB_URI = "mongodb+srv://user:pass@cluster.example.net"; npm start
```

> The API has no login. By default the server only listens on `127.0.0.1`, so only this computer can use it. Don't set `HOST=0.0.0.0` on a network you don't trust.

### Without a server

Double-click **`index.html`**. It opens in Chrome or Edge (recommended) or Firefox.

Documents save automatically to the browser on this computer (IndexedDB). They stay private and work offline. The app picks the storage on its own: MongoDB when it's opened from `npm start`, the browser otherwise.

> Data belongs to the browser *and* the way you opened the app. If you open `index.html` from a different folder, or switch browsers, you'll see a separate document list. Use **⋮ → Export backup** on the home screen to move everything.

## Features

**Documents**
- Home screen with templates (resume, letter, meeting notes, proposal, report, newsletter)
- Recent / Starred / Trash, search through titles and text, sorting, grid and list views
- Rename, duplicate, star, trash/restore, open in a new tab
- Autosave, plus version history with named versions, preview and restore

**Editing**
- Paragraph styles: Title, Subtitle, Heading 1–4, Quote, Code block
- Fonts, sizes, bold, italic, underline, strikethrough, superscript, subscript, text colour, highlight
- Alignment, indent, line and paragraph spacing, 1–3 columns, letter-case changes
- Bulleted and numbered lists (with styles), checklists you can tick
- Tables: grid picker, add or remove rows and columns, cell colour, borderless option
- Images: upload, paste, drag & drop, or by URL. Resize handles, wrap left/right, break text, alt text
- Videos: upload (toolbar 🎥 button, Insert → Video, `/video`, paste, or drag & drop), or paste a YouTube, Vimeo or `.mp4` link. Resize, wrap and delete like images. Click the bar above a video to select it. Without the server, uploaded videos are limited to 25 MB because they're stored inside the document. In Word and Markdown exports a video becomes a link
- Links with a hover bubble, horizontal lines, page breaks, auto-updating table of contents
- Special characters and emoji, date insertion, header and footer
- Paint format, clear formatting, find & replace (match case, whole words)
- Markdown shortcuts: `#`, `-`, `1.`, `[ ]`, `>`, ```` ``` ```` followed by a space. Also `->` → `→`, `--` → `—`, `(c)` → `©`
- Comments with replies, resolve and re-open
- Viewing (read-only) mode

**Layout and view**
- Page setup: paper size, orientation, margins, page colour, default font. Pageless mode
- A ruler with draggable margins, page gaps, zoom, document outline
- Word count, dark theme, compact mode, full screen, keyboard shortcuts (`Ctrl+/`)

**Import and export**
- Export: **Word (.docx)**, PDF (through Print → Save as PDF), HTML, Markdown, plain text, Word 97 (.doc), JSON
- Import: **.docx**, .html, .md, .txt, and Folio JSON/backups (use **Open file**, or drop the file on the home screen)
- Printing uses the page size and margins you set, and can add a header, footer and page numbers

**Pro features** (press `Ctrl+Shift+P` and search, or see Help → Pro feature tour)
- **Command palette** (`Ctrl+Shift+P`): fuzzy search for every menu command and every document
- **Slash commands**: type `/` on an empty line to insert any block
- **Floating format bar** when you select text
- **Equations**: Insert → Equation, or type `$x^2$` followed by a space. Supports fractions, roots, sums, integrals and Greek letters
- **Diagrams from text**: `Start -> Review -> {OK?}` becomes a flowchart. Indented lines become a mind map
- **Charts**: column, bar, line, area, pie and doughnut, from typed data or straight from a table
- **Drawing and signatures**: pens, highlighter, shapes, arrows, text, eraser. Double-click any of these objects to edit it again
- **Smart tables**: `=SUM(ABOVE)`, `=A2*B2`, `=AVERAGE(B2:B9)` and more, recalculated automatically. **Inline calculator**: type `12*4.5=` to get `54`
- **Callout boxes** (info, warning, success, danger, note) and **auto-numbered footnotes**
- **Writing insights**: readability score, grade level, reading and speaking time, highlighted hard sentences, passive voice, adverbs, filler words, plain-English swaps, repeated words, keywords and an automatic summary
- **Read aloud** with word-by-word highlighting (`Ctrl+Alt+R`). **Voice typing** (`Ctrl+Shift+S`, Chrome/Edge; needs internet there)
- **Focus mode, Zen mode** (`Ctrl+Alt+Shift+Z`) and **typewriter scrolling**
- **Word goals** with confetti, a daily **writing streak**, and a **focus timer** in the status bar
- **Password protection**: AES-256-GCM encryption with a PBKDF2 key. Contents, comments and history are encrypted; titles stay visible
- **Writing replay**: a time-lapse of the document being written
- **Compare** any two versions or documents, word by word
- **Mail merge**: add `{{fields}}`, paste a list, and get one document per row (or one combined document)
- **Page styles** (notebook, graph paper, dot grid, typewriter, blueprint, terminal, midnight) and **watermarks**
- **Split view** with a reference document, plus text tools: sort or deduplicate lines, lines → table, sort a table by a column, export a table to CSV

## Files

| File | Purpose |
|---|---|
| `index.html` | App shell |
| `features.js` | Live MongoDB trace and video conversion routes |
| `server.js` | Express + MongoDB backend: the documents API, picture and video uploads (GridFS), and serving the app |
| `styles.css` | Interface styles |
| `app.js` | Editor, storage, menus, the DOCX reader/writer and the core features |
| `pro.js` / `pro.css` | The Pro features above, connected through a small hook API that `app.js` exposes |
