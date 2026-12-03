import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  createAuth,
  createAuthHandler,
  createNodeHandler,
  normalizeConfig,
  SqliteStore
} from '../src/index.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const browserModule = fileURLToPath(new URL('../src/browser/feishu-login.js', import.meta.url));
const config = normalizeConfig({
  ...process.env,
  mock: process.env.FEISHU_MOCK === 'true'
});
const store = new SqliteStore({ filename: process.env.AUTH_DB || `${here}auth.db` });
const auth = createAuth({ config, store });
const api = createNodeHandler(createAuthHandler(auth));

const loginPage = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Feishu Auth RBAC demo</title>
  <style>
    body { font: 16px/1.5 system-ui, sans-serif; max-width: 760px; margin: 60px auto; padding: 0 24px; color: #172033; }
    button { padding: 10px 18px; border: 0; border-radius: 8px; background: #2563eb; color: white; cursor: pointer; }
    pre { background: #f6f8fb; padding: 16px; border-radius: 10px; overflow: auto; }
  </style>
</head>
<body>
  <h1>Feishu Auth RBAC</h1>
  <p>Open this page inside Feishu, then sign in. The browser helper handles the JSAPI handshake.</p>
  <button id="login">Sign in with Feishu</button>
  <pre id="output">Not signed in.</pre>
  <script type="module">
    import { getFeishuPublicConfig, loginWithFeishu } from '/browser/feishu-login.js';
    const output = document.querySelector('#output');
    const button = document.querySelector('#login');
    const config = await getFeishuPublicConfig();
    if (!config.enabled) output.textContent = 'Feishu is not configured on the server.';
    button.addEventListener('click', async () => {
      button.disabled = true;
      output.textContent = 'Signing in…';
      try {
        const result = await loginWithFeishu({ appId: config.appId, jsSdkUrl: config.jsSdkUrl });
        output.textContent = JSON.stringify(result, null, 2);
      } catch (error) {
        output.textContent = 'Login failed: ' + error.message;
      } finally {
        button.disabled = false;
      }
    });
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(loginPage);
    return;
  }
  if (req.url === '/browser/feishu-login.js') {
    const content = await readFile(browserModule);
    res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
    return;
  }
  await api(req, res);
});

server.listen(process.env.PORT || 3000, () => {
  console.log(`Feishu Auth RBAC demo: http://127.0.0.1:${process.env.PORT || 3000}`);
});
