const path = require('path');
const express = require('express');
const dbApi = require('./db');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = parseInt(process.env.PORT || process.argv[2] || '8080', 10) || 8080;
const HOST = process.env.HOST || '127.0.0.1';

const app = express();

// CORS middleware so frontend works whether served by Express or a separate static server
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: '25mb' }));

function explainLine(line) {
  const t = String(line || '').trim();
  if (/^(\/\/|\/\*|\*|<!--|#(?!include\b|define\b|pragma\b|ifdef\b|ifndef\b|endif\b|if\b|else\b|elif\b))/.test(t)) {
    return 'A secret note! The computer ignores it.';
  }
  if (/^(import|from|#include|#define|using\s+namespace|using|package)\b|require\(/.test(t)) {
    return 'Borrowing tools from another toolbox!';
  }
  if (/^(export\s+)?(async\s+)?(function|def|func|fn)\b|=>/.test(t)) {
    return 'A recipe! Give it a name, use it any time.';
  }
  if (/\b(class|struct|interface)\s+\w/.test(t)) {
    return 'A blueprint for making things.';
  }
  if (/^(\}\s*)?(if|elif|else|switch|case)\b/.test(t)) {
    return 'A yes-or-no question. The answer picks the path!';
  }
  if (/^(for|while|do)\b|\.forEach|\.map\(/.test(t)) {
    return 'A loop! Round and round it goes.';
  }
  if (/^return\b/.test(t)) {
    return 'Hands the answer back. Here you go!';
  }
  if (/console\.log|print|printf|System\.out|cout|echo/.test(t)) {
    return 'Shouts a message on the screen!';
  }
  if (/^<\/?[a-zA-Z!]/.test(t)) {
    return 'A building block for the web page.';
  }
  if (/^(const|let|var|int|float|double|String|char|bool|boolean|auto|long|short|unsigned)\b|^[\w.\[\]*&]+\s*[+\-*/]?=[^=]/.test(t)) {
    return 'A labelled box that keeps something safe.';
  }
  if (/^[\}\)\]>;,]+;?$|^end\b/.test(t)) {
    return 'Closes the door we opened before.';
  }
  if (/\{$|\:$/.test(t)) {
    return 'Opens a door. The lines inside stick together.';
  }
  if (/\w+\(.*\)/.test(t)) {
    return 'Calls a helper to do a job!';
  }
  return 'One step. The computer goes line by line.';
}

async function extractPdfTextWithIndentation(buffer) {
  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
  const pdf = await loadingTask.promise;
  const allPagesLines = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items || []).filter((it) => typeof it.str === 'string' && it.str.length > 0);
    if (!items.length) continue;

    // Group items into visual lines by Y coordinate
    const lines = [];
    for (const it of items) {
      const x = it.transform[4];
      const y = it.transform[5];
      const h = Math.abs(it.height || it.transform[3] || 12);
      const tol = Math.max(2, h * 0.35);

      let target = null;
      for (const ln of lines) {
        if (Math.abs(ln.y - y) <= tol) {
          target = ln;
          break;
        }
      }
      if (!target) {
        target = { y, h, items: [] };
        lines.push(target);
      }
      target.items.push({ str: it.str, x, w: Math.max(0, it.width || 0), h });
    }

    // Top-to-bottom on page (higher Y is higher on page in PDF coordinates)
    lines.sort((a, b) => b.y - a.y);

    // Estimate average character width from non-whitespace items
    const charWidths = [];
    for (const ln of lines) {
      for (const it of ln.items) {
        const trimmed = it.str.trim();
        if (trimmed.length > 0 && it.w > 0) {
          charWidths.push(it.w / it.str.length);
        }
      }
    }
    charWidths.sort((a, b) => a - b);
    const charW = charWidths.length ? charWidths[Math.floor(charWidths.length / 2)] : 6;

    // Sort items left-to-right and determine each line's first non-space X
    const builtLines = [];
    let minX = Infinity;
    for (const ln of lines) {
      ln.items.sort((a, b) => a.x - b.x);
      let raw = '';
      let prevEnd = null;
      let firstX = null;

      for (const it of ln.items) {
        if (it.str.trim().length > 0 && firstX === null) {
          const leadSpaces = it.str.length - it.str.trimStart().length;
          firstX = it.x + leadSpaces * charW;
        }
        if (prevEnd !== null) {
          const gap = it.x - prevEnd;
          if (gap > charW * 0.45 && !raw.endsWith(' ') && !it.str.startsWith(' ')) {
            const spaces = Math.max(1, Math.round(gap / charW));
            raw += ' '.repeat(Math.min(spaces, 24));
          }
        }
        raw += it.str;
        prevEnd = it.x + it.w;
      }

      if (raw.trim().length > 0) {
        const effectiveX = firstX !== null ? firstX : ln.items[0].x;
        if (effectiveX < minX) minX = effectiveX;
        builtLines.push({ raw, firstX: effectiveX, hasExplicitIndent: /^\s+/.test(raw) });
      }
    }

    if (!Number.isFinite(minX)) minX = 0;

    for (const ln of builtLines) {
      let text = ln.raw.replace(/\s+$/, '');
      if (!ln.hasExplicitIndent) {
        const offset = ln.firstX - minX;
        if (offset > charW * 0.5) {
          const indentCount = Math.max(1, Math.round(offset / charW));
          text = ' '.repeat(Math.min(indentCount, 40)) + text.trimStart();
        }
      }
      allPagesLines.push(text);
    }
  }

  return allPagesLines.join('\n');
}

// --- API Routes ---

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    server: 'Code Garden Adventure',
    backend: 'node-express-sqlite',
    dbPath: dbApi.DB_PATH,
    port: PORT,
    time: new Date().toISOString()
  });
});

app.get('/api/state', (req, res) => {
  res.json({
    ok: true,
    state: dbApi.getStateObject(),
    leaderboard: dbApi.getLeaderboard(50),
    codes: dbApi.listCodes()
  });
});

function handleUpdateState(req, res) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const state = dbApi.updateStateFields(body);
  res.json({ ok: true, state });
}

app.post('/api/state', handleUpdateState);
app.put('/api/state', handleUpdateState);

app.get('/api/leaderboard', (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '50', 10) || 50));
  res.json({
    ok: true,
    leaderboard: dbApi.getLeaderboard(limit)
  });
});

app.post('/api/leaderboard', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const result = dbApi.addLeaderboardEntry(body);
  res.status(201).json({
    ok: true,
    entry: result.entry,
    leaderboard: result.leaderboard
  });
});

app.delete('/api/leaderboard', (req, res) => {
  const leaderboard = dbApi.clearLeaderboard();
  res.json({ ok: true, leaderboard });
});

app.get('/api/codes', (req, res) => {
  res.json({ ok: true, codes: dbApi.listCodes() });
});

app.post('/api/codes', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const result = dbApi.saveCodeEntry(body.code, body.title);
  if (result.error) {
    return res.status(400).json({ ok: false, error: result.error });
  }
  res.json({ ok: true, item: result.item, codes: result.codes });
});

app.delete('/api/codes/:id', (req, res) => {
  const codes = dbApi.deleteCodeEntry(req.params.id);
  res.json({ ok: true, codes });
});

app.delete('/api/codes', (req, res) => {
  const codes = dbApi.deleteCodeEntry(req.query.id);
  res.json({ ok: true, codes });
});

app.post('/api/output', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const code = body.code ? String(body.code) : '';
  if (!code) {
    return res.status(400).json({ ok: false, error: 'Missing code' });
  }
  dbApi.saveProgramOutput(code, body.output ?? '');
  res.json({ ok: true });
});

app.post('/api/analyze', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const code = body.code ? String(body.code) : '';
  const lines = dbApi.extractPlayableLines(code);
  const analyzed = lines.map((text, idx) => ({
    line: idx + 1,
    text,
    explanation: explainLine(text)
  }));
  res.json({
    ok: true,
    lang: dbApi.guessLang(code),
    lineCount: lines.length,
    lines: analyzed
  });
});

app.post('/api/parse-pdf', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const b64 = String(body.data || '');
    if (!b64) {
      return res.status(400).json({ ok: false, error: 'Missing PDF data' });
    }
    const cleanB64 = b64.includes(',') ? b64.split(',').pop() : b64;
    const buf = Buffer.from(cleanB64, 'base64');
    const text = await extractPdfTextWithIndentation(buf);
    if (text.replace(/\s/g, '').length < 2) {
      return res.status(422).json({ ok: false, error: 'No selectable text found in PDF' });
    }
    res.json({ ok: true, text });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Failed to parse PDF: ' + err.message });
  }
});

// Static frontend serving (with no-cache so fixes take effect immediately)
app.use(
  express.static(ROOT_DIR, {
    etag: false,
    lastModified: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  })
);

app.use('/api/*', (req, res) => {
  res.status(404).json({ ok: false, error: 'API route not found' });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'index.html'));
});

function startServer(port = PORT) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, HOST, () => {
      console.log(`Code Garden Adventure listening on ${HOST}:${port}`);
      console.log(`SQLite database: ${dbApi.DB_PATH}`);
      resolve(server);
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  startServer(PORT).catch((err) => {
    console.error(`Failed to start server on ${HOST}:${PORT}:`, err.message);
    process.exit(1);
  });
}

module.exports = { app, startServer, extractPdfTextWithIndentation };
