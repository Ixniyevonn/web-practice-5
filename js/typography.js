import {
  FONTS,
  displayValue,
  getFont,
} from './state.js';
import {
  commit,
  escapeHtml,
  getState as readState,
  initPage,
  syncInputValue,
} from './ui.js';

const fontList = document.getElementById('font-list');
const previewText = document.getElementById('preview-text');
const previewTextCount = document.getElementById('preview-text-count');
const fontSize = document.getElementById('font-size');
const fontSizeValue = document.getElementById('font-size-value');
const weightList = document.getElementById('weight-list');
const specimenText = document.getElementById('specimen-text');
const summaryFont = document.getElementById('type-summary-font');
const summarySize = document.getElementById('type-summary-size');
const summaryWeight = document.getElementById('type-summary-weight');
const status = document.getElementById('type-status');
let cardsBuilt = false;

function buildFontCards(state) {
  if (!fontList) return;

  fontList.innerHTML = FONTS.map(
    (font) => `
      <label class="font-card" data-font="${font.id}">
        <input
          class="font-card__input"
          type="radio"
          name="font"
          value="${font.id}"
          ${font.id === state.fontId ? 'checked' : ''}
        />
        <span class="font-card__head">
          <span class="font-card__name">${escapeHtml(font.name)}</span>
          <span class="font-card__selected" data-selected hidden>✓ Выбрано</span>
        </span>
        <span class="font-card__sample" style="font-family: ${font.stack}">
          Аа Бб Вв
        </span>
        <span class="font-card__desc">${escapeHtml(font.description)}</span>
        <span class="font-card__weights">Начертания: ${font.weights.join(' · ')}</span>
      </label>
    `,
  ).join('');
}

function updateFontSelection(state) {
  if (!fontList) return;

  for (const card of fontList.querySelectorAll('.font-card')) {
    const input = card.querySelector('input[type="radio"]');
    const selected = input && input.value === state.fontId;
    if (input) input.checked = selected;
    card.classList.toggle('is-selected', Boolean(selected));
    const badge = card.querySelector('[data-selected]');
    if (badge) badge.hidden = !selected;
  }
}

function updateCounter() {
  if (!previewText || !previewTextCount) return;
  previewTextCount.textContent = `${previewText.value.length} / ${previewText.maxLength}`;
}

function updateWeightSelection(state) {
  if (!weightList) return;
  for (const input of weightList.querySelectorAll('input[name="fontWeight"]')) {
    input.checked = Number(input.value) === state.fontWeight;
  }
}

function render(state) {
  if (!cardsBuilt) {
    buildFontCards(state);
    cardsBuilt = true;
  }

  updateFontSelection(state);
  syncInputValue(previewText, state.previewText);
  updateCounter();

  if (fontSize) {
    fontSize.value = String(state.fontSize);
    if (fontSizeValue) fontSizeValue.textContent = `${state.fontSize} px`;
  }

  updateWeightSelection(state);

  const font = getFont(state.fontId);
  if (specimenText) {
    specimenText.textContent = displayValue(
      state.previewText,
      'Введите текст для пробы шрифта',
    );
  }
  if (summaryFont) summaryFont.textContent = font.name;
  if (summarySize) summarySize.textContent = `${state.fontSize} px`;
  if (summaryWeight) summaryWeight.textContent = String(state.fontWeight);
}

fontList?.addEventListener('change', (event) => {
  const input = event.target.closest('input[name="font"]');
  if (!input) return;
  commit({ fontId: input.value });
  const font = getFont(input.value);
  if (status) status.textContent = `Выбран шрифт ${font.name}.`;
});

previewText?.addEventListener('input', () => {
  commit({ previewText: previewText.value });
  updateCounter();
});

fontSize?.addEventListener('input', () => {
  commit({ fontSize: Number(fontSize.value) });
});

weightList?.addEventListener('change', (event) => {
  const input = event.target.closest('input[name="fontWeight"]');
  if (!input) return;
  commit({ fontWeight: Number(input.value) });
  if (status) {
    status.textContent = `Выбрана насыщенность ${input.value}.`;
  }
});

document.addEventListener('brandbook:reset', () => {
  const state = readState();
  if (previewText) previewText.value = state.previewText;
  if (fontSize) fontSize.value = String(state.fontSize);
  updateCounter();
  updateWeightSelection(state);
});

initPage(render);
