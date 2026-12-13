// Shared helpers for the wave-0 spike scripts: a static server for an exported web build (with the
// single-page fallback to index.html), a Chromium launcher and a tiny check recorder.
// Chromium is pre-installed for Playwright 1.63.0; never run `playwright install`.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { chromium } = require('playwright');

const TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
};

/** Serves `distDir` on a free loopback port. Resolves to { url, close }. */
function serveDir(distDir) {
  const root = path.resolve(distDir);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`No index.html in ${root}: export the web build first`);
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(root, pathname);
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

/** Opens a page and collects console errors and uncaught page errors into `errors`. */
async function openPage(browser, contextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, ...contextOptions });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(`PAGEERROR ${error.message}`));
  return { context, page, errors };
}

/** Records named checks; `finish` prints one JSON report and sets the exit code. */
function recorder(spike) {
  const checks = [];
  const facts = {};
  return {
    facts,
    check(name, pass, detail) {
      checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) });
      return !!pass;
    },
    finish() {
      const failed = checks.filter((entry) => !entry.pass);
      console.log(JSON.stringify({ spike, pass: failed.length === 0, failed: failed.map((entry) => entry.name), checks, facts }, null, 2));
      process.exitCode = failed.length === 0 ? 0 : 1;
    },
  };
}

const testId = (id) => `[data-testid="${id}"]`;

module.exports = { chromium, serveDir, openPage, recorder, testId };
