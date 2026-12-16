export const appLanguageOptions = Object.freeze([
  Object.freeze({ code: 'uk', name: 'Українська' }),
  Object.freeze({ code: 'ru', name: 'Русский' }),
  Object.freeze({ code: 'en', name: 'English' }),
]);
export const appLanguageStorageKey = 'sbuild:ui-language:v1';

const translations = Object.freeze({
  'weeklyPayroll.section': ["Тижневі нарахування · виплати","Недельные начисления · выплаты","Weekly earnings and payments"],
  'weeklyPayroll.week': ["Тиждень від","Неделя с","Week starting"],
  'weeklyPayroll.project': ["Об'єкт","Объект","Project"],
  'weeklyPayroll.calculate': ["Розрахувати","Рассчитать","Calculate"],
  'weeklyPayroll.region': ["Таблиця тижневих нарахувань","Таблица недельных начислений","Weekly earnings table"],
  'weeklyPayroll.noProjects': ["Немає доступних об’єктів.","Нет доступных объектов.","No accessible projects."],
  'weeklyPayroll.monday': ["Оберіть понеділок як початок тижня.","Выберите понедельник как начало недели.","Choose a Monday as the start of the week."],
  'weeklyPayroll.loading': ["Завантаження…","Загрузка…","Loading…"],
  'weeklyPayroll.worker': ["Працівник","Работник","Worker"],
  'weeklyPayroll.approved': ["Затверджені роботи","Утверждённые работы","Approved reports"],
  'weeklyPayroll.earned': ["Нараховано","Начислено","Earned"],
  'weeklyPayroll.paid': ["Виплачено","Выплачено","Paid"],
  'weeklyPayroll.state': ["Стан","Статус","Status"],
  'weeklyPayroll.action': ["Дія","Действие","Action"],
  'weeklyPayroll.paidOn': ["Виплачено {date}","Выплачено {date}","Paid {date}"],
  'weeklyPayroll.supplement': ["Доплата {message}","Доплата {message}","Additional payment {message}"],
  'weeklyPayroll.unpaid': ["Не виплачено","Не выплачено","Unpaid"],
  'weeklyPayroll.missingRate': ["Є роботи без погодженої розцінки","Есть работы без согласованной расценки","Some work has no approved rate"],
  'weeklyPayroll.record': ["Позначити фактичну виплату","Отметить фактическую выплату","Record actual payment"],
  'weeklyPayroll.stored': ["Виплату зафіксовано.","Выплата зафиксирована.","Payment recorded."],
  'weeklyPayroll.saveError': ["Не вдалося зафіксувати виплату.","Не удалось зафиксировать выплату.","Could not record the payment."],
  'weeklyPayroll.noRows': ["За цей тиждень нарахувань немає.","За эту неделю начислений нет.","No earnings for this week."],
  'weeklyPayroll.loadError': ["Не вдалося завантажити нарахування.","Не удалось загрузить начисления.","Could not load the earnings."],
  'serviceVisits.section': ["Сервісні об’єкти та виїзди","Сервисные объекты и выезды","Service projects and visits"],
  'serviceVisits.filter': ["Категорія об’єктів","Категория объектов","Project category"],
  'serviceVisits.service': ["Сервісні","Сервисные","Service projects"],
  'serviceVisits.all': ["Усі доступні","Все доступные","All accessible projects"],
  'serviceVisits.project': ["Сервісний об’єкт","Сервисный объект","Service project"],
  'serviceVisits.enable': ["Увімкнути сервісне обслуговування","Включить сервисное обслуживание","Enable service mode"],
  'serviceVisits.reason': ["Причина виїзду","Причина выезда","Reason for visit"],
  'serviceVisits.specialist': ["Спеціаліст","Специалист","Specialist"],
  'serviceVisits.date': ["Дата виїзду","Дата выезда","Visit date"],
  'serviceVisits.schedule': ["Запланувати виїзд","Запланировать выезд","Schedule visit"],
  'serviceVisits.loading': ["Завантаження…","Загрузка…","Loading…"],
  'serviceVisits.projectsUnavailable': ["Сервісні об’єкти недоступні.","Сервисные объекты недоступны.","Service projects are unavailable."],
  'serviceVisits.none': ["Немає доступних сервісних об’єктів.","Нет доступных сервисных объектов.","No accessible service projects."],
  'serviceVisits.notEnabled': ["Для цього об’єкта сервісне обслуговування ще не ввімкнено.","Для этого объекта сервисное обслуживание ещё не включено.","Service mode is not enabled for this project."],
  'serviceVisits.loadVisits': ["Не вдалося завантажити сервісні виїзди.","Не удалось загрузить сервисные выезды.","Could not load the service visits."],
  'serviceVisits.chooseSpecialist': ["Оберіть спеціаліста","Выберите специалиста","Choose a specialist"],
  'serviceVisits.scheduled': ["Заплановано","Запланировано","Scheduled"],
  'serviceVisits.completed': ["Виконано","Выполнено","Completed"],
  'serviceVisits.cancelled': ["Скасовано","Отменено","Cancelled"],
  'serviceVisits.markCompleted': ["Позначити виконаним","Отметить выполненным","Mark completed"],
  'serviceVisits.cancelVisit': ["Скасувати виїзд","Отменить выезд","Cancel visit"],
  'serviceVisits.empty': ["На цьому об’єкті виїздів ще немає.","На этом объекте выездов ещё нет.","This project has no visits yet."],
  'serviceVisits.loadProjects': ["Не вдалося завантажити сервісні об’єкти.","Не удалось загрузить сервисные объекты.","Could not load the service projects."],
  'serviceVisits.writeFailure': ["Не вдалося зберегти сервісну операцію. Спробуйте ще раз.","Не удалось сохранить сервисную операцию. Попробуйте ещё раз.","Could not save the service change. Try again."],
  'serviceVisits.interrupted': ["Зв’язок перервано. Повторіть операцію.","Связь прервана. Повторите операцию.","Connection interrupted. Try the operation again."],
  'serviceVisits.tag': ["{name} · Сервіс","{name} · Сервис","{name} · Service"],
  'zoneHierarchy.section': ["Поверхи, приміщення та сегменти","Этажи, помещения и сегменты","Floors, rooms and segments"],
  'zoneHierarchy.project': ["Об’єкт","Объект","Project"],
  'zoneHierarchy.reload': ["Оновити структуру","Обновить структуру","Refresh structure"],
  'zoneHierarchy.level': ["Рівень","Уровень","Level"],
  'zoneHierarchy.floor': ["Поверх","Этаж","Floor"],
  'zoneHierarchy.room': ["Приміщення","Помещение","Room"],
  'zoneHierarchy.segment': ["Сегмент","Сегмент","Segment"],
  'zoneHierarchy.subsegment': ["Підділянка","Подучасток","Subsegment"],
  'zoneHierarchy.parent': ["Батьківська зона","Родительская зона","Parent zone"],
  'zoneHierarchy.name': ["Назва","Название","Name"],
  'zoneHierarchy.code': ["Код зони","Код зоны","Zone code"],
  'zoneHierarchy.add': ["Додати зону","Добавить зону","Add zone"],
  'zoneHierarchy.cancel': ["Скасувати редагування","Отменить редактирование","Cancel editing"],
  'zoneHierarchy.chooseParent': ["Оберіть батьківську зону","Выберите родительскую зону","Choose a parent zone"],
  'zoneHierarchy.chooseSubsegment': ["Оберіть код підділянки","Выберите код подучастка","Choose a subsegment code"],
  'zoneHierarchy.chooseSegment': ["Оберіть сегмент A–G","Выберите сегмент A–G","Choose a segment A–G"],
  'zoneHierarchy.saveName': ["Зберегти назву","Сохранить название","Save name"],
  'zoneHierarchy.rename': ["Перейменувати {name}","Переименовать {name}","Rename {name}"],
  'zoneHierarchy.legacy': ["Існуючі зони без типу","Существующие зоны без типа","Existing zones without a type"],
  'zoneHierarchy.noProjects': ["Немає доступних об’єктів.","Нет доступных объектов.","No accessible projects."],
  'zoneHierarchy.loading': ["Завантаження…","Загрузка…","Loading…"],
  'zoneHierarchy.loadError': ["Структура об’єкта недоступна: {message}","Структура объекта недоступна: {message}","Project structure is unavailable: {message}"],
  'zoneHierarchy.noZones': ["Об’єкт не має зон.","У объекта нет зон.","This project has no zones."],
  'zoneHierarchy.unavailable': ["Не вдалося завантажити структуру об’єкта.","Не удалось загрузить структуру объекта.","Could not load the project structure."],
  'zoneHierarchy.enterName': ["Введіть назву зони.","Введите название зоны.","Enter a zone name."],
  'zoneHierarchy.cannotSave': ["Зона недоступна для збереження.","Зона недоступна для сохранения.","The zone is not available to save."],
  'zoneHierarchy.saved': ["Зону збережено.","Зона сохранена.","Zone saved."],
  'zoneHierarchy.saveError': ["Не вдалося зберегти зону.","Не удалось сохранить зону.","Could not save the zone."],
  'materialForms.section': ["Матеріали, закупівлі, склад, витрати","Материалы, закупки, склад, расходы","Materials, purchasing, stock and expenses"],
  'materialForms.project': ["Об'єкт","Объект","Project"],
  'materialForms.zone': ["Зона","Зона","Zone"],
  'materialForms.requestHeading': ["Заявка на матеріал","Заявка на материал","Material request"],
  'materialForms.moveHeading': ["Рух матеріалів","Движение материалов","Stock movement"],
  'materialForms.material': ["Матеріал","Материал","Material"],
  'materialForms.work': ["Вид робіт","Вид работ","Work type"],
  'materialForms.unit': ["Одиниця","Единица","Unit"],
  'materialForms.quantity': ["Кількість","Количество","Quantity"],
  'materialForms.send': ["Надіслати заявку","Отправить заявку","Send request"],
  'materialForms.kind': ["Тип руху","Вид движения","Movement type"],
  'materialForms.receive': ["Прихід / закупівля","Поступление / закупка","Receipt / purchase"],
  'materialForms.issue': ["Видача","Выдача","Issue from stock"],
  'materialForms.writeoff': ["Списання","Списание","Write-off"],
  'materialForms.transfer': ["Переміщення","Перемещение","Transfer"],
  'materialForms.cost': ["Ціна закупівлі за одиницю","Закупочная цена за единицу","Purchase price per unit"],
  'materialForms.retail': ["Ціна замовнику за одиницю","Цена заказчику за единицу","Customer price per unit"],
  'materialForms.destination': ["Куди перемістити","Куда переместить","Destination project"],
  'materialForms.request': ["Заявка","Заявка","Request"],
  'materialForms.noRequest': ["Без заявки","Без заявки","No request"],
  'materialForms.receipt': ["Номер чека або посилання","Номер чека или ссылка","Receipt number or link"],
  'materialForms.receiptFile': ["Фото чека / PDF","Фото чека / PDF","Receipt photo / PDF"],
  'materialForms.save': ["Записати рух","Записать движение","Record movement"],
  'materialForms.chooseZone': ["Оберіть зону","Выберите зону","Choose a zone"],
  'materialForms.requestCreated': ["Заявку створено","Заявка создана","Request created"],
  'materialForms.chooseDestination': ["Оберіть об'єкт призначення","Выберите объект назначения","Choose a destination project"],
  'materialForms.receiptReceiptOnly': ["Додавайте чек лише до приходу або закупівлі","Добавляйте чек только к поступлению или закупке","Attach a receipt only to a receipt or purchase"],
  'materialForms.receiptSize': ["Чек має бути до 10 МБ","Чек должен быть не более 10 МБ","Receipt must be no larger than 10 MB"],
  'materialForms.apiMissing': ["Оновлення складського API ще не встановлено.","Обновление складского API ещё не установлено.","The stock API update is not installed yet."],
  'materialForms.moveSaved': ["Рух збережено","Движение сохранено","Movement saved"],
  'materialForms.destinationEmpty': ["Інший об'єкт","Другой объект","Another project"],
  'operations.section': ["Завдання, проблеми та відвідуваність","Задачи, проблемы и посещаемость","Tasks, issues and attendance"],
  'operations.project': ["Об'єкт","Объект","Project"],
  'operations.createHeading': ["Повідомити про проблему / питання","Сообщить о проблеме / вопросе","Report an issue or question"],
  'operations.title': ["Коротка назва проблеми","Краткое название проблемы","Short issue title"],
  'operations.description': ["Опис, що потрібно вирішити","Описание того, что нужно решить","Describe what needs to be resolved"],
  'operations.category': ["Категорія","Категория","Category"],
  'operations.category.problem': ["Проблема","Проблема","Issue"],
  'operations.category.design': ["Питання до проєктувальника","Вопрос проектировщику","Question for the designer"],
  'operations.category.quality': ["Якість","Качество","Quality"],
  'operations.category.safety': ["Безпека","Безопасность","Safety"],
  'operations.category.other': ["Інше","Другое","Other"],
  'operations.priority': ["Пріоритет","Приоритет","Priority"],
  'operations.priority.normal': ["Звичайний","Обычный","Normal"],
  'operations.priority.high': ["Високий","Высокий","High"],
  'operations.priority.urgent': ["Терміновий","Срочный","Urgent"],
  'operations.priority.low': ["Низький","Низкий","Low"],
  'operations.submit': ["Створити питання","Создать вопрос","Create issue"],
  'operations.listHeading': ["Відкриті та виконані питання","Открытые и выполненные вопросы","Open and completed issues"],
  'operations.attendance': ["Відкрити табель відвідуваності","Открыть табель посещаемости","Open attendance log"],
  'operations.reload': ["Оновити","Обновить","Refresh"],
  'operations.unavailable': ["Немає доступних об’єктів.","Нет доступных объектов.","No accessible projects."],
  'operations.loading': ["Завантаження питань…","Загрузка вопросов…","Loading issues…"],
  'operations.empty': ["Питань поки немає","Вопросов пока нет","No issues yet"],
  'operations.created': ["Питання створено","Вопрос создан","Issue created"],
  'operations.updated': ["Питання оновлено","Вопрос обновлён","Issue updated"],
  'operations.assignee': ["Відповідальний","Ответственный","Assignee"],
  'operations.state': ["Стан","Статус","Status"],
  'operations.unassigned': ["Не призначено","Не назначен","Unassigned"],
  'operations.assigned': ["Призначено","Назначен","Assigned"],
  'operations.state.open': ["Відкрито","Открыто","Open"],
  'operations.state.assigned': ["Призначено","Назначено","Assigned"],
  'operations.state.in_progress': ["У роботі","В работе","In progress"],
  'operations.state.resolved': ["Вирішено","Решено","Resolved"],
  'operations.state.closed': ["Закрито","Закрыто","Closed"],
  'operations.unknown': ["Невідомо","Неизвестно","Unknown"],
  'workPhotos.section': ["Фотофіксація робіт · приховані роботи · звіт замовнику","Фотофиксация работ · скрытые работы · отчёт заказчику","Work photos · concealed work · customer report"],
  'workPhotos.project': ["Об'єкт","Объект","Project"],
  'workPhotos.report': ["Звіт про виконану роботу","Отчёт о выполненной работе","Work report"],
  'workPhotos.stage': ["Етап","Этап","Stage"],
  'workPhotos.before': ["До початку","До начала","Before work"],
  'workPhotos.during': ["У процесі","В процессе","During work"],
  'workPhotos.after': ["Після завершення","После завершения","After work"],
  'workPhotos.beforeClose': ["Прихована робота перед закриттям","Скрытая работа до закрытия","Concealed work before closure"],
  'workPhotos.file': ["Фото","Фото","Photo"],
  'workPhotos.subject': ["Що зафіксовано","Что зафиксировано","What does the photo show?"],
  'workPhotos.general': ["Загальний кадр","Общий кадр","General view"],
  'workPhotos.wiring': ["Електропроводка","Электропроводка","Electrical wiring"],
  'workPhotos.plumbing': ["Сантехнічні комунікації","Сантехнические коммуникации","Plumbing"],
  'workPhotos.waterproofing': ["Гідроізоляція","Гидроизоляция","Waterproofing"],
  'workPhotos.note': ["Коментар до фото","Комментарий к фото","Photo note"],
  'workPhotos.upload': ["Додати фото","Добавить фото","Add photo"],
  'workPhotos.rules': ["Вимоги до фотозвіту","Требования к фотоотчёту","Photo report requirements"],
  'workPhotos.needBefore': ["Фото «до» обов'язкове","Фото «до» обязательно","Before-work photo required"],
  'workPhotos.needDuring': ["Фото «у процесі» обов'язкове","Фото «в процессе» обязательно","Progress photo required"],
  'workPhotos.needAfter': ["Фото «після» обов'язкове","Фото «после» обязательно","After-work photo required"],
  'workPhotos.needHidden': ["Приховані роботи — фото перед закриттям","Скрытые работы: фото до закрытия","Concealed work: photo before closure"],
  'workPhotos.needRecheck': ["Повторне фото наступного спеціаліста","Повторное фото следующего специалиста","Follow-up photo by the next specialist"],
  'workPhotos.saveRules': ["Зберегти вимоги","Сохранить требования","Save requirements"],
  'estimateReview.columns.approve': ["Погоджено","Согласовано","Approved"],
  'estimateReview.columns.item': ["Позиція","Позиция","Item"],
  'estimateReview.columns.quantity': ["Обсяг","Объём","Quantity"],
  'estimateReview.columns.unit': ["Одиниця","Единица","Unit"],
  'estimateReview.columns.worker': ["Виконавець","Исполнитель","Worker"],
  'estimateReview.columns.customer': ["Замовник","Заказчик","Customer"],
  'estimateReview.columns.type': ["Тип","Тип","Type"],
  'estimateReview.columns.source': ["Джерело","Источник","Source"],
  'estimateReview.columns.room': ["Приміщення з PDF","Помещение из PDF","Room from PDF"],
  'estimateReview.tableRegion': ['Таблиця перевірки кошторису', 'Таблица проверки сметы', 'Estimate review table'],
  'serviceVisitRates.uahGuide': [
    'Стартові орієнтири за виїзд: працівник 250–300 грн, клієнт 400–500 грн. Це не ліміти або автоматичні нарахування; вкажіть власні суми.',
    'Стартовые ориентиры за выезд: работник 250–300 грн, клиент 400–500 грн. Это не лимиты или автоматические начисления; укажите свои суммы.',
    'Reference prices per visit: worker UAH 250–300, customer UAH 400–500. These are not limits or automatic charges; enter your own amounts.',
  ],
  'approvalControl.title': ["Делегування остаточного погодження звітів","Делегирование окончательного согласования отчётов","Delegate final report approval"],
  'approvalControl.project': ["Об’єкт","Объект","Project"],
  'approvalControl.route': ["Маршрут погодження нових звітів","Маршрут согласования новых отчётов","Approval route for new reports"],
  'approvalControl.twoStage': ["Двоетапний: перша перевірка й остаточне погодження","Двухэтапный: первичная проверка и окончательное согласование","Two stages: initial review and final approval"],
  'approvalControl.direct': ["Прямий: остаточне погодження після подання","Прямой: окончательное согласование после подачи","Direct: final approval after submission"],
  'approvalControl.routeReason': ["Підстава зміни маршруту","Причина изменения маршрута","Reason for changing the route"],
  'approvalControl.save': ["Зберегти маршрут","Сохранить маршрут","Save approval route"],
  'approvalControl.delegate': ["Уповноважена особа","Уполномоченное лицо","Authorized person"],
  'approvalControl.starts': ["Початок за часом пристрою","Начало по времени устройства","Start in device time"],
  'approvalControl.ends': ["Закінчення за часом пристрою","Окончание по времени устройства","End in device time"],
  'approvalControl.reason': ["Підстава","Основание","Reason"],
  'approvalControl.grant': ["Надати повноваження","Предоставить полномочия","Grant approval authority"],
  'extraWork.title': ["Пропозиції додаткових робіт","Предложения дополнительных работ","Additional work proposals"],
  'extraWork.zone': ["Зона","Зона","Zone"],
  'extraWork.description': ["Опис додаткової роботи","Описание дополнительных работ","Description of additional work"],
  'extraWork.unit': ["Одиниця","Единица","Unit"],
  'extraWork.quantity': ["Обсяг","Объём","Quantity"],
  'extraWork.rate': ["Запропонована ставка працівника","Предложенная ставка работника","Proposed worker rate"],
  'extraWork.currency': ["Валюта ставки","Валюта ставки","Rate currency"],
  'extraWork.chooseCurrency': ["Оберіть валюту","Выберите валюту","Select a currency"],
  'extraWork.submit': ["Подати додаткову роботу","Подать дополнительные работы","Submit additional work"],
  'workerIssue.heading': ["Відкриті питання під час звіту","Открытые вопросы при заполнении отчёта","Open issues while drafting a report"],
  'customer.title': ["Кабінет замовника","Кабинет заказчика","Customer workspace"],
  'customer.project': ["Об’єкт","Объект","Project"],
  'customer.refresh': ["Оновити звіти","Обновить отчёты","Refresh reports"],
  'customer.requests': ["Мої заявки","Мои заявки","My requests"],
  'customer.subject': ["Тема","Тема","Subject"],
  'customer.body': ["Опис","Описание","Description"],
  'customer.submit': ["Подати заявку","Подать заявку","Submit request"],
  'customer.archive': ["Архів прихованих робіт","Архив скрытых работ","Concealed work archive"],
  'app.title': ['S-BUILD Control · Кабінет', 'S-BUILD Control · Кабинет', 'S-BUILD Control · Workspace'],
  'app.tagline': ['Управління будівництвом', 'Управление строительством', 'Construction management'],
  'language.label': ['Мова інтерфейсу', 'Язык интерфейса', 'Interface language'],
  'nav.back': ['Назад', 'Назад', 'Back'],
  'nav.home': ['Головна', 'Главная', 'Home'],
  'nav.projects': ['Об’єкти', 'Объекты', 'Projects'],
  'nav.reports': ['Звіти', 'Отчёты', 'Reports'],
  'nav.add': ['Додати', 'Добавить', 'Add'],
  'nav.menu': ['Меню', 'Меню', 'Menu'],
  'nav.closeMenu': ['Закрити меню', 'Закрыть меню', 'Close menu'],
  'nav.more': ['Додаткові розділи', 'Дополнительные разделы', 'More sections'],
  'nav.staff': ['Працівники', 'Сотрудники', 'Staff'],
  'nav.teamAccess': ['Команда та доступ', 'Команда и доступ', 'Team and access'],
  'nav.drawings': ['Креслення', 'Чертежи', 'Drawings'],
  'nav.projectDocuments': ['Документація об’єктів', 'Документация объектов', 'Project documents'],
  'nav.materials': ['Матеріали', 'Материалы', 'Materials'],
  'nav.finance': ['Фінанси', 'Финансы', 'Finance'],
  'nav.tasks': ['Завдання', 'Задания', 'Tasks'],
  'nav.logout': ['Вийти', 'Выйти', 'Sign out'],
  'nav.endSession': ['Завершити сеанс', 'Завершить сеанс', 'End session'],
  'nav.notifications': ['Сповіщення', 'Уведомления', 'Notifications'],
  'nav.myProfile': ['Мій профіль', 'Мой профиль', 'My profile'],
  'commercialDashboard.title': ['Кабінет комерційного директора', 'Кабинет коммерческого директора', 'Commercial director workspace'],
  'technicalDashboard.title': ['Кабінет технічного директора', 'Кабинет технического директора', 'Technical director workspace'],
  'technicalDashboard.quality': ['Контроль якості', 'Контроль качества', 'Quality control'],
  'technicalDashboard.projects': ['Доступні об’єкти', 'Доступные объекты', 'Accessible projects'],
  'technicalDashboard.empty': ['Немає доступних об’єктів', 'Нет доступных объектов', 'No accessible projects'],
  'dashboard.title': ['Панель керування', 'Панель управления', 'Dashboard'],
  'dashboard.director': ['Панель директора', 'Панель директора', 'Director dashboard'],
  'dashboard.greeting': ['Вітаємо, {name}!', 'Здравствуйте, {name}!', 'Welcome, {name}!'],
  'dashboard.manageProjects': ['Керування проєктами', 'Управление проектами', 'Project management'],
  'dashboard.workDone': ['Виконані роботи', 'Выполненные работы', 'Completed work'],
  'dashboard.inventory': ['Облік і залишки', 'Учёт и остатки', 'Inventory and stock'],
  'dashboard.expenses': ['Витрати та виплати', 'Расходы и выплаты', 'Expenses and payouts'],
  'dashboard.requests': ['Заявки та проблеми', 'Заявки и проблемы', 'Requests and issues'],
  'dashboard.myProjects': ['Мої об’єкти', 'Мои объекты', 'My projects'],
  'dashboard.allProjects': ['Усі об’єкти ›', 'Все объекты ›', 'All projects ›'],
  'dashboard.pendingReports': ['Звіти, що потребують погодження: {count}', 'Отчёты на согласовании: {count}', 'Reports awaiting approval: {count}'],
  'projectList.search': ['Пошук об’єктів', 'Поиск объектов', 'Search projects'],
  'projectList.searchPlaceholder': ['Назва або адреса', 'Название или адрес', 'Name or address'],
  'projectList.sort': ['Сортування об’єктів', 'Сортировка объектов', 'Sort projects'],
  'projectList.latest': ['Спочатку нові', 'Сначала новые', 'Newest first'],
  'projectList.nameAscending': ['Назва А–Я', 'Название А–Я', 'Name A–Z'],
  'projectList.nameDescending': ['Назва Я–А', 'Название Я–А', 'Name Z–A'],
  'projectList.filter': ['Стан об’єктів', 'Статус объектов', 'Project status'],
  'projectList.all': ['Усі', 'Все', 'All'],
  'projectList.activePlural': ['Активні', 'Активные', 'Active'],
  'projectList.completedPlural': ['Завершені', 'Завершённые', 'Completed'],
  'projectList.active': ['Активний', 'Активный', 'Active'],
  'projectList.completed': ['Завершений', 'Завершённый', 'Completed'],
  'projectList.unknown': ['Стан не вказано', 'Статус не указан', 'Status unspecified'],
  'projectList.empty': ['Немає об’єктів за вибраними умовами.', 'Нет объектов по выбранным условиям.', 'No projects match the selected filters.'],
  'projectList.noAddress': ['Адресу не вказано', 'Адрес не указан', 'Address unspecified'],
  'auth.heading': ['Вхід', 'Вход', 'Sign in'],
  'auth.loginHint': ['Увійдіть у вже створений обліковий запис. Першого директора створює адміністратор системи.',
    'Войдите в существующую учётную запись. Первого директора создаёт администратор системы.',
    'Sign in to an existing account. The system administrator creates the first director account.'],
  'auth.login': ['Увійти', 'Войти', 'Sign in'],
  'auth.email': ['Електронна пошта', 'Электронная почта', 'Email'],
  'auth.password': ['Пароль', 'Пароль', 'Password'],
  'auth.createWorker': ['Створити обліковий запис працівника', 'Создать учётную запись сотрудника', 'Create a worker account'],
  'auth.signupTitle': ['Реєстрація працівника', 'Регистрация сотрудника', 'Worker registration'],
  'auth.verificationMethod': ['Спосіб підтвердження', 'Способ подтверждения', 'Verification method'],
  'auth.phoneMethod': ['Номер телефону (SMS)', 'Номер телефона (SMS)', 'Phone number (SMS)'],
  'auth.newPassword': ['Новий пароль (щонайменше 6 символів)', 'Новый пароль (не менее 6 символов)', 'New password (at least 6 characters)'],
  'auth.phoneLabel': ['Номер телефону у форматі +380…', 'Номер телефона в формате +380…', 'Phone number in +380 format'],
  'auth.phoneHint': ['Для SMS-підтвердження потрібен підключений SMS-сервіс.',
    'Для подтверждения по SMS нужен подключённый SMS-сервис.', 'SMS verification requires an active SMS service.'],
  'auth.signup': ['Зареєструватися', 'Зарегистрироваться', 'Register'],
  'auth.requestCode': ['Отримати SMS-код', 'Получить SMS-код', 'Get SMS code'],
  'auth.resendEmail': ['Надіслати лист підтвердження повторно', 'Отправить письмо подтверждения повторно', 'Resend verification email'],
  'auth.backToLogin': ['Повернутися до входу', 'Вернуться ко входу', 'Back to sign in'],
  'auth.confirmPhone': ['Підтвердження номера', 'Подтверждение номера', 'Phone verification'],
  'auth.smsCode': ['Код із SMS', 'Код из SMS', 'SMS code'],
  'auth.verifyPhone': ['Підтвердити номер', 'Подтвердить номер', 'Verify phone number'],
  'auth.invited': ['Ви отримали запрошення S-BUILD. Увійдіть або зареєструйтеся, потім надішліть заявку на приєднання.',
    'Вы получили приглашение S-BUILD. Войдите или зарегистрируйтесь, затем отправьте заявку на присоединение.',
    'You received an S-BUILD invitation. Sign in or register, then submit your request to join.'],
  'auth.signupHint': ['Створіть новий обліковий запис. Не використовуйте пароль директора.',
    'Создайте новую учётную запись. Не используйте пароль директора.', 'Create a new account. Do not use the director’s password.'],
  'auth.emailRequired': ['Вкажіть електронну пошту.', 'Укажите электронную почту.', 'Enter your email address.'],
  'auth.emailPasswordRequired': ['Введіть електронну пошту і пароль щонайменше з 6 символів.',
    'Введите электронную почту и пароль не менее чем из 6 символов.', 'Enter your email address and a password with at least 6 characters.'],
  'auth.invalidCredentials': ['Невірний email або пароль. Якщо ви ще не реєструвалися, натисніть «Створити обліковий запис працівника».',
    'Неверная электронная почта или пароль. Если у вас нет учётной записи, создайте её.',
    'Incorrect email or password. Create an account if you do not already have one.'],
  'auth.emailResent': ['Запит на повторний лист надіслано. Перевірте вхідні та «Спам».',
    'Запрос на повторное письмо отправлен. Проверьте входящие и папку «Спам».', 'Email resend requested. Check your inbox and spam folder.'],
  'auth.checkEmail': ['Реєстрацію подано. Підтвердьте email через лист. Якщо лист не прийшов, натисніть «Надіслати повторно».',
    'Регистрация отправлена. Подтвердите электронную почту через письмо. Если письма нет, нажмите «Отправить повторно».',
    'Registration submitted. Verify your email using the message you received. If you did not receive it, choose Resend.'],
  'auth.accountCreated': ['Обліковий запис створено. Подайте заявку за запрошенням.',
    'Учётная запись создана. Подайте заявку по приглашению.', 'Account created. Use your invitation to submit a request to join.'],
  'auth.invalidPhone': ['Введіть номер у форматі +380XXXXXXXXX.', 'Введите номер в формате +380XXXXXXXXX.', 'Enter the number in +380XXXXXXXXX format.'],
  'auth.smsUnavailable': ['SMS-підтвердження наразі недоступне.', 'Подтверждение по SMS сейчас недоступно.', 'SMS verification is currently unavailable.'],
  'auth.smsSent': ['SMS-код відправлено. Введіть його нижче.', 'SMS-код отправлен. Введите его ниже.', 'SMS code sent. Enter it below.'],
  'auth.requestCodeFirst': ['Спочатку запитайте SMS-код для цього номера.',
    'Сначала запросите SMS-код для этого номера.', 'Request an SMS code for this number first.'],
  'auth.phoneVerified': ['Номер підтверджено. Тепер подайте заявку на підключення.',
    'Номер подтверждён. Теперь подайте заявку на подключение.', 'Phone verified. You can now submit a request to join.'],
  'account.user': ['Користувач', 'Пользователь', 'User'],
  'account.identity': ['{name} · {role}', '{name} · {role}', '{name} · {role}'],
  'account.active': ['Доступ активний', 'Доступ активен', 'Access active'],
  'account.pending': ['Обліковий запис очікує підтвердження адміністратором',
    'Учётная запись ожидает подтверждения администратором', 'Account awaiting administrator approval'],
  'account.inactive': ['Доступ вимкнено', 'Доступ отключён', 'Access disabled'],
  'account.role.owner': ['Власник', 'Владелец', 'Owner'],
  'account.role.director': ['Директор', 'Директор', 'Director'],
  'account.role.commercial_director': ['Комерційний директор', 'Коммерческий директор', 'Commercial director'],
  'account.role.technical_director': ['Технічний директор', 'Технический директор', 'Technical director'],
  'account.role.foreman': ['Виконроб', 'Прораб', 'Foreman'],
  'account.role.brigadier': ['Бригадир', 'Бригадир', 'Crew lead'],
  'account.role.worker': ['Працівник', 'Рабочий', 'Worker'],
  'account.role.accountant': ['Бухгалтер', 'Бухгалтер', 'Accountant'],
  'account.role.client': ['Замовник', 'Заказчик', 'Client'],
  'status.connecting': ['Підключення…', 'Подключение…', 'Connecting…'],
  'status.signedOut': ['Увійдіть для роботи', 'Войдите, чтобы начать работу', 'Sign in to continue'],
  'status.connected': ['Підключено до Supabase', 'Подключено к Supabase', 'Connected to Supabase'],
  'status.inviteReceived': ['Запрошення отримано. Введіть ім’я та натисніть «Надіслати заявку»',
    'Приглашение получено. Введите имя и нажмите «Отправить заявку».', 'Invitation received. Enter your name and submit your request.'],
  'status.loading': ['Завантаження…', 'Загрузка…', 'Loading…'],
  'status.error': ['Помилка: {message}', 'Ошибка: {message}', 'Error: {message}'],
  'companyLedger.title': ['Проведені операції компанії', 'Проведённые операции компании', 'Posted company transactions'],
  'companyLedger.from': ['Від', 'С', 'From'],
  'companyLedger.to': ['До', 'По', 'To'],
  'companyLedger.show': ['Показати операції компанії', 'Показать операции компании', 'Show company transactions'],
  'companyLedger.loading': ['Завантажуємо проведені операції…', 'Загружаем проведённые операции…', 'Loading posted transactions…'],
  'companyLedger.empty': ['У вибраному періоді немає проведених операцій.', 'В выбранном периоде нет проведённых операций.', 'There are no posted transactions in this period.'],
  'companyLedger.error': ['Не вдалося звірити проведені операції або вибраний період.', 'Не удалось сверить проведённые операции или выбранный период.', 'Could not verify posted transactions or the selected period.'],
  'companyLedger.caption': ['Операції за журналом компанії, UAH', 'Операции по журналу компании, UAH', 'Company ledger transactions, UAH'],
  'companyLedger.project': ['Об’єкт', 'Объект', 'Project'],
  'companyLedger.charged': ['Нараховано замовникам', 'Начислено заказчикам', 'Customer charges'],
  'companyLedger.paid': ['Оплати', 'Оплаты', 'Payments'],
  'companyLedger.advance': ['Аванси', 'Авансы', 'Advances'],
  'companyLedger.refunded': ['Повернення', 'Возвраты', 'Refunds'],
  'companyLedger.transport': ['Транспортні витрати', 'Транспортные расходы', 'Transport expenses'],
  'companyLedger.total': ['Разом за журналом', 'Итого по журналу', 'Ledger total'],
  'reportList.search': ['Пошук у завантажених звітах', 'Поиск в загруженных отчётах', 'Search loaded reports'],
  'reportList.status': ['Стан звіту', 'Статус отчёта', 'Report status'],
  'reportList.sort': ['Упорядкувати звіти', 'Сортировка отчётов', 'Sort reports'],
  'reportList.workDateAscending': ['Дата робіт від ранньої', 'Дата работ от ранней', 'Earliest work date'],
  'reportList.workDateDescending': ['Дата робіт від пізньої', 'Дата работ от поздней', 'Latest work date'],
  'reportList.empty': ['Завантажених звітів за цими умовами немає.', 'Нет загруженных отчётов по этим условиям.', 'No loaded reports match these filters.'],
  'reportEditor.new': ["＋ Новий звіт", "＋ Новый отчёт", "＋ New report"],
  'reportEditor.list': ["Звіти та погодження", "Отчёты и согласования", "Reports and approvals"],
  'reportEditor.project': ["Об'єкт", "Объект", "Project"],
  'reportEditor.work': ["Вид роботи", "Вид работы", "Kind of work"],
  'reportEditor.zone': ["Зона / приміщення", "Зона / помещение", "Zone / room"],
  'reportEditor.noZone': ["Без зони", "Без зоны", "No zone"],
  'reportEditor.loadEstimate': ["Показати позиції кошторису цієї зони", "Показать позиции сметы этой зоны", "Show estimate lines for this zone"],
  'reportEditor.estimateItem': ["Позиція кошторису для одного обсягу", "Позиция сметы для одного объёма", "Estimate line for one quantity"],
  'reportEditor.workerRate': ["Розцінка працівнику, грн за одиницю", "Расценка работнику, грн за единицу", "Worker rate, UAH per unit"],
  'reportEditor.customerRate': ["Розцінка замовнику, грн за одиницю", "Расценка заказчику, грн за единицу", "Customer rate, UAH per unit"],
  'reportEditor.pendingRate': ["За погодженням", "По согласованию", "To be agreed"],
  'reportEditor.measureWork': ["Назва окремої роботи", "Название отдельной работы", "Name of individual task"],
  'reportEditor.unit': ["Одиниця", "Единица", "Unit"],
  'reportEditor.quantity': ["Кількість", "Количество", "Quantity"],
  'reportEditor.optional': ["За потреби", "При необходимости", "If needed"],
  'reportEditor.add': ["＋ Додати позицію", "＋ Добавить позицию", "＋ Add a line"],
  'reportEditor.saveDraft': ["Зберегти чернетку в цій вкладці", "Сохранить черновик в этой вкладке", "Save draft in this tab"],
  'reportEditor.restoreDraft': ["Відновити чернетку", "Восстановить черновик", "Restore draft"],
  'reportEditor.deleteDraft': ["Видалити чернетку", "Удалить черновик", "Delete draft"],
  'reportEditor.submit': ["Надіслати звіт на погодження", "Отправить отчёт на согласование", "Submit report for approval"],
  'reportEditor.retry': ["Повторити надсилання звіту", "Повторить отправку отчёта", "Retry report submission"],
  'reportEditor.voice': ["Ввід голосом або з тексту", "Голосовой или текстовый ввод", "Enter work by voice or text"],
  'reportEditor.catalog': ["Роботи, спеціальності та облік автоматів", "Работы, специальности и учёт автоматов", "Work catalog, trades and breaker counts"],
  'workerReports.heading': ['Виробіток за період', 'Выработка за период', 'Work output by period'],
  'workerReports.project': ['Об’єкт', 'Объект', 'Project'],
  'workerReports.period': ['Період', 'Период', 'Period'],
  'workerReports.week': ['Тиждень', 'Неделя', 'Week'],
  'workerReports.custom': ['Власний період', 'Произвольный период', 'Custom period'],
  'workerReports.weekDate': ['Дата в тижні', 'Дата в пределах недели', 'Date within the week'],
  'workerReports.inclusive': ['Дати включно', 'Даты включительно', 'Dates inclusive'],
  'workerReports.from': ['З', 'С', 'From'],
  'workerReports.to': ['До', 'По', 'To'],
  'workerReports.submit': ['Показати виробіток', 'Показать выработку', 'Show work output'],
  'workerReports.totals': ['Обсяги за одиницями', 'Объёмы по единицам', 'Totals by unit'],
  'workerReports.chooseProject': ['Оберіть об’єкт', 'Выберите объект', 'Choose a project'],
  'workerReports.noProjects': ['Немає доступних об’єктів.', 'Нет доступных объектов.', 'No projects available.'],
  'workerReports.selectAccessible': ['Оберіть доступний об’єкт.', 'Выберите доступный объект.', 'Choose an available project.'],
  'workerReports.invalidPeriod': ['Перевірте дати періоду.', 'Проверьте даты периода.', 'Check the dates for this period.'],
  'workerReports.loadError': ['Не вдалося завантажити виробіток. Спробуйте ще раз.',
    'Не удалось загрузить выработку. Повторите попытку.', 'Could not load work output. Please try again.'],
  'workerReports.results': ['{start} — {end}. Звітів: {count}', '{start} — {end}. Отчётов: {count}', '{start} – {end}. Reports: {count}'],
  'workerReports.empty': ['{start} — {end}. За цей період звітів немає.',
    '{start} — {end}. За этот период отчётов нет.', '{start} – {end}. No reports for this period.'],
  'workerReports.date': ['Дата', 'Дата', 'Date'],
  'workerReports.work': ['Робота', 'Работа', 'Work'],
  'workerReports.quantity': ['Обсяг', 'Объём', 'Quantity'],
  'workerReports.state': ['Стан', 'Статус', 'Status'],
  'workerReports.status.submitted': ['Подано на погодження', 'Отправлено на согласование', 'Submitted for approval'],
  'workerReports.status.foreman_approved': ['Погоджено виконробом', 'Согласовано прорабом', 'Approved by the foreman'],
  'workerReports.status.owner_approved': ['Затверджено директором', 'Утверждено директором', 'Approved by the director'],
  'workerReports.status.returned': ['Повернуто на виправлення', 'Возвращено на исправление', 'Returned for correction'],
  'workerReports.dateValue': ['{date}', '{date}', '{date}'],
  'workerReports.quantityValue': ['{quantity} {unit}', '{quantity} {unit}', '{quantity} {unit}'],
});

export const appLanguageKeys = Object.freeze(Object.keys(translations));

function languageIndex(code) {
  return appLanguageOptions.findIndex(option => option.code === code);
}

export function translateAppText(language, key, parameters = {}) {
  if (!Object.hasOwn(translations, key)) return undefined;
  return translations[key][Math.max(0, languageIndex(language))].replace(/\{([a-z]+)\}/gi, (slot, name) =>
    Object.hasOwn(parameters, name) ? String(parameters[name]) : slot);
}

const translatedAttributes = [
  ['data-i18n-title', 'title'],
  ['data-i18n-label', 'aria-label'],
  ['data-i18n-placeholder', 'placeholder'],
];

const appLanguages = new WeakMap();

export function getAppLanguage(document = globalThis.document) {
  return appLanguages.get(document);
}

export function mountAppLanguage({ document: doc = globalThis.document, storage } = {}) {
  const root = doc.documentElement;
  const parameterBindings = new WeakMap();
  const getStorage = () => storage === undefined ? doc.defaultView?.localStorage : storage;
  let language = 'uk';

  try {
    const saved = getStorage()?.getItem(appLanguageStorageKey);
    if (languageIndex(saved) >= 0) language = saved;
  } catch {
    // A blocked browser store still allows switching for the current page.
  }

  const translate = (key, parameters) => translateAppText(language, key, parameters);

  function renderText(element) {
    const key = element.getAttribute('data-i18n');
    const binding = parameterBindings.get(element);
    if (element.childElementCount) return;
    const parameters = binding?.key === key ? binding.parameters : undefined;
    const translated = translate(key, typeof parameters === 'function' ? parameters(translate) : parameters);
    if (translated !== undefined) element.textContent = translated;
  }

  function render() {
    root.lang = language;
    for (const element of doc.querySelectorAll('[data-i18n]')) renderText(element);
    for (const [marker, attribute] of translatedAttributes) {
      for (const element of doc.querySelectorAll('[' + marker + ']')) {
        const translated = translate(element.getAttribute(marker));
        if (translated !== undefined) element.setAttribute(attribute, translated);
      }
    }
    for (const control of doc.querySelectorAll('select[data-app-language]')) control.value = language;
  }

  function setLanguage(next) {
    if (languageIndex(next) < 0) return false;
    language = next;
    try { getStorage()?.setItem(appLanguageStorageKey, language); } catch {}
    render();
    return true;
  }

  function setText(element, key, parameters) {
    if (!Object.hasOwn(translations, key) || element.childElementCount) return false;
    element.setAttribute('data-i18n', key);
    parameterBindings.set(element, { key, parameters });
    renderText(element);
    return true;
  }

  function setPlainText(element, value) {
    element.removeAttribute('data-i18n');
    parameterBindings.delete(element);
    element.textContent = value;
  }

  function onChange(event) {
    const select = event.target;
    if (select?.matches?.('select[data-app-language]')) setLanguage(select.value);
  }

  doc.addEventListener('change', onChange);
  render();

  const controller = {
    get language() { return language; },
    translate, setLanguage, setText, setPlainText, render,
    destroy() {
      doc.removeEventListener('change', onChange);
      if (appLanguages.get(doc) === controller) appLanguages.delete(doc);
    },
  };
  appLanguages.set(doc, controller);
  return controller;
}
