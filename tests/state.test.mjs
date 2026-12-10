import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const cssDir = path.join(projectRoot, 'css');
const commonCss = fs.readFileSync(path.join(cssDir, 'common.css'), 'utf8');
const interactiveCss = [
  'common.css',
  'brief.css',
  'color.css',
  'typography.css',
  'layouts.css',
]
  .map((file) => fs.readFileSync(path.join(cssDir, file), 'utf8'))
  .join('\n');

function cssBlock(selector) {
  const index = commonCss.indexOf(selector);
  if (index === -1) return '';
  const start = commonCss.indexOf('{', index);
  const end = commonCss.indexOf('}', start);
  return commonCss.slice(start + 1, end);
}

function cssHex(block, name) {
  const match = block.match(new RegExp(`--${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
  return match ? match[1].toLowerCase() : null;
}

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }
}

class QuotaStorage extends MemoryStorage {
  setItem(key, value) {
    if (key === 'brandbook-draft') {
      const error = new Error('Quota exceeded');
      error.name = 'QuotaExceededError';
      throw error;
    }
    super.setItem(key, value);
  }
}

const stateModule = await import('../js/state.js');
const uiModule = await import('../js/ui.js');

const {
  DEMO_STATE,
  PALETTES,
  getEmptyRequiredFields,
  initState,
  normalizeState,
  resetState,
  updateState,
} = stateModule;

const { contrastLabel, contrastRatio, escapeHtml, formatContrast } = uiModule;

test('первое открытие показывает демо-данные', () => {
  globalThis.localStorage = new MemoryStorage();
  const { state, storage } = initState();
  assert.equal(state.name, 'Простор');
  assert.equal(state.slogan, 'Опыт, который остается');
  assert.equal(storage.status, 'empty');
});

test('изменение состояния сохраняется и нормализуется', () => {
  globalThis.localStorage = new MemoryStorage();
  initState();
  const { state, storage } = updateState({
    name: 'Тест',
    slogan: 'Новый слоган',
    paletteId: 'night',
    fontSize: 999,
  });

  assert.equal(state.name, 'Тест');
  assert.equal(state.paletteId, 'night');
  assert.equal(state.fontSize, 88);
  assert.equal(storage.status, 'ok');

  const saved = JSON.parse(globalThis.localStorage.getItem('brandbook-draft'));
  assert.equal(saved.name, 'Тест');
  assert.equal(saved.slogan, 'Новый слоган');
});

test('неизвестные идентификаторы заменяются на демо-значения', () => {
  const state = normalizeState({
    name: 123,
    paletteId: 'unknown',
    fontId: 'unknown',
    layoutId: 'unknown',
    fontSize: 'abc',
    fontWeight: 500,
  });

  assert.equal(state.name, DEMO_STATE.name);
  assert.equal(state.paletteId, DEMO_STATE.paletteId);
  assert.equal(state.fontId, DEMO_STATE.fontId);
  assert.equal(state.layoutId, DEMO_STATE.layoutId);
  assert.equal(state.fontSize, DEMO_STATE.fontSize);
  assert.equal(state.fontWeight, DEMO_STATE.fontWeight);
});

test('повреждённый черновик показывает демо и перезаписывается при сохранении', () => {
  const storage = new MemoryStorage();
  storage.setItem('brandbook-draft', '{broken json');
  globalThis.localStorage = storage;

  const loaded = initState();
  assert.equal(loaded.storage.status, 'corrupt');
  assert.equal(loaded.state.name, DEMO_STATE.name);

  const updated = updateState({ name: 'После ошибки' });
  assert.equal(updated.storage.status, 'ok');
  assert.equal(
    JSON.parse(storage.getItem('brandbook-draft')).name,
    'После ошибки',
  );
});

test('недоступное хранилище не ломает работу', () => {
  const denied = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
    removeItem() {
      throw new Error('denied');
    },
  };
  globalThis.localStorage = denied;

  const loaded = initState();
  assert.equal(loaded.storage.status, 'unavailable');
  assert.match(loaded.storage.message, /Сохранение недоступно/);

  const updated = updateState({ name: 'Без сохранения' });
  assert.equal(updated.state.name, 'Без сохранения');
  assert.equal(updated.storage.status, 'unavailable');
});

test('переполненное хранилище даёт понятное сообщение', () => {
  globalThis.localStorage = new QuotaStorage();
  initState();
  const updated = updateState({ name: 'Ещё одна книга' });

  assert.equal(updated.save.status, 'error');
  assert.match(updated.save.message, /не хватает места/);
});

test('сброс возвращает демонстрационные данные и сохраняет их', () => {
  const storage = new MemoryStorage();
  globalThis.localStorage = storage;
  initState();
  updateState({ name: 'Временное имя' });

  const result = resetState();
  assert.equal(result.state.name, 'Простор');
  assert.equal(result.state.slogan, 'Опыт, который остается');
  assert.equal(
    JSON.parse(storage.getItem('brandbook-draft')).name,
    'Простор',
  );
});

test('пустые обязательные поля находятся корректно', () => {
  const empty = getEmptyRequiredFields({
    ...DEMO_STATE,
    name: '',
    slogan: '   ',
    audience: 'Читатели',
  });
  assert.deepEqual(empty, ['name', 'slogan']);
});

test('все палитры проходят проверку контраста', () => {
  for (const palette of PALETTES) {
    const textRatio = contrastRatio(palette.text, palette.bg);
    const accentRatio = contrastRatio(palette.accentText, palette.accent);

    assert.ok(
      textRatio >= 4.5,
      `${palette.name}: текст/фон ${formatContrast(textRatio)}`,
    );
    assert.ok(
      accentRatio >= 4.5,
      `${palette.name}: текст/акцент ${formatContrast(accentRatio)}`,
    );
    assert.ok(contrastLabel(textRatio).length > 0);
  }
});

test('escapeHtml экранирует пользовательский текст', () => {
  assert.equal(escapeHtml('<b>&"'), '&lt;b&gt;&amp;&quot;');
});

test('CSS-палитры и шрифты совпадают с js/state.js', () => {
  for (const palette of PALETTES) {
    const block = cssBlock(`:root[data-palette='${palette.id}']`);
    assert.ok(block, `нет CSS-блока для палитры ${palette.id}`);
    assert.equal(cssHex(block, 'bg'), palette.bg.toLowerCase(), `${palette.id}: --bg`);
    assert.equal(cssHex(block, 'ink'), palette.text.toLowerCase(), `${palette.id}: --ink`);
    assert.equal(
      cssHex(block, 'accent'),
      palette.accent.toLowerCase(),
      `${palette.id}: --accent`,
    );
    assert.equal(
      cssHex(block, 'accent-ink'),
      palette.accentText.toLowerCase(),
      `${palette.id}: --accent-ink`,
    );
  }

  assert.match(
    commonCss,
    /:root\[data-font='literata'\][\s\S]*?Literata/,
    'нет CSS-блока для Literata',
  );
  assert.match(
    commonCss,
    /:root\[data-font='unbounded'\][\s\S]*?Unbounded/,
    'нет CSS-блока для Unbounded',
  );
});

test('в интерактивных стилях нет сдвигов при наведении', () => {
  assert.doesNotMatch(interactiveCss, /translateY/);
});
