import {
  FIELD_LABELS,
  displayValue,
  getEmptyRequiredFields,
  getFont,
  getLayout,
  getPalette,
} from './state.js';
import {
  contrastLabel,
  contrastRatio,
  escapeHtml,
  formatContrast,
  getState as readState,
  initPage,
} from './ui.js';
import { renderPoster, renderSocial } from './layouts.js';

const poster = document.getElementById('bb-poster');
const social = document.getElementById('bb-social');
const warning = document.getElementById('bb-warning');
const dateElement = document.getElementById('bb-date');

function renderSwatches(palette) {
  const container = document.getElementById('bb-palette-swatches');
  if (!container) return;

  const swatches = [
    ['Фон', palette.bg],
    ['Текст', palette.text],
    ['Акцент', palette.accent],
    ['Текст на акценте', palette.accentText],
  ];

  container.innerHTML = swatches
    .map(
      ([label, color]) => `
        <div class="bb-swatch">
          <span class="bb-swatch__color" style="background: ${color}" aria-hidden="true"></span>
          <span class="bb-swatch__label">${escapeHtml(label)}</span>
          <code>${escapeHtml(color)}</code>
        </div>
      `,
    )
    .join('');
}

function renderWarning(state) {
  if (!warning) return;

  const missing = getEmptyRequiredFields(state);
  if (missing.length === 0) {
    warning.hidden = true;
    warning.innerHTML = '';
    return;
  }

  warning.hidden = false;
  warning.innerHTML = `
    <strong>Бриф заполнен не полностью.</strong>
    Не хватает: ${missing
      .map(
        (field) =>
          `<a class="link" href="index.html#brand-${field}">${escapeHtml(
            FIELD_LABELS[field],
          )}</a>`,
      )
      .join(', ')}.
    В макетах временно показаны подсказки вместо пустых строк.
  `;
}

function render(state) {
  const palette = getPalette(state.paletteId);
  const font = getFont(state.fontId);
  const layout = getLayout(state.layoutId);
  const name = displayValue(state.name, 'Название бренда');
  const slogan = displayValue(state.slogan, 'Слоган появится здесь');
  const specimen = displayValue(
    state.previewText,
    displayValue(state.slogan, 'Читайте медленно. Возвращайтесь к хорошим историям.'),
  );

  document.getElementById('bb-cover-name').textContent = name;
  document.getElementById('bb-cover-slogan').textContent = slogan;
  document.getElementById('bb-name').textContent = name;
  document.getElementById('bb-slogan').textContent = slogan;
  document.getElementById('bb-audience').textContent = displayValue(
    state.audience,
    'Не заполнено',
  );
  document.getElementById('bb-goal').textContent = displayValue(
    state.goal,
    'Не заполнено',
  );
  document.getElementById('bb-character').textContent = displayValue(
    state.character,
    'Не заполнено',
  );

  document.getElementById('bb-palette-name').textContent = palette.name;
  const textContrast = contrastRatio(palette.text, palette.bg);
  const accentContrast = contrastRatio(palette.accentText, palette.accent);
  document.getElementById('bb-palette-contrast').textContent =
    `Текст / фон: ${formatContrast(textContrast)} (${contrastLabel(textContrast)}) · ` +
    `Текст на акценте: ${formatContrast(accentContrast)} (${contrastLabel(accentContrast)})`;
  renderSwatches(palette);

  document.getElementById('bb-font-name').textContent = font.name;
  document.getElementById('bb-font-meta').textContent =
    `${state.fontSize} px · насыщенность ${state.fontWeight} · ` +
    'основной текст — Golos Text';
  document.getElementById('bb-specimen').textContent = specimen;

  document.getElementById('bb-composition').textContent = layout.name;
  renderPoster(poster, state);
  renderSocial(social, state);

  renderWarning(state);

  document.title = `Брендбук «${name}»`;
}

if (dateElement) {
  const date = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  dateElement.textContent = `Учебная версия · ${date}`;
}

document.querySelector('[data-print]')?.addEventListener('click', () => {
  window.print();
});

window.addEventListener('beforeprint', () => {
  render(readState());
});

initPage(render);
