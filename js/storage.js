/**
 * Безопасная работа с localStorage.
 *
 * Модуль не бросает исключения наружу: любая проблема возвращается
 * как объект { ok, status, message }, чтобы страница могла показать
 * понятное сообщение и продолжить работу без сохранения.
 */

export const STORAGE_KEY = 'brandbook-draft';
const TEST_KEY = `${STORAGE_KEY}-probe`;

const MESSAGES = {
  unavailable:
    'Сохранение недоступно в этом браузере. Можно продолжить работу, но после обновления страницы настройки не восстановятся.',
  corrupt:
    'Черновик в браузере повреждён. Показаны демонстрационные данные; новые изменения перезапишут его при сохранении.',
  error:
    'Не удалось сохранить черновик. Проверьте, не переполнено ли хранилище браузера, и попробуйте ещё раз.',
  quota:
    'В хранилище браузера не хватает места. Настройки не сохранены, но страница продолжает работать.',
};

/**
 * Возвращает localStorage только если он реально доступен для записи.
 * Проверка записью отсекает режим приватного окна и переполненное хранилище.
 */
function getStorage() {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return null;
    storage.setItem(TEST_KEY, '1');
    storage.removeItem(TEST_KEY);
    return storage;
  } catch {
    return null;
  }
}

export function isStorageAvailable() {
  return Boolean(getStorage());
}

/**
 * @param {object} fallback демонстрационное состояние
 * @returns {{ value: object, status: 'ok'|'empty'|'unavailable'|'corrupt', message: string }}
 */
export function loadDraft(fallback) {
  const storage = getStorage();
  if (!storage) {
    return { value: fallback, status: 'unavailable', message: MESSAGES.unavailable };
  }

  let raw = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { value: fallback, status: 'unavailable', message: MESSAGES.unavailable };
  }

  if (raw === null) {
    return { value: fallback, status: 'empty', message: '' };
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Черновик должен быть объектом');
    }
    return { value: parsed, status: 'ok', message: '' };
  } catch {
    // Повреждённый ключ не удаляем: сообщение будет видно на всех страницах,
    // пока пользователь не сохранит новые данные или не сбросит демо.
    return { value: fallback, status: 'corrupt', message: MESSAGES.corrupt };
  }
}

/**
 * @param {object} value состояние для сохранения
 * @returns {{ ok: boolean, status: 'ok'|'unavailable'|'error', message: string }}
 */
export function saveDraft(value) {
  const storage = getStorage();
  if (!storage) {
    return { ok: false, status: 'unavailable', message: MESSAGES.unavailable };
  }

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(value));
    return { ok: true, status: 'ok', message: '' };
  } catch (error) {
    const isQuota =
      error &&
      (error.name === 'QuotaExceededError' ||
        error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    return {
      ok: false,
      status: 'error',
      message: isQuota ? MESSAGES.quota : MESSAGES.error,
    };
  }
}

export function clearDraft() {
  const storage = getStorage();
  if (!storage) {
    return { ok: false, status: 'unavailable', message: MESSAGES.unavailable };
  }
  try {
    storage.removeItem(STORAGE_KEY);
    return { ok: true, status: 'ok', message: '' };
  } catch {
    return { ok: false, status: 'error', message: MESSAGES.error };
  }
}

export { MESSAGES };
