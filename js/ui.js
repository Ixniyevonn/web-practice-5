/**
 * Общие DOM-помощники, тема и инициализация страниц.
 */

import {
  getState,
  getPalette,
  getFont,
  initState,
  resetState,
  subscribe,
  updateState,
} from './state.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}

export function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

export function syncInputValue(input, value) {
  if (!input) return;
  if (document.activeElement !== input && input.value !== value) {
    input.value = value;
  }
}

/**
 * Применяет палитру, шрифт, размер и насыщенность ко всему документу.
 * Части сайта используют одни и те же CSS-переменные.
 */
export function applyTheme(state) {
  const palette = getPalette(state.paletteId);
  const font = getFont(state.fontId);
  const root = document.documentElement;

  root.style.setProperty('--bg', palette.bg);
  root.style.setProperty('--ink', palette.text);
  root.style.setProperty('--accent', palette.accent);
  root.style.setProperty('--accent-ink', palette.accentText);
  root.style.setProperty('--danger', palette.dark ? '#FF9B8A' : '#A3261E');
  root.style.setProperty('--display-font', font.stack);
  root.style.setProperty('--display-size', `${state.fontSize}px`);
  root.style.setProperty('--display-weight', String(state.fontWeight));
  root.style.colorScheme = palette.dark ? 'dark' : 'light';

  root.dataset.palette = palette.id;
  root.dataset.font = font.id;
  root.dataset.layout = state.layoutId;

  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute('content', palette.bg);
}

function setupNav() {
  const currentFile = window.location.pathname.split('/').pop() || 'index.html';
  for (const link of $$('.site-nav a')) {
    const href = link.getAttribute('href') || '';
    if (href === currentFile) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

export function renderStorageStatus(status) {
  const notices = $$('[data-storage-notice]');
  const ok = !status || status.status === 'ok' || status.status === 'empty';

  for (const notice of notices) {
    if (ok) {
      notice.hidden = true;
      notice.textContent = '';
      notice.classList.remove('notice--warn', 'notice--error');
      continue;
    }

    notice.hidden = false;
    notice.textContent = status.message;
    notice.classList.toggle('notice--warn', status.status === 'corrupt');
    notice.classList.toggle('notice--error', status.status !== 'corrupt');
  }
}

let toastTimer = 0;

export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;

  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3800);
}

function bindReset() {
  for (const button of $$('[data-reset]')) {
    button.addEventListener('click', () => {
      const confirmed = window.confirm(
        'Вернуть демонстрационные данные и настройки? Текущий черновик будет заменён.',
      );
      if (!confirmed) return;

      const result = resetState();
      renderStorageStatus(result.storage);
      document.dispatchEvent(new CustomEvent('brandbook:reset'));
      showToast(
        result.save.ok
          ? 'Демонстрационные данные восстановлены.'
          : 'Демо восстановлено, но сохранить его в браузере не удалось.',
      );
    });
  }
}

/**
 * Изменяет состояние и обновляет баннер хранения.
 * Этой функцией пользуются все части вместо прямого updateState.
 */
export function commit(partial) {
  const result = updateState(partial);
  renderStorageStatus(result.storage);
  return result.state;
}

/**
 * Загружает состояние, вешает общие обработчики, подписывает страницу
 * на изменения и вызывает первый рендер.
 */
export function initPage(render) {
  const { state, storage } = initState();

  setupNav();
  bindReset();
  applyTheme(state);
  renderStorageStatus(storage);

  subscribe((next) => {
    applyTheme(next);
    render(next);
  });

  render(state);

  // Первый рендер уже с сохранённой темой. Только после него включаем
  // CSS-переходы, чтобы при загрузке страницы не было вспышки смены темы.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.documentElement.classList.add('theme-ready');
    });
  });

  return state;
}

function parseHex(hex) {
  let value = String(hex || '').trim().replace('#', '');
  if (value.length === 3) {
    value = value
      .split('')
      .map((character) => character + character)
      .join('');
  }
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16));
}

function channelLuminance(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(channelLuminance);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground, background) {
  const first = parseHex(foreground);
  const second = parseHex(background);
  if (!first || !second) return 1;

  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatContrast(ratio) {
  return `${ratio.toFixed(1)}:1`;
}

export function contrastLabel(ratio) {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA для крупного текста';
  return 'ниже AA';
}

export { getState, getPalette, getFont };
