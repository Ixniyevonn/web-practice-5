import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const edgeCandidates = [
  process.env.EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const edgePath = edgeCandidates.find((candidate) => fs.existsSync(candidate));

if (!edgePath) {
  console.log('SKIP: Microsoft Edge не найден, браузерная проверка пропущена.');
  process.exit(0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------- Статический сервер ---------- */

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  let filePath = decodeURIComponent(url.pathname);
  if (filePath === '/') filePath = '/index.html';

  const absolute = path.join(root, filePath);
  if (!absolute.startsWith(root)) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  fs.readFile(absolute, (error, data) => {
    if (error) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': mime[path.extname(absolute).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(data);
  });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const cdpPort = 9334;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'brandbook-cdp-'));
const edge = spawn(
  edgePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--disable-extensions',
    '--disable-background-networking',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore'] },
);

async function waitForCdp() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      if (response.ok) return response.json();
    } catch {
      // Edge ещё запускается.
    }
    await sleep(250);
  }
  throw new Error('Edge не открыл CDP-порт');
}

const version = await waitForCdp();
const devtools = `http://127.0.0.1:${cdpPort}`;

/* ---------- Минимальный CDP-клиент ---------- */

class CdpClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      for (const handler of this.handlers.get(message.method) || []) {
        handler(message.params);
      }
    });
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(handler);
    return () => this.handlers.get(method)?.delete(handler);
  }

  waitFor(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Не дождались события ${method}`));
      }, timeout);
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function createTarget() {
  let response = await fetch(`${devtools}/json/new?about:blank`, { method: 'PUT' });
  if (!response.ok) {
    response = await fetch(`${devtools}/json/new?about:blank`);
  }
  if (!response.ok) {
    throw new Error(`Не удалось открыть вкладку: HTTP ${response.status}`);
  }
  return response.json();
}

async function closeTarget(target) {
  try {
    await fetch(`${devtools}/json/close/${target.id}`);
  } catch {
    // ignore
  }
}

async function openPage(pagePath, setup) {
  const target = await createTarget();
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();

  const diagnostics = { errors: [], network: [] };

  client.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails;
    diagnostics.errors.push(
      details?.exception?.description ||
        details?.text ||
        'Неизвестное исключение JavaScript',
    );
  });
  client.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error') return;
    diagnostics.errors.push(
      params.args
        .map((argument) => argument.value ?? argument.description ?? '')
        .join(' '),
    );
  });
  client.on('Network.responseReceived', (params) => {
    const { response } = params;
    if (
      response.url.startsWith(base) &&
      response.status >= 400 &&
      !response.url.endsWith('/favicon.ico')
    ) {
      diagnostics.network.push(`HTTP ${response.status} ${response.url}`);
    }
  });

  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Network.enable');

  if (setup) await setup(client);

  const loaded = client.waitFor('Page.loadEventFired', 25000);
  await client.send('Page.navigate', { url: `${base}${pagePath}` });
  await loaded;
  await sleep(500);

  return { target, client, diagnostics };
}

async function evaluate(client, expression, awaitPromise = false) {
  const response = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
    userGesture: true,
  });
  if (response.exceptionDetails) {
    throw new Error(
      response.exceptionDetails.exception?.description ||
        response.exceptionDetails.text ||
        'Ошибка Runtime.evaluate',
    );
  }
  return response.result.value;
}

async function viewport(client, width, height) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 600,
  });
  await sleep(150);
}

async function clearViewport(client) {
  await client.send('Emulation.clearDeviceMetricsOverride');
}

async function expectNoHorizontalOverflow(client, label, width = 360) {
  await viewport(client, width, 800);
  await expectExpression(
    client,
    `document.documentElement.scrollWidth <= window.innerWidth + 1`,
    `${label}: горизонтальное переполнение на ширине ${width} px`,
  );
  await clearViewport(client);
}

async function pressKey(client, key, code, keyCode) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    windowsVirtualKeyCode: keyCode,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: keyCode,
  });
}

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

async function expectExpression(client, expression, message) {
  try {
    const value = await evaluate(client, expression);
    check(Boolean(value), message);
  } catch (error) {
    failures.push(`${message}: ${error.message}`);
  }
}

async function finishPage(page, label) {
  if (page.diagnostics.errors.length > 0) {
    failures.push(`${label}: JS-ошибки: ${page.diagnostics.errors.join(' | ')}`);
  }
  if (page.diagnostics.network.length > 0) {
    failures.push(`${label}: ${page.diagnostics.network.join(' | ')}`);
  }
  page.client.close();
  await closeTarget(page.target);
}

try {
  /* ---------- Бриф ---------- */

  let page = await openPage('/index.html');
  await expectExpression(
    page.client,
    `document.getElementById('preview-name').textContent.trim() === 'Простор'`,
    'Бриф: демонстрационное название не отрисовано',
  );
  await expectExpression(
    page.client,
    `document.querySelectorAll('#brief-form input, #brief-form textarea').length === 5`,
    'Бриф: ожидались 5 полей',
  );
  await expectExpression(
    page.client,
    `[...document.querySelectorAll('input, textarea')].every((field) => field.labels?.length || field.getAttribute('aria-label'))`,
    'Бриф: не у всех полей есть подпись',
  );
  await expectExpression(
    page.client,
    `document.documentElement.lang === 'ru'`,
    'Бриф: не указан lang="ru"',
  );
  await expectExpression(
    page.client,
    `(() => { const ids = [...document.querySelectorAll('[id]')].map((element) => element.id); return ids.length === new Set(ids).size; })()`,
    'Бриф: найдены повторяющиеся id',
  );
  await expectExpression(
    page.client,
    `document.documentElement.classList.contains('theme-ready')`,
    'Бриф: переходы темы не включились после инициализации',
  );
  await expectExpression(
    page.client,
    `getComputedStyle(document.body).transitionDuration !== '0s'`,
    'Бриф: переходы темы остались выключены',
  );

  const buttonRect = await evaluate(
    page.client,
    `(() => {
      const button = document.querySelector('.btn--primary');
      const rect = button.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
    })()`,
  );
  await page.client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: buttonRect.x,
    y: buttonRect.y,
    button: 'none',
    buttons: 0,
  });
  await sleep(250);
  const buttonRectHover = await evaluate(
    page.client,
    `(() => {
      const button = document.querySelector('.btn--primary');
      const rect = button.getBoundingClientRect();
      return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
    })()`,
  );
  check(
    Math.abs(buttonRect.top - buttonRectHover.top) < 1 &&
      Math.abs(buttonRect.left - buttonRectHover.left) < 1 &&
      Math.abs(buttonRect.width - buttonRectHover.width) < 1 &&
      Math.abs(buttonRect.height - buttonRectHover.height) < 1,
    'Бриф: кнопка не должна смещаться при наведении',
  );
  await expectNoHorizontalOverflow(page.client, 'Бриф', 360);
  await expectNoHorizontalOverflow(page.client, 'Бриф', 640);
  await expectNoHorizontalOverflow(page.client, 'Бриф', 1280);

  await evaluate(
    page.client,
    `document.body.tabIndex = -1; document.body.focus(); true`,
  );
  await pressKey(page.client, 'Tab', 'Tab', 9);
  await sleep(100);
  await expectExpression(
    page.client,
    `document.activeElement.classList.contains('skip-link')`,
    'Клавиатура: первый Tab должен вести к ссылке «К содержанию»',
  );

  await evaluate(
    page.client,
    `(() => {
      const input = document.getElementById('brand-name');
      input.value = 'Простор-тест';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`,
  );
  await sleep(200);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).name === 'Простор-тест'`,
    'Бриф: изменение названия не сохранилось в localStorage',
  );
  await finishPage(page, 'Бриф');

  /* ---------- Цвет ---------- */

  page = await openPage('/color.html');
  await expectExpression(
    page.client,
    `document.querySelectorAll('.palette-card').length === 3`,
    'Цвет: должны быть три палитры',
  );
  await expectExpression(
    page.client,
    `document.getElementById('color-preview-name').textContent.trim() === 'Простор-тест'`,
    'Цвет: состояние с другой страницы не восстановилось',
  );
  await evaluate(
    page.client,
    `document.querySelectorAll('.palette-card')[1].click()`,
  );
  await sleep(200);
  await expectExpression(
    page.client,
    `document.documentElement.dataset.palette === 'night'`,
    'Цвет: тема не переключилась на ночную палитру',
  );
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).paletteId === 'night'`,
    'Цвет: paletteId не сохранился',
  );
  await expectExpression(
    page.client,
    `document.getElementById('color-preview-palette').textContent.trim() === 'Ночная читальня'`,
    'Цвет: подпись выбранной палитры не обновилась',
  );
  await expectExpression(
    page.client,
    `document.querySelector('[data-demo-action="buy"]').tagName === 'BUTTON'`,
    'Цвет: «Купить книгу» должна быть настоящей кнопкой',
  );
  await evaluate(
    page.client,
    `document.querySelector('[data-demo-action="buy"]').click()`,
  );
  await sleep(150);
  await expectExpression(
    page.client,
    `document.getElementById('color-demo-dialog').open === true && document.getElementById('color-demo-title').textContent.includes('Покупка')`,
    'Цвет: демо-диалог покупки не открылся',
  );
  await evaluate(
    page.client,
    `document.getElementById('color-demo-dialog').close()`,
  );
  await sleep(100);
  await evaluate(
    page.client,
    `document.querySelector('[data-demo-action="details"]').click()`,
  );
  await sleep(150);
  await expectExpression(
    page.client,
    `document.getElementById('color-demo-dialog').open === true && document.getElementById('color-demo-title').textContent.includes('Демонстрационный')`,
    'Цвет: демо-диалог «Подробнее» не открылся',
  );
  await evaluate(
    page.client,
    `document.getElementById('color-demo-dialog').close()`,
  );
  await expectExpression(
    page.client,
    `(() => {
      const accent = document.querySelector('.color-preview__accent');
      return accent && !accent.matches('button, a') && !accent.textContent.includes('↗');
    })()`,
    'Цвет: акцентная плашка не должна выглядеть и вести себя как кнопка',
  );
  const paletteLayoutBefore = await evaluate(
    page.client,
    `({
      list: document.getElementById('palette-list').getBoundingClientRect().height,
      scroll: document.documentElement.scrollHeight,
    })`,
  );
  await evaluate(
    page.client,
    `document.querySelector('input[name="palette"][value="field"]').focus(); true`,
  );
  await pressKey(page.client, ' ', 'Space', 32);
  await sleep(150);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).paletteId === 'field'`,
    'Клавиатура: пробел не выбирает палитру',
  );
  await evaluate(
    page.client,
    `document.querySelector('input[name="palette"][value="night"]').focus(); true`,
  );
  await pressKey(page.client, ' ', 'Space', 32);
  await sleep(150);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).paletteId === 'night'`,
    'Клавиатура: не удалось вернуть ночную палитру',
  );
  const paletteLayoutAfter = await evaluate(
    page.client,
    `({
      list: document.getElementById('palette-list').getBoundingClientRect().height,
      scroll: document.documentElement.scrollHeight,
    })`,
  );
  check(
    Math.abs(paletteLayoutBefore.list - paletteLayoutAfter.list) < 1 &&
      Math.abs(paletteLayoutBefore.scroll - paletteLayoutAfter.scroll) < 1,
    'Цвет: смена палитры не должна менять высоту списка и страницы',
  );
  await viewport(page.client, 360, 800);
  await expectExpression(
    page.client,
    `document.documentElement.scrollWidth <= window.innerWidth + 1`,
    'Цвет: горизонтальное переполнение на ширине 360 px',
  );
  await viewport(page.client, 640, 900);
  await expectExpression(
    page.client,
    `document.documentElement.scrollWidth <= window.innerWidth + 1`,
    'Цвет: горизонтальное переполнение на ширине 640 px',
  );
  await viewport(page.client, 1280, 900);
  await expectExpression(
    page.client,
    `document.documentElement.scrollWidth <= window.innerWidth + 1`,
    'Цвет: горизонтальное переполнение на ширине 1280 px',
  );
  await clearViewport(page.client);
  await finishPage(page, 'Цвет');

  /* ---------- Типографика ---------- */

  page = await openPage('/typography.html');
  await expectExpression(
    page.client,
    `document.documentElement.dataset.palette === 'night'`,
    'Типографика: сохранённая палитра не применилась к новой странице',
  );
  await expectExpression(
    page.client,
    `document.querySelectorAll('.font-card').length === 2`,
    'Типографика: должны быть два шрифта',
  );
  await evaluate(
    page.client,
    `document.querySelectorAll('.font-card')[1].click()`,
  );
  await sleep(200);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).fontId === 'unbounded'`,
    'Типографика: шрифт не переключился по клику по карточке',
  );
  await expectExpression(
    page.client,
    `document.getElementById('type-summary-font').textContent === 'Unbounded'`,
    'Типографика: подпись шрифта не обновилась',
  );
  await evaluate(
    page.client,
    `(() => {
      const text = document.getElementById('preview-text');
      text.value = 'Проверка кириллицы и длинной строки';
      text.dispatchEvent(new Event('input', { bubbles: true }));
      const size = document.getElementById('font-size');
      size.value = '72';
      size.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('input[name="fontWeight"][value="400"]').click();
      return true;
    })()`,
  );
  await sleep(250);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).fontSize === 72`,
    'Типографика: размер не сохранился',
  );
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).fontWeight === 400`,
    'Типографика: насыщенность не сохранилась',
  );
  await expectExpression(
    page.client,
    `document.getElementById('specimen-text').textContent.includes('Проверка кириллицы')`,
    'Типографика: свой текст не попал в образец',
  );
  await expectExpression(
    page.client,
    `document.getElementById('type-summary-size').textContent === '72 px'`,
    'Типографика: подпись размера не обновилась',
  );
  await expectNoHorizontalOverflow(page.client, 'Типографика', 360);
  await expectNoHorizontalOverflow(page.client, 'Типографика', 640);
  await expectNoHorizontalOverflow(page.client, 'Типографика', 1280);
  await finishPage(page, 'Типографика');

  /* ---------- Макеты ---------- */

  page = await openPage('/layouts.html');
  await evaluate(
    page.client,
    `import('./js/state.js').then((module) => module.resetState())`,
    true,
  );
  await sleep(300);
  await expectExpression(
    page.client,
    `document.querySelectorAll('.composition-card').length === 2`,
    'Макеты: должны быть две композиции',
  );
  await expectExpression(
    page.client,
    `getComputedStyle(document.getElementById('poster-preview')).getPropertyValue('--layout-fit').trim() === '1'`,
    'Макеты: демонстрационный текст не должен уменьшаться',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#poster-preview .poster__title').textContent.trim() === 'Простор'`,
    'Макеты: постер не показывает название',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#social-preview .social__title').textContent.trim() === 'Простор'`,
    'Макеты: карточка не показывает название',
  );
  await evaluate(
    page.client,
    `document.querySelectorAll('.composition-card')[1].click()`,
  );
  await sleep(200);
  await expectExpression(
    page.client,
    `document.getElementById('poster-preview').dataset.composition === 'field' &&
     document.getElementById('social-preview').dataset.composition === 'field'`,
    'Макеты: композиция не применилась к обоим макетам',
  );
  await expectExpression(
    page.client,
    `document.getElementById('poster-composition').textContent.trim() === 'Поле'`,
    'Макеты: подпись композиции не обновилась',
  );
  await expectNoHorizontalOverflow(page.client, 'Макеты', 640);
  await expectNoHorizontalOverflow(page.client, 'Макеты', 1280);

  await evaluate(
    page.client,
    `document.querySelector('input[name="layout"][value="quiet"]').focus(); true`,
  );
  await pressKey(page.client, ' ', 'Space', 32);
  await sleep(150);
  await expectExpression(
    page.client,
    `document.getElementById('poster-preview').dataset.composition === 'quiet'`,
    'Клавиатура: пробел не выбирает композицию',
  );
  await evaluate(
    page.client,
    `document.querySelector('input[name="layout"][value="field"]').focus(); true`,
  );
  await pressKey(page.client, ' ', 'Space', 32);
  await sleep(150);
  await expectExpression(
    page.client,
    `document.getElementById('poster-preview').dataset.composition === 'field'`,
    'Клавиатура: не удалось вернуть композицию «Поле»',
  );

  await evaluate(
    page.client,
    `import('./js/state.js').then((module) => {
      module.updateState({
        name: 'Очень длинное название независимого издательства',
        slogan: 'Очень длинный слоган о неспешном чтении и внимании к деталям',
        layoutId: 'field',
        fontId: 'unbounded',
        fontSize: 72,
        fontWeight: 400,
        paletteId: 'night'
      });
      return true;
    })`,
    true,
  );
  await sleep(200);
  await viewport(page.client, 360, 800);
  await expectExpression(
    page.client,
    `document.documentElement.scrollWidth <= window.innerWidth + 1`,
    'Макеты: длинный текст вызвал горизонтальное переполнение на 360 px',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#poster-preview .poster__title').textContent.includes('Очень длинное')`,
    'Макеты: длинное название не попало в постер',
  );
  await expectExpression(
    page.client,
    `(() => {
      const poster = document.getElementById('poster-preview');
      const social = document.getElementById('social-preview');
      return poster.scrollHeight <= poster.clientHeight + 1 &&
        social.scrollHeight <= social.clientHeight + 1;
    })()`,
    'Макеты: длинный текст обрезан внутри макета',
  );
  await clearViewport(page.client);
  await finishPage(page, 'Макеты');

  /* ---------- Итоговый брендбук и печать ---------- */

  page = await openPage('/brandbook.html');
  await expectExpression(
    page.client,
    `document.getElementById('bb-name').textContent.trim().includes('Очень длинное')`,
    'Брендбук: не показано название',
  );
  await expectExpression(
    page.client,
    `document.getElementById('bb-palette-name').textContent.trim() === 'Ночная читальня'`,
    'Брендбук: не показана выбранная палитра',
  );
  await expectExpression(
    page.client,
    `document.getElementById('bb-composition').textContent.trim() === 'Поле'`,
    'Брендбук: не показана выбранная композиция',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#bb-poster .poster__title').textContent.includes('Очень длинное') &&
     document.querySelector('#bb-social .social__title').textContent.includes('Очень длинное')`,
    'Брендбук: оба макета не отрисованы',
  );
  await expectExpression(
    page.client,
    `document.getElementById('bb-warning').hidden === true`,
    'Брендбук: предупреждение о пустых полях показано при заполненном брифе',
  );
  await expectNoHorizontalOverflow(page.client, 'Брендбук', 360);
  await expectNoHorizontalOverflow(page.client, 'Брендбук', 640);
  await expectNoHorizontalOverflow(page.client, 'Брендбук', 1280);
  await viewport(page.client, 1280, 900);
  await expectExpression(
    page.client,
    `(() => {
      const help = document.getElementById('bb-print-help').getBoundingClientRect();
      const button = document.querySelector('[data-print]').getBoundingClientRect();
      return button.left >= help.right - 1 && button.top < help.bottom;
    })()`,
    'Брендбук: кнопка печати должна находиться справа от инструкции',
  );
  await clearViewport(page.client);

  await page.client.send('Emulation.setEmulatedMedia', { media: 'print' });
  await sleep(200);
  await expectExpression(
    page.client,
    `getComputedStyle(document.querySelector('.site-header')).display === 'none'`,
    'Печать: шапка не скрыта',
  );
  await expectExpression(
    page.client,
    `getComputedStyle(document.querySelector('.bb-toolbar')).display === 'none'`,
    'Печать: панель управления не скрыта',
  );
  await expectExpression(
    page.client,
    `getComputedStyle(document.getElementById('bb-poster')).display !== 'none' &&
     getComputedStyle(document.getElementById('bb-social')).display !== 'none'`,
    'Печать: макеты скрыты',
  );
  await expectExpression(
    page.client,
    `document.getElementById('bb-poster').getBoundingClientRect().width > 0 &&
     document.getElementById('bb-social').getBoundingClientRect().width > 0`,
    'Печать: у макетов нулевая ширина',
  );
  await page.client.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await finishPage(page, 'Брендбук');

  /* ---------- Сброс ---------- */

  page = await openPage('/index.html');
  await evaluate(
    page.client,
    `window.confirm = () => true; document.querySelector('[data-reset]').click(); true`,
  );
  await sleep(300);
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).name === 'Простор'`,
    'Сброс: демо-данные не сохранились',
  );
  await expectExpression(
    page.client,
    `document.getElementById('preview-name').textContent.trim() === 'Простор'`,
    'Сброс: первый экран не вернулся к демо',
  );
  await finishPage(page, 'Сброс');

  /* ---------- Пустые обязательные поля ---------- */

  page = await openPage('/index.html');
  await evaluate(
    page.client,
    `(() => {
      const name = document.getElementById('brand-name');
      name.value = '';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      const slogan = document.getElementById('brand-slogan');
      slogan.value = '';
      slogan.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`,
  );
  await sleep(200);
  await finishPage(page, 'Пустые поля — бриф');

  page = await openPage('/brandbook.html');
  await expectExpression(
    page.client,
    `document.getElementById('bb-warning').hidden === false`,
    'Пустые поля: предупреждение в брендбуке не показано',
  );
  await expectExpression(
    page.client,
    `document.getElementById('bb-warning').textContent.includes('Название') &&
     document.getElementById('bb-warning').textContent.includes('Слоган')`,
    'Пустые поля: в предупреждении нет названий полей',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#bb-poster .poster__title').textContent.trim() === 'Название бренда'`,
    'Пустые поля: постер не показал подсказку вместо названия',
  );
  await expectExpression(
    page.client,
    `document.querySelector('#bb-social .social__slogan').textContent.trim() === 'Слоган появится здесь'`,
    'Пустые поля: карточка не показала подсказку вместо слогана',
  );
  await finishPage(page, 'Пустые поля — брендбук');

  /* ---------- Повреждённый localStorage ---------- */

  page = await openPage('/index.html');
  await evaluate(
    page.client,
    `localStorage.setItem('brandbook-draft', '{broken'); true`,
  );
  await finishPage(page, 'Подготовка повреждённого ключа');

  page = await openPage('/color.html');
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').hidden === false`,
    'Повреждённое хранилище: сообщение не показано',
  );
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').textContent.includes('повреждён')`,
    'Повреждённое хранилище: текст сообщения неверный',
  );
  await evaluate(
    page.client,
    `window.confirm = () => true; document.querySelector('[data-reset]').click(); true`,
  );
  await sleep(300);
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').hidden === true`,
    'Повреждённое хранилище: сообщение не скрылось после сброса',
  );
  await expectExpression(
    page.client,
    `JSON.parse(localStorage.getItem('brandbook-draft')).name === 'Простор'`,
    'Повреждённое хранилище: сброс не перезаписал ключ',
  );
  await finishPage(page, 'Повреждённое хранилище');

  /* ---------- Недоступное хранилище ---------- */

  page = await openPage('/color.html', async (client) => {
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (String(key).startsWith('brandbook-draft')) {
            throw new DOMException('Storage disabled', 'SecurityError');
          }
          return original.call(this, key, value);
        };
      })();`,
    });
  });
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').hidden === false`,
    'Недоступное хранилище: сообщение не показано',
  );
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').textContent.includes('Сохранение недоступно')`,
    'Недоступное хранилище: текст сообщения неверный',
  );
  await evaluate(
    page.client,
    `document.querySelector('input[name="palette"][value="field"]').click()`,
  );
  await sleep(200);
  await expectExpression(
    page.client,
    `document.documentElement.dataset.palette === 'field'`,
    'Недоступное хранилище: интерфейс перестал работать без сохранения',
  );
  await expectExpression(
    page.client,
    `document.getElementById('storage-notice').hidden === false`,
    'Недоступное хранилище: предупреждение исчезло после изменения без сохранения',
  );
  await finishPage(page, 'Недоступное хранилище');
} finally {
  server.close();
  try {
    spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } catch {
    // ignore
  }
  await sleep(700);
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows может держать файлы профиля ещё несколько секунд.
  }
}

if (failures.length > 0) {
  console.error('\nНайдены проблемы:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('\nБраузерная проверка пройдена: сценарий, localStorage, адаптивность и печать работают.');
