/**
 * Общее состояние интерактивного брендбука «Простор».
 *
 * Все страницы читают и меняют один объект. Изменения сохраняются
 * в localStorage через storage.js и рассылаются подписчикам.
 */

import { loadDraft, saveDraft } from './storage.js';

export const STORAGE_KEY = 'brandbook-draft';

export const PALETTES = [
  {
    id: 'paper',
    name: 'Бумага и тушь',
    description: 'Тёплая бумага, почти чёрный текст и терракотовый акцент.',
    bg: '#F5EFE4',
    text: '#221E1A',
    accent: '#A8462A',
    accentText: '#FFF8EF',
    dark: false,
  },
  {
    id: 'night',
    name: 'Ночная читальня',
    description: 'Глубокий синий, сливочный текст и янтарный акцент.',
    bg: '#151B24',
    text: '#F3ECDD',
    accent: '#E3A64C',
    accentText: '#1B1408',
    dark: true,
  },
  {
    id: 'field',
    name: 'Полевой дневник',
    description: 'Спокойный оливковый, светлый фон и тёмно-зелёный акцент.',
    bg: '#E9ECD9',
    text: '#2A3226',
    accent: '#5F7342',
    accentText: '#F7F5E8',
    dark: false,
  },
];

export const FONTS = [
  {
    id: 'literata',
    name: 'Literata',
    stack: "'Literata', 'PT Serif', Georgia, serif",
    description: 'Антиква для заголовков и книжных обложек.',
    weights: [400, 700],
  },
  {
    id: 'unbounded',
    name: 'Unbounded',
    stack: "'Unbounded', 'Arial Black', sans-serif",
    description: 'Акцидентный гротеск для плакатов и крупных акцентов.',
    weights: [400, 700],
  },
];

export const BODY_FONT = "'Golos Text', 'Segoe UI', Arial, sans-serif";

export const LAYOUTS = [
  {
    id: 'quiet',
    name: 'Тихая полоса',
    description: 'По центру, много воздуха, тонкие линейки и спокойный ритм.',
  },
  {
    id: 'field',
    name: 'Поле',
    description: 'Крупный заголовок слева, плотная сетка и акцентный блок.',
  },
];

export const LIMITS = {
  name: 60,
  slogan: 120,
  audience: 160,
  goal: 160,
  character: 120,
  previewText: 120,
  fontSizeMin: 32,
  fontSizeMax: 88,
  fontSizeStep: 2,
  fontWeightOptions: [400, 700],
};

export const REQUIRED_FIELDS = ['name', 'slogan', 'audience', 'goal', 'character'];

export const FIELD_LABELS = {
  name: 'Название',
  slogan: 'Слоган',
  audience: 'Аудитория',
  goal: 'Цель',
  character: 'Характер',
  previewText: 'Текст для пробы шрифта',
};

export const DEMO_STATE = Object.freeze({
  name: 'Простор',
  slogan: 'Опыт, который остается',
  audience:
    'Читатели 20–40 лет, которым важно неспешное чтение и тактильная бумага',
  goal:
    'Показать книги как спокойный, внимательный опыт и помочь собрать афишу в характере издательства',
  character: 'тихий, тёплый, внимательный',
  paletteId: 'paper',
  fontId: 'literata',
  fontSize: 56,
  fontWeight: 700,
  layoutId: 'quiet',
  previewText: 'Читайте медленно. Возвращайтесь к хорошим историям.',
});

let current = { ...DEMO_STATE };
let lastStorage = { status: 'ok', message: '' };
const listeners = new Set();

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function pickById(list, id) {
  return list.find((item) => item.id === id);
}

export function normalizeState(raw) {
  const base = DEMO_STATE;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...base };
  }

  const next = { ...base };

  for (const key of Object.keys(LIMITS)) {
    if (!(key in base)) continue;
    if (typeof raw[key] === 'string') {
      next[key] = raw[key].slice(0, LIMITS[key]);
    }
  }

  next.paletteId = pickById(PALETTES, raw.paletteId) ? raw.paletteId : base.paletteId;
  next.fontId = pickById(FONTS, raw.fontId) ? raw.fontId : base.fontId;
  next.layoutId = pickById(LAYOUTS, raw.layoutId) ? raw.layoutId : base.layoutId;
  next.fontSize = clampNumber(
    raw.fontSize,
    LIMITS.fontSizeMin,
    LIMITS.fontSizeMax,
    base.fontSize,
  );
  next.fontWeight = LIMITS.fontWeightOptions.includes(Number(raw.fontWeight))
    ? Number(raw.fontWeight)
    : base.fontWeight;

  return next;
}

export function getState() {
  return { ...current };
}

export function getPalette(id = current.paletteId) {
  return pickById(PALETTES, id) || PALETTES[0];
}

export function getFont(id = current.fontId) {
  return pickById(FONTS, id) || FONTS[0];
}

export function getLayout(id = current.layoutId) {
  return pickById(LAYOUTS, id) || LAYOUTS[0];
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  const snapshot = getState();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

/**
 * Загружает черновик один раз при открытии страницы.
 * Возвращает состояние и статус хранилища для общего баннера.
 */
export function initState() {
  const loaded = loadDraft(DEMO_STATE);
  current = normalizeState(loaded.value);
  lastStorage = { status: loaded.status, message: loaded.message };
  return { state: getState(), storage: { ...lastStorage } };
}

/**
 * Меняет поля состояния, уведомляет подписчиков и сохраняет черновик.
 */
export function updateState(partial) {
  current = normalizeState({ ...current, ...partial });
  notify();

  const saved = saveDraft(current);
  lastStorage = saved.ok
    ? { status: 'ok', message: '' }
    : { status: saved.status, message: saved.message };

  return { state: getState(), storage: { ...lastStorage }, save: saved };
}

/**
 * Возвращает демонстрационные данные и сразу сохраняет их.
 */
export function resetState() {
  current = { ...DEMO_STATE };
  notify();

  const saved = saveDraft(current);
  lastStorage = saved.ok
    ? { status: 'ok', message: '' }
    : { status: saved.status, message: saved.message };

  return { state: getState(), storage: { ...lastStorage }, save: saved };
}

export function getStorageStatus() {
  return { ...lastStorage };
}

export function getEmptyRequiredFields(state = current) {
  return REQUIRED_FIELDS.filter((field) => !String(state[field] || '').trim());
}

export function isStateComplete(state = current) {
  return getEmptyRequiredFields(state).length === 0;
}

export function displayValue(value, fallback) {
  const text = String(value || '').trim();
  return text || fallback;
}
