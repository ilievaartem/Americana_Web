export const basePath = '/english-assessment'

export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
const messages: Record<number, string> = {
  400: 'Дані не прийнято. Перевірте введене й спробуйте ще раз.',
  401: 'Доступ недійсний. Відкрийте посилання із запрошення ще раз.',
  404: 'Запис не знайдено.',
  409: 'Стан уже змінився. Оновіть сторінку.',
  410: 'Запрошення вже закрите.',
  413: 'Запис завеликий. Запишіть коротшу відповідь.',
  429: 'Забагато запитів. Зачекайте хвилину й повторіть.',
}

/** All secrets travel in headers or the body, never in the address. */
export async function request<T>(path: string, options: { method?: string; body?: object; headers?: Record<string, string> } = {}): Promise<T> {
  const method = options.method ?? (options.body ? 'POST' : 'GET')
  let response: Response
  try {
    response = await fetch(basePath + '/api/' + path + '/', {
      method, cache: 'no-store', headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
      body: method === 'GET' ? undefined : JSON.stringify(options.body ?? {}),
    })
  } catch { throw new RequestError('Немає з’єднання. Перевірте інтернет і спробуйте ще раз.', 0) }
  if (!response.ok) throw new RequestError(messages[response.status] ?? 'Сервіс тимчасово недоступний. Спробуйте ще раз.', response.status)
  return response.status === 204 ? undefined as T : response.json()
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Не вдалося виконати дію.'
