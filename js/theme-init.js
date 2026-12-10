/**
 * Применяет сохранённую тему до первой отрисовки.
 *
 * Это обычный (не module) скрипт в <head>: он успевает выставить
 * data-атрибуты на <html> раньше, чем браузер отрисует страницу.
 * Поэтому при переходе между страницами нет вспышки стандартной темы.
 * Анимацию включает js/ui.js после первого рендера.
 */
(() => {
  const root = document.documentElement;
  const palettes = ['paper', 'night', 'field'];
  const fonts = ['literata', 'unbounded'];
  const layouts = ['quiet', 'field'];
  const themeColors = {
    paper: '#F5EFE4',
    night: '#151B24',
    field: '#E9ECD9',
  };

  try {
    const raw = localStorage.getItem('brandbook-draft');
    if (!raw) return;

    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return;

    if (palettes.includes(draft.paletteId)) {
      root.dataset.palette = draft.paletteId;
      const themeColor = document.querySelector('meta[name="theme-color"]');
      if (themeColor) themeColor.setAttribute('content', themeColors[draft.paletteId]);
    }
    if (fonts.includes(draft.fontId)) {
      root.dataset.font = draft.fontId;
    }
    if (layouts.includes(draft.layoutId)) {
      root.dataset.layout = draft.layoutId;
    }

    const size = Number(draft.fontSize);
    if (Number.isFinite(size)) {
      root.style.setProperty(
        '--display-size',
        `${Math.min(88, Math.max(32, size))}px`,
      );
    }

    const weight = Number(draft.fontWeight);
    if (weight === 400 || weight === 700) {
      root.style.setProperty('--display-weight', String(weight));
    }
  } catch {
    // Повреждённое или недоступное хранилище обработает storage.js.
  }
})();
