import {
  PALETTES,
  displayValue,
  getPalette,
} from './state.js';
import {
  commit,
  contrastLabel,
  contrastRatio,
  escapeHtml,
  formatContrast,
  initPage,
} from './ui.js';

const list = document.getElementById('palette-list');
const status = document.getElementById('color-status');
let cardsBuilt = false;

function buildCards(state) {
  if (!list) return;

  list.innerHTML = PALETTES.map((palette) => {
    const ratio = contrastRatio(palette.text, palette.bg);
    return `
      <label class="palette-card" data-palette="${palette.id}">
        <input
          class="palette-card__input"
          type="radio"
          name="palette"
          value="${palette.id}"
          ${palette.id === state.paletteId ? 'checked' : ''}
        />
        <span class="palette-card__head">
          <span class="palette-card__name">${escapeHtml(palette.name)}</span>
          <span class="palette-card__selected" data-selected>✓ Выбрано</span>
        </span>
        <span class="palette-card__swatches" aria-hidden="true">
          <span style="background: ${palette.bg}"></span>
          <span style="background: ${palette.text}"></span>
          <span style="background: ${palette.accent}"></span>
        </span>
        <span class="palette-card__desc">${escapeHtml(palette.description)}</span>
        <span class="palette-card__values">${palette.bg} · ${palette.text} · ${palette.accent}</span>
        <span class="palette-card__contrast">
          Текст / фон: ${formatContrast(ratio)} · ${contrastLabel(ratio)}
        </span>
      </label>
    `;
  }).join('');
}

function updateSelection(state) {
  if (!list) return;

  for (const card of list.querySelectorAll('.palette-card')) {
    const input = card.querySelector('input[type="radio"]');
    const selected = input && input.value === state.paletteId;
    if (input) input.checked = selected;
    card.classList.toggle('is-selected', Boolean(selected));
  }
}

function updatePreview(state) {
  const palette = getPalette(state.paletteId);
  const textRatio = contrastRatio(palette.text, palette.bg);
  const accentRatio = contrastRatio(palette.accentText, palette.accent);

  document.getElementById('color-preview-palette').textContent = palette.name;
  document.getElementById('color-preview-name').textContent = displayValue(
    state.name,
    'Название бренда',
  );
  document.getElementById('color-preview-slogan').textContent = displayValue(
    state.slogan,
    'Слоган появится здесь',
  );

  const textContrast = document.getElementById('color-contrast');
  textContrast.textContent = `${formatContrast(textRatio)} · ${contrastLabel(textRatio)}`;
  textContrast.dataset.level = contrastLabel(textRatio);

  const accentContrast = document.getElementById('color-accent-contrast');
  accentContrast.textContent = `${formatContrast(accentRatio)} · ${contrastLabel(accentRatio)}`;
  accentContrast.dataset.level = contrastLabel(accentRatio);
}

function render(state) {
  if (!cardsBuilt) {
    buildCards(state);
    cardsBuilt = true;
  }
  updateSelection(state);
  updatePreview(state);
}

list?.addEventListener('change', (event) => {
  const input = event.target.closest('input[name="palette"]');
  if (!input) return;

  commit({ paletteId: input.value });
  const palette = getPalette(input.value);
  if (status) status.textContent = `Выбрана палитра «${palette.name}».`;
});

const demoDialog = document.getElementById('color-demo-dialog');
const demoTitle = document.getElementById('color-demo-title');
const demoText = document.getElementById('color-demo-text');
const demoMessages = {
  buy: {
    title: 'Покупка в демо',
    text: 'Это учебный пример брендбука. Настоящая покупка, корзина и оплата не подключены — кнопка показывает только оформление акцента.',
  },
  details: {
    title: 'Демонстрационный переход',
    text: 'Это пример оформления кнопки и ссылки в выбранной палитре. Настоящая страница книги в демо не открывается.',
  },
};

for (const button of document.querySelectorAll('[data-demo-action]')) {
  button.addEventListener('click', () => {
    const message =
      demoMessages[button.dataset.demoAction] || demoMessages.details;
    if (demoTitle) demoTitle.textContent = message.title;
    if (demoText) demoText.textContent = message.text;

    if (demoDialog?.showModal) demoDialog.showModal();
    else demoDialog?.setAttribute('open', '');
  });
}

demoDialog?.addEventListener('click', (event) => {
  if (event.target === demoDialog) demoDialog.close();
});

initPage(render);
