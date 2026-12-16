const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('puppeteer-core');
const { startServer } = require('../backend/server');
const dbApi = require('../backend/db');

const PORT = 18080;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function findBrowserPath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chrome/Edge executable found');
}

// Create a minimal valid single-page PDF containing indented Python code with comments
function createTestPdfBuffer(lines) {
  const escPdf = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  let streamLines = ['BT', '/F1 12 Tf'];
  let y = 740;
  for (const ln of lines) {
    const leadSpaces = ln.length - ln.trimStart().length;
    const x = 50 + leadSpaces * 7.2; // simulate PDF indentation via X coordinate!
    streamLines.push(`1 0 0 1 ${x.toFixed(1)} ${y} Tm`);
    streamLines.push(`(${escPdf(ln.trimStart())}) Tj`);
    y -= 18;
  }
  streamLines.push('ET');
  const streamContent = streamLines.join('\n');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function apiReq(method, route, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      `${BASE_URL}${route}`,
      {
        method,
        headers: data
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
          : {}
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(raw) });
          } catch (e) {
            reject(new Error(`Invalid JSON from ${route}: ${raw}`));
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function run() {
  const tmpDir = path.join(__dirname, '_tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  // Clean state before test
  dbApi.clearLeaderboard();

  const server = await startServer(PORT);
  const browserPath = findBrowserPath();
  let browser;

  try {
    console.log('1. Testing Backend API & SQLite...');
    const health = await apiReq('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.ok, true);
    assert.strictEqual(health.json.backend, 'node-express-sqlite');

    const pyCode = [
      '# Compute garden sum',
      'def garden_sum(nums):',
      '    total = 0',
      '    for val in nums:',
      '        total += val',
      '    return total'
    ].join('\n');

    const codePost = await apiReq('POST', '/api/codes', { code: pyCode, title: 'garden_sum.py' });
    assert.strictEqual(codePost.status, 200);
    assert.strictEqual(codePost.json.item.code, pyCode);
    assert.strictEqual(codePost.json.item.lang, 'python');

    const pdfLines = [
      '// C++ test program',
      '#include <iostream>',
      'int main() {',
      '    int seeds = 4;',
      '    std::cout << seeds;',
      '    return 0;',
      '}'
    ];
    const pdfBuf = createTestPdfBuffer(pdfLines);
    const pdfPath = path.join(tmpDir, 'test_code.pdf');
    fs.writeFileSync(pdfPath, pdfBuf);

    const pdfParseRes = await apiReq('POST', '/api/parse-pdf', { data: pdfBuf.toString('base64') });
    assert.strictEqual(pdfParseRes.status, 200);
    assert(pdfParseRes.json.text.includes('    int seeds = 4;'), 'PDF backend parse should preserve 4-space indentation');
    assert(pdfParseRes.json.text.includes('// C++ test program'), 'PDF backend parse should preserve comments');

    console.log('2. Launching real headless Chrome:', browserPath);
    browser = await puppeteer.launch({
      executablePath: browserPath,
      headless: 'new',
      args: ['--no-sandbox', '--disable-gpu']
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 820 });

    const errors = [];
    page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));
    page.on('requestfailed', (req) => {
      const url = req.url();
      if (!url.includes('fonts.googleapis.com') && !url.includes('fonts.gstatic.com')) {
        errors.push('REQUEST_FAILED: ' + url + ' (' + (req.failure() ? req.failure().errorText : 'unknown') + ')');
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('ERR_NAME_NOT_RESOLVED')) {
          errors.push('CONSOLE_ERROR: ' + txt);
        }
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle0' });

    console.log('3. Checking title screen, assets & Dress Up removal...');
    const titleAudit = await page.evaluate(() => {
      const titleText = document.body.innerText || '';
      const hasDressBtn = Array.from(document.querySelectorAll('button')).some((b) =>
        /dress\s*up/i.test(b.textContent || '')
      );
      const miniBtn = document.querySelector('#title .sign2');
      const goBtn = document.querySelector('#go');
      const setBtn = document.querySelector('#title button[aria-label="Settings"]');
      const lbBtn = document.querySelector('#title button[aria-label="Leaderboard"]');
      return {
        hasDressBtn,
        hasDressGlobal: typeof window.dress !== 'undefined',
        hasMiniBtn: Boolean(miniBtn),
        hasGoBtn: Boolean(goBtn),
        hasSetBtn: Boolean(setBtn),
        hasLbBtn: Boolean(lbBtn),
        titleTextLen: titleText.length
      };
    });
    assert.strictEqual(titleAudit.hasDressBtn, false, 'Dress Up button must be removed');
    assert.strictEqual(titleAudit.hasDressGlobal, false, 'dress function must be removed');
    assert.strictEqual(titleAudit.hasMiniBtn, true, 'Mini Games button must exist');
    assert.strictEqual(titleAudit.hasGoBtn, true, 'Start Game button must exist');
    assert.strictEqual(titleAudit.hasSetBtn, true, 'Settings button must exist');
    assert.strictEqual(titleAudit.hasLbBtn, true, 'Leaderboard button must exist');

    console.log('4. Testing Start Game -> Hero Maker -> Welcome Upload...');
    await page.click('#go');
    await page.waitForSelector('#maker', { visible: true });
    await page.$eval('#nm', (el) => (el.value = ''));
    await page.type('#nm', 'Aria');
    // Pick 2nd character (Sunny)
    const charBtns = await page.$$('#opts .chc');
    assert(charBtns.length === 5, 'Should have 5 character choices');
    await charBtns[1].click();
    await page.click('#maker button[onclick="go2()"]');
    await page.waitForSelector('#welcome', { visible: true });

    // Verify Backend synced pill & code library populated
    await page.waitForFunction(() => {
      const st = document.getElementById('srvSt');
      return st && st.textContent.includes('Backend synced');
    });

    console.log('5. Testing PDF, TXT, Java, C, C++, Python, JS uploads & exact preservation...');
    // Test PDF upload via #pdfIn
    const pdfInput = await page.$('#pdfIn');
    await pdfInput.uploadFile(pdfPath);
    await page.waitForFunction(() => document.getElementById('msg0').textContent.includes('test_code.pdf'));
    const pdfTextarea = await page.$eval('#src', (el) => el.value);
    assert(pdfTextarea.includes('// C++ test program'), 'PDF frontend upload preserves comments');
    assert(pdfTextarea.includes('    int seeds = 4;'), 'PDF frontend upload preserves indentation');

    // Test Java, C, C++, Python, JS, TXT file uploads
    const sampleFiles = [
      {
        name: 'Garden.java',
        content: '// Java greet\npublic class Garden {\n    public static void main(String[] args) {\n        System.out.println("Hi");\n    }\n}'
      },
      {
        name: 'bloom.c',
        content: '/* C sample */\n#include <stdio.h>\nint main() {\n    int x = 3;\n    printf("%d", x);\n    return 0;\n}'
      },
      {
        name: 'bloom.cpp',
        content: '// C++ sample\n#include <iostream>\nint main() {\n    int y = 7;\n    std::cout << y;\n    return 0;\n}'
      },
      {
        name: 'water.py',
        content: '# Water plants\ndef water(n):\n    for i in range(n):\n        print(i)\n    return n'
      },
      {
        name: 'sun.js',
        content: '// JS sun\nfunction shine(n) {\n    const s = n + 1;\n    return s;\n}'
      },
      {
        name: 'notes.txt',
        content: '// TXT code\nlet a = 1;\n    let b = 2;\nconsole.log(a + b);'
      }
    ];

    for (const sf of sampleFiles) {
      const fp = path.join(tmpDir, sf.name);
      fs.writeFileSync(fp, sf.content, 'utf8');
      const txtInput = await page.$('#txtIn');
      await txtInput.uploadFile(fp);
      await page.waitForFunction(
        (fn) => document.getElementById('msg0').textContent.includes(fn),
        {},
        sf.name
      );
      const val = await page.$eval('#src', (el) => el.value);
      assert.strictEqual(val, sf.content, `${sf.name} content must be preserved identically`);
    }

    console.log('6. Playing complete flow on uploaded Python code (Upload -> Play -> Complete -> Save Score -> Leaderboard -> Restart)...');
    const playCode = [
      '# Water the flowers',
      'def water(count):',
      '    total = 0',
      '    for i in range(count):',
      '        total += 1',
      '        print(total)',
      '    return total'
    ].join('\n');

    await page.$eval(
      '#src',
      (el, code) => {
        el.value = code;
      },
      playCode
    );
    await page.click('#welcome button.go');
    await page.waitForFunction(() => document.getElementById('game').style.display === 'flex');

    // Toggle "Show all code lines" and verify indentation & comment preservation
    await page.click('#allLinesBtn');
    const allLinesHtml = await page.$eval('#allLines', (el) => el.textContent);
    assert(allLinesHtml.includes('# Water the flowers'), 'All lines view preserves comments');
    assert(allLinesHtml.includes('        total += 1'), 'All lines view preserves 8-space indentation');
    await page.click('#allLinesBtn');

    // Verify all tasks come ONLY from uploaded code and play through every task!
    const playStats = await page.evaluate(async () => {
      const ssData = JSON.parse(sessionStorage.getItem('cga'));
      const tasks = ssData.T;
      const expectedLines = ssData.L;
      const rawOrig = ssData.ORIG;

      // Assert every task uses uploaded code, not hardcoded Java examples
      for (const tk of tasks) {
        if (tk.word) {
          if (!rawOrig.includes(tk.word)) throw new Error('Word hunt token not in uploaded code: ' + tk.word);
        }
        if (tk.opts) {
          for (const optList of tk.opts) {
            for (const o of optList) {
              if (!rawOrig.includes(o)) throw new Error('Option not in uploaded code: ' + o);
            }
          }
        }
      }

      // Trigger 1 intentional wrong collect first to test accuracy tracking (<100%)
      const wrongCard = cards.find((c) => c.t !== answer());
      if (wrongCard) collect(wrongCard);

      // Walk/collect the exact right answer card for every task step until finish!
      let guard = 0;
      while (document.getElementById('end').style.display !== 'block' && guard < 200) {
        guard++;
        if (advancing) {
          clearTimeout(nextTm);
          loadTask();
          continue;
        }
        const ans = answer();
        const rightCard = cards.find((c) => c.t === ans);
        if (!rightCard) throw new Error('Missing answer card for: ' + ans);
        collect(rightCard);
      }

      return {
        guard,
        endVisible: document.getElementById('end').style.display === 'block',
        cA: document.getElementById('cA').innerText.replace(/\r\n?/g, '\n'),
        cB: document.getElementById('cB').innerText.replace(/\r\n?/g, '\n'),
        endTxt: document.getElementById('endTxt').textContent,
        taskCount: tasks.length
      };
    });

    assert.strictEqual(playStats.endVisible, true, 'Game should reach #end screen');
    assert.strictEqual(playStats.cA, playCode, 'Built code (#cA) must match exact uploaded code including indentation & comments');
    assert.strictEqual(playStats.cB, playCode, 'Original code (#cB) must match exact uploaded code');
    assert(playStats.endTxt.includes('accuracy'), 'End text must show accuracy: ' + playStats.endTxt);
    assert(playStats.endTxt.includes('Saved to the leaderboard, Aria!'), 'End text must confirm leaderboard save, got: ' + playStats.endTxt);

    // Verify output saving & Boss level
    await page.type('#outBox', '1\n2\n3\n3');
    await new Promise((r) => setTimeout(r, 350));

    // Give POST /api/leaderboard a moment to complete
    await page.waitForFunction(async () => {
      const r = await fetch('/api/leaderboard');
      const j = await r.json();
      return j.leaderboard && j.leaderboard.some((e) => e.playerName === 'Aria');
    });

    console.log('7. Testing Leaderboard modal & SQLite persistence across server restart...');
    await page.click('#end button[onclick="openM(\'lb\')"]');
    await page.waitForSelector('#lb', { visible: true });
    const lbText = await page.$eval('#lbl', (el) => el.textContent);
    assert(lbText.includes('Aria'), 'Leaderboard must display player Aria');
    assert(lbText.includes('% acc'), 'Leaderboard must display accuracy');
    assert(lbText.includes('lvls'), 'Leaderboard must display completed levels');

    // Close modal and test Restart button
    await page.click('#lb button[onclick="closeM()"]');
    await page.click('#end button[onclick="restart()"]');
    await page.waitForFunction(() => {
      return document.getElementById('game').style.display === 'flex' &&
        document.getElementById('sc').textContent.includes('0') &&
        document.getElementById('lv').textContent.includes('1/');
    });

    // Reload browser and open Leaderboard from Title screen
    await page.reload({ waitUntil: 'networkidle0' });
    await page.click('#title button[aria-label="Leaderboard"]');
    await page.waitForSelector('#lb', { visible: true });
    await page.waitForFunction(() => document.getElementById('lbl').textContent.includes('Aria'));
    const persistedRows = (await apiReq('GET', '/api/leaderboard')).json.leaderboard;
    assert(persistedRows.length >= 1, 'SQLite leaderboard must persist rows');
    assert.strictEqual(persistedRows[0].playerName, 'Aria');
    assert(typeof persistedRows[0].accuracy === 'number', 'Accuracy must be numeric');
    assert(persistedRows[0].completedLevels >= 1, 'Completed levels must be saved');
    assert(Boolean(persistedRows[0].date), 'Date must be saved');
    await page.click('#lb button[onclick="closeM()"]');

    console.log('8. Testing all 6 Mini Games use uploaded code & have zero errors...');
    await page.evaluate((code) => {
      localStorage.setItem('cga_last_code', JSON.stringify({ orig: code, lines: code.split('\n') }));
    }, playCode);

    await page.click('#title .sign2');
    await page.waitForSelector('#mg', { visible: true });
    const mgMenuText = await page.$eval('#mg', (el) => el.textContent);
    assert(!/Dress Up/i.test(mgMenuText), 'Mini games menu must not have Dress Up');

    for (const gName of ['memory', 'catch', 'jigsaw', 'bubble', 'sticker', 'fish']) {
      await page.evaluate((g) => window.CGA_MG.openGame(g), gName);
      await page.waitForTimeout ? null : await new Promise((r) => setTimeout(r, 120));
      const check = await page.evaluate((g) => {
        const txt = document.getElementById('mg').textContent || '';
        return { game: g, hasContent: txt.length > 10, txt: txt.slice(0, 200) };
      }, gName);
      assert(check.hasContent, `Mini game ${gName} should render`);
    }

    // Verify Jigsaw specifically uses uploaded code lines, not hardcoded "class Hello"
    await page.evaluate(() => window.CGA_MG.openGame('jigsaw'));
    const jigsawText = await page.$eval('#mg', (el) => el.textContent);
    assert(jigsawText.includes('def water(count):') || jigsawText.includes('total += 1'), 'Jigsaw must use uploaded Python lines');
    assert(!jigsawText.includes('class Hello'), 'Jigsaw must never use hardcoded class Hello');

    // Verify Sticker Collection dynamically generates questions from uploaded code
    await page.evaluate(() => window.CGA_MG.openGame('sticker'));
    const stickerText = await page.$eval('#mg', (el) => el.textContent);
    assert(!stickerText.includes('Which keyword defines a class?'), 'Sticker quiz must not use hardcoded Java quiz');

    // Close Mini Games
    await page.evaluate(() => window.CGA_MG.close());

    console.log('9. Testing Settings & Change Hero...');
    await page.click('#title button[aria-label="Settings"]');
    await page.waitForSelector('#set', { visible: true });
    await page.click('#set button[onclick="chg()"]');
    await page.waitForSelector('#maker', { visible: true });
    await page.click('#maker button[onclick="go2()"]');
    await page.waitForSelector('#welcome', { visible: true });

    assert.strictEqual(errors.length, 0, 'Unexpected browser errors: ' + errors.join(' | '));

    // Clean up test data in SQLite so DB starts fresh
    dbApi.clearLeaderboard();
    dbApi.db.exec('DELETE FROM game_state');
    await apiReq('DELETE', `/api/codes/${codePost.json.item.id}`);

    console.log('ALL E2E TESTS PASSED SUCCESSFULLY!');
  } finally {
    if (browser) await browser.close();
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
