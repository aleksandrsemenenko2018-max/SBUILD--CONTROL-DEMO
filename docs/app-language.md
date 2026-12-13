# Мова інтерфейсу

Кабінет використовує українську за замовчуванням. Перемикач має зберігати лише
код мови `uk`, `ru` або `en` у браузері. Формати грошей, часовий пояс і
налаштування компанії залишаються в наявних модулях.

```html
<label>
  <span data-i18n="language.label">Мова інтерфейсу</span>
  <select data-app-language>
    <option value="uk" lang="uk">Українська</option>
    <option value="ru" lang="ru">Русский</option>
    <option value="en" lang="en">English</option>
  </select>
</label>
```

Розмістіть перемикач там, де він доступний до й після входу. Підключіть
`mountAppLanguage()` один раз після створення DOM. Можна оголосити кілька
перемикачів на сторінці, вони синхронізуються. `appLanguageOptions` містить
коди й самоназви для створення параметрів із JavaScript.

Ставте `data-i18n` на текстові елементи без дочірніх елементів. Для
кнопок із піктограмою ставте маркер на вкладений текстовий `span`.
`data-i18n-label`, `data-i18n-title` і `data-i18n-placeholder` змінюють
відповідні атрибути. `appLanguageKeys` містить повний перелік ключів.

| Частина інтерфейсу | Маркери |
| --- | --- |
| Заголовок документа й підзаголовок бренду | `app.title`, `app.tagline` |
| Нижня навігація | `nav.home`, `nav.projects`, `nav.add`, `nav.reports`, `nav.menu`, `nav.logout` |
| Додаткові розділи | `nav.more`, `nav.closeMenu`, `nav.staff`, `nav.teamAccess`, `nav.drawings`, `nav.projectDocuments`, `nav.endSession` |
| Кнопки у верхній панелі | `nav.notifications`, `nav.myProfile` через атрибути |
| Панель керування | `dashboard.title`, `dashboard.director`, `dashboard.manageProjects`, `dashboard.workDone`, `dashboard.inventory`, `dashboard.expenses`, `dashboard.requests`, `dashboard.myProjects`, `dashboard.allProjects`. Назви плиток можуть повторно використати ключі `nav.*`. |
| Вхід | `auth.heading`, `auth.loginHint`, `auth.login`, `auth.email`, `auth.password`, `auth.createWorker` |
| Реєстрація | `auth.signupTitle`, `auth.verificationMethod`, `auth.email`, `auth.phoneMethod`, `auth.newPassword`, `auth.phoneLabel`, `auth.phoneHint`, `auth.signup`, `auth.requestCode`, `auth.resendEmail`, `auth.backToLogin` |
| Підтвердження телефону | `auth.confirmPhone`, `auth.smsCode`, `auth.verifyPhone` |
| Динамічний стан | `dashboard.greeting`, `dashboard.pendingReports`, `account.identity`, `account.role.*`, `account.pending`, `account.active`, `account.inactive`, `status.*`, повідомлення `auth.*` |

```js
import { mountAppLanguage } from './modules/app-language.js';

const i18n = mountAppLanguage();
i18n.setText(document.getElementById('status'), 'status.connecting');
i18n.setText(document.getElementById('signupSubmit'), phone ? 'auth.requestCode' : 'auth.signup');
i18n.setText(document.getElementById('identity'), 'account.identity', t => ({
  name: profile.full_name,
  role: t('account.role.' + profile.role) ?? t('account.user'),
}));
```

Для скидання статусу чи довільного повідомлення використовуйте
`i18n.setPlainText(element, text)`. Воно прибирає попередній ключ, щоб
перемикання мови не повернуло застарілий статус. Після додавання динамічної
розмітки викликайте `i18n.render()` або встановлюйте ключі через
`i18n.setText()`. Дані профілю та значення форм не потрапляють до
налаштувань мови.

Модуль охоплює основну навігацію, вхід, реєстрацію і стани профілю.
Операційні модулі, клієнтські звіти, експорти, PWA-маніфест, Telegram,
зовнішні повідомлення й окремі HTML-сторінки потребують власних перекладів.
