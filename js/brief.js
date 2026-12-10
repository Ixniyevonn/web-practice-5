import {
  FIELD_LABELS,
  REQUIRED_FIELDS,
  displayValue,
  getFont,
  getPalette,
} from './state.js';
import {
  commit,
  getState as readState,
  initPage,
  showToast,
  syncInputValue,
} from './ui.js';

const fields = {
  name: document.getElementById('brand-name'),
  slogan: document.getElementById('brand-slogan'),
  audience: document.getElementById('brand-audience'),
  goal: document.getElementById('brand-goal'),
  character: document.getElementById('brand-character'),
};

const counters = {
  name: document.getElementById('brand-name-count'),
  slogan: document.getElementById('brand-slogan-count'),
};

const status = document.getElementById('brief-status');
const form = document.getElementById('brief-form');

function updateCounter(field) {
  const counter = counters[field];
  const input = fields[field];
  if (!counter || !input) return;
  counter.textContent = `${input.value.length} / ${input.maxLength}`;
}

function updateCounters() {
  updateCounter('name');
  updateCounter('slogan');
}

function validateField(field) {
  const input = fields[field];
  if (!input) return true;

  const error = document.getElementById(`${input.id}-error`);
  const value = input.value.trim();
  const empty = value.length === 0;

  if (input.required && empty) {
    input.setAttribute('aria-invalid', 'true');
    if (error) error.textContent = `Заполните поле «${FIELD_LABELS[field]}».`;
    return false;
  }

  input.removeAttribute('aria-invalid');
  if (error) error.textContent = '';
  return true;
}

function validateAll() {
  const results = REQUIRED_FIELDS.map((field) => validateField(field));
  return results.every(Boolean);
}

function clearValidation() {
  for (const field of REQUIRED_FIELDS) {
    const input = fields[field];
    if (!input) continue;
    input.removeAttribute('aria-invalid');
    const error = document.getElementById(`${input.id}-error`);
    if (error) error.textContent = '';
  }
}

function renderPreview(state) {
  const palette = getPalette(state.paletteId);
  const font = getFont(state.fontId);

  document.getElementById('hero-name').textContent = displayValue(
    state.name,
    'Название бренда',
  );
  document.getElementById('hero-slogan').textContent = displayValue(
    state.slogan,
    'Слоган появится здесь',
  );
  document.getElementById('preview-name').textContent = displayValue(
    state.name,
    'Название бренда',
  );
  document.getElementById('preview-slogan').textContent = displayValue(
    state.slogan,
    'Слоган появится здесь',
  );
  document.getElementById('preview-palette').textContent = palette.name;
  document.getElementById('preview-font').textContent = font.name;
  document.getElementById('preview-character').textContent = displayValue(
    state.character,
    'характер не задан',
  );

  const chips = {
    bg: palette.bg,
    text: palette.text,
    accent: palette.accent,
  };
  for (const [name, color] of Object.entries(chips)) {
    const chip = document.querySelector(`[data-chip="${name}"]`);
    if (chip) chip.style.background = color;
  }
}

function render(state) {
  for (const [field, input] of Object.entries(fields)) {
    syncInputValue(input, state[field]);
  }
  updateCounters();
  renderPreview(state);
}

for (const [field, input] of Object.entries(fields)) {
  if (!input) continue;

  input.addEventListener('input', () => {
    commit({ [field]: input.value });
    validateField(field);
    updateCounter(field);
  });

  input.addEventListener('blur', () => {
    validateField(field);
  });
}

form?.addEventListener('submit', (event) => {
  event.preventDefault();

  if (!validateAll()) {
    const firstInvalid = REQUIRED_FIELDS.map((field) => fields[field]).find(
      (input) => input && input.getAttribute('aria-invalid') === 'true',
    );
    firstInvalid?.focus();
    if (status) status.textContent = 'Проверьте обязательные поля брифа.';
    showToast('Заполните обязательные поля брифа.');
    return;
  }

  if (status) status.textContent = 'Бриф сохранён в этом браузере.';
  showToast('Бриф сохранён в этом браузере.');
});

document.addEventListener('brandbook:reset', () => {
  const state = readState();
  for (const [field, input] of Object.entries(fields)) {
    if (input) input.value = state[field];
  }
  clearValidation();
  updateCounters();
});

initPage(render);
