# Genius

Чат с GPT, вращающимися 3D-формулами, картинками и мини-приложениями. Работает на Netlify, GPT подключён через Netlify AI Gateway.

- `public/` — страница
- `netlify/functions/` — вход по коду, чат, создание картинок и приложений
- `desktop/` — приложение для Mac и Windows (Electron, открывает сайт в своём окне)
- `android/` — приложение для Android, собирается в APK

Нужна переменная окружения `ACCESS_CODE` в настройках Netlify: без неё войти нельзя. Сам код в репозиторий не добавляйте.

Скачать для Mac, Windows и Android: https://genius-sqrt-chat.netlify.app/download
