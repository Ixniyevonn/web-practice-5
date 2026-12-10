import {
  LAYOUTS,
  displayValue,
  getFont,
  getLayout,
  getPalette,
} from './state.js';
import { commit, escapeHtml, initPage } from './ui.js';

const compositionList = document.getElementById('composition-list');
const posterContainer = document.getElementById('poster-preview');
const socialContainer = document.getElementById('social-preview');
const posterComposition = document.getElementById('poster-composition');
const socialComposition = document.getElementById('social-composition');
const previewSummary = document.getElementById('preview-summary');
const status = document.getElementById('layouts-status');
let cardsBuilt = false;

function buildCompositions(state) {
  if (!compositionList) return;

  compositionList.innerHTML = LAYOUTS.map(
    (layout) => `
      <label class="composition-card" data-composition="${layout.id}">
        <input
          class="composition-card__input"
          type="radio"
          name="layout"
          value="${layout.id}"
          ${layout.id === state.layoutId ? 'checked' : ''}
        />
        <span class="composition-card__head">
          <span class="composition-card__name">${escapeHtml(layout.name)}</span>
          <span class="composition-card__selected" data-selected hidden>✓ Выбрано</span>
        </span>
        <span class="composition-card__diagram" aria-hidden="true">
          <i></i><i></i><i></i>
        </span>
        <span class="composition-card__desc">${escapeHtml(layout.description)}</span>
      </label>
    `,
  ).join('');
}

function updateCompositionSelection(state) {
  if (!compositionList) return;

  for (const card of compositionList.querySelectorAll('.composition-card')) {
    const input = card.querySelector('input[type="radio"]');
    const selected = input && input.value === state.layoutId;
    if (input) input.checked = selected;
    card.classList.toggle('is-selected', Boolean(selected));
    const badge = card.querySelector('[data-selected]');
    if (badge) badge.hidden = !selected;
  }
}

const observedContainers = new WeakSet();

function fitLayout(container) {
  if (!container || container.clientHeight === 0) return;

  const frame = container.querySelector('.poster__frame, .social__frame');
  if (!frame) return;

  container.style.setProperty('--layout-fit', '1');

  let scale = 1;
  let attempts = 0;
  const overflows = () => {
    if (
      frame.scrollHeight > frame.clientHeight + 1 ||
      container.scrollHeight > container.clientHeight + 1
    ) {
      return true;
    }

    const textElements = container.querySelectorAll(
      '.poster__title, .poster__slogan, .social__title, .social__slogan',
    );
    for (const element of textElements) {
      if (element.scrollHeight > element.clientHeight + 1) return true;
    }

    return false;
  };

  while (overflows() && scale > 0.35 && attempts < 20) {
    scale = Math.max(0.35, scale - 0.04);
    container.style.setProperty('--layout-fit', scale.toFixed(2));
    attempts += 1;
  }
}

function scheduleFit(container) {
  if (!container) return;

  fitLayout(container);

  if (typeof ResizeObserver !== 'undefined' && !observedContainers.has(container)) {
    observedContainers.add(container);
    const observer = new ResizeObserver(() => fitLayout(container));
    observer.observe(container);
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => fitLayout(container));
  }
}

/**
 * Рисует постер. Функция используется и на странице макетов,
 * и в итоговом брендбуке.
 */
export function renderPoster(container, state) {
  if (!container) return;

  const palette = getPalette(state.paletteId);
  const font = getFont(state.fontId);
  const name = displayValue(state.name, 'Название бренда');
  const slogan = displayValue(state.slogan, 'Слоган появится здесь');

  container.dataset.composition = state.layoutId;
  container.setAttribute(
    'aria-label',
    `Постер: ${name}. ${slogan}. Палитра «${palette.name}», шрифт ${font.name}.`,
  );

  container.innerHTML = `
    <div class="poster__frame">
      <div class="poster__top">
        <span class="poster__brand">Простор</span>
        <span class="poster__meta">Независимое издательство</span>
      </div>
      <div class="poster__main">
        <p class="poster__kicker">Новая книга</p>
        <h2 class="poster__title">${escapeHtml(name)}</h2>
        <p class="poster__slogan">${escapeHtml(slogan)}</p>
      </div>
      <div class="poster__bottom">
        <span>${escapeHtml(palette.name)}</span>
        <span>${escapeHtml(font.name)} · ${state.fontSize}px</span>
      </div>
      <span class="poster__shape" aria-hidden="true"></span>
    </div>
  `;

  scheduleFit(container);
}

/**
 * Рисует карточку для соцсетей. Контракт тот же, что у renderPoster.
 */
export function renderSocial(container, state) {
  if (!container) return;

  const palette = getPalette(state.paletteId);
  const font = getFont(state.fontId);
  const name = displayValue(state.name, 'Название бренда');
  const slogan = displayValue(state.slogan, 'Слоган появится здесь');

  container.dataset.composition = state.layoutId;
  container.setAttribute(
    'aria-label',
    `Карточка для соцсетей: ${name}. ${slogan}. Палитра «${palette.name}», шрифт ${font.name}.`,
  );

  container.innerHTML = `
    <div class="social__frame">
      <div class="social__top">
        <span class="social__mark">П</span>
        <span>Простор</span>
      </div>
      <div class="social__main">
        <p class="social__kicker">Независимое издательство</p>
        <h2 class="social__title">${escapeHtml(name)}</h2>
        <p class="social__slogan">${escapeHtml(slogan)}</p>
      </div>
      <div class="social__bottom">
        <span>${escapeHtml(palette.name)}</span>
        <span>${escapeHtml(font.name)}</span>
      </div>
      <span class="social__shape" aria-hidden="true"></span>
    </div>
  `;

  scheduleFit(container);
}

function render(state) {
  if (!cardsBuilt) {
    buildCompositions(state);
    cardsBuilt = true;
  }

  updateCompositionSelection(state);

  const layout = getLayout(state.layoutId);
  renderPoster(posterContainer, state);
  renderSocial(socialContainer, state);

  if (posterComposition) posterComposition.textContent = layout.name;
  if (socialComposition) socialComposition.textContent = layout.name;
  if (previewSummary) {
    previewSummary.textContent = `Композиция: ${layout.name}`;
  }
}

compositionList?.addEventListener('change', (event) => {
  const input = event.target.closest('input[name="layout"]');
  if (!input) return;

  commit({ layoutId: input.value });
  const layout = getLayout(input.value);
  if (status) status.textContent = `Выбрана композиция «${layout.name}».`;
});

initPage(render);
