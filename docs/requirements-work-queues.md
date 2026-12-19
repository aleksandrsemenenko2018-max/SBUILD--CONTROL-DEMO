# Черги доробок за реєстром 383 вимог

[Робочий CSV](requirements-work-queues.csv) містить 143 наступні дії з доказами та пріоритетом, зокрема стендове приймання вже ізольовано перевірених пунктів. Черга фіксує перший крок, тому кожен пункт враховано один раз. Після реалізації він може перейти до тестування, а потім до стендової прийомки.

| Черга | Вимог |
| --- | ---: |
| дописати код | 22 |
| додати або прив’язати тест | 3 |
| потрібне рішення чи стенд | 118 |

Порядок приймального циклу: вхід і права на об’єкти → приватні фото → погодження → виплата → звіт замовнику. Наприклад, №39 потребує регресії відкликання доступу, №118 — підтвердження дозволених фото з реальним доступом замовника, №243 — погодженого правила мінімальної ставки, №275 — окремої клієнтської сесії й обмежень доступу.

Зріз `a5169b0` містить 126 ізольовано підтверджених вимог і 0 прийнятих на стенді. Ознаки відсутності коду й тесту можуть перетинатися. Зміни статусу мають спиратися на нове посилання та результат тесту. [Вихідна звірка](requirements-verification.md)

Після цього зрізу ізольовано підтверджено вимоги №32, №94, №292. [Код](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/commit/19159e7294506738af92e814f4bcc91372438b01) · [Перевірки CI](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/47794508876)

№203 ізольовано підтверджено. [Розрахунок і модульний тест](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/commit/d667d8d1dea95459a1439412a803ab60ab4ba5b5) · [Браузерний сценарій з імітацією Supabase](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49114583172/job/151081856055)

№228–229 ізольовано підтверджено. [SQL і браузер з імітацією Supabase](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49116544733)

№219 ізольовано підтверджено. [Серверний маршрут і браузер з імітацією Supabase](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49117441351)

№206 ізольовано підтверджено. [Модульний тест і перенесення метражу в браузері](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49117761827)

№15, №91–92 ізольовано підтверджено. [Браузер, зокрема PWA та повернення звіту](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49117761827/job/151091858093) · [PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49117761827/job/151091858380)

№215–217 ізольовано підтверджено. [Перевірки обов’язкових полів у PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49118365327)

№207 і №222–223 ізольовано підтверджено. [Калькулятор, браузерні ролі й ізольований PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49118932085)

№311 ізольовано підтверджено. [Браузерна перевірка проблем на двох об’єктах](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49119504665)

№89 ізольовано підтверджено. [Групове погодження у PostgreSQL і браузері](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49119819735)

№312 ізольовано підтверджено. [Призначення відповідального в PostgreSQL і браузері](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49120269364)

№325 ізольовано підтверджено. [Черга PostgreSQL і доставка через підміну Telegram](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49120674813)

№132 ізольовано підтверджено. [Окремий фасадний чекліст і прив’язка до звіту](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49117761827/job/151091858093)

№8, №46–47, №60, №142 і №315–317 ізольовано підтверджено. [Браузерні сценарії та PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49123449318)

№51 і №55 ізольовано підтверджено. [Приміщення та п’ять одиниць у звіті працівника](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49123987953)

№6, №10 і №136 ізольовано підтверджено. [Мобільна емуляція, упорядковані чеклісти й PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49124644876)

№281 і №299 ізольовано підтверджено. [Окремі підділянки та вміст готового PDF](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49125223125)

№138 і №153 ізольовано підтверджено. [Контроль товщини та OCR обрізаного маркування](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49125929316)

№279–280 мають ізольований доказ для нової публікації та перегляду. [Фіксація місця і перевірка незмінних сум](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49126617409)

№234, №279–280, №282 і №286 ізольовано підтверджено. [Документи та підсумки за місцем і видом робіт](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49127741926)

№266, №267, №310, №330 мають ізольований доказ. [Коміт](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/commit/6ff48d80c9b353718b2933ceb625a48e70eb2924) · [Перевірки CI](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49129074091)

№195–196, №200–202, №204, №268 і №271–273 мають ізольований доказ. Виплати і клієнтський рахунок за погодженими сервісними тарифами лишаються відкритими в №269–270. [Коміт](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/commit/7d49fd9908a8c8bce33e235d825bf92432bff579) · [CI](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49130274509)

№360, №361 і №379 мають окремий доказ навантаження PostgreSQL для змішаного сценарію. Відкритий HTTPS-прогін із керованими Auth і Storage. [Прогін](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49130276977/job/151131496813)

№14, №205, №209–210 і №274 мають ізольований доказ. Доповнено докази слабкої мережі, повноважень бухгалтерів і підготовки сервісних сум. [Коміт](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/commit/9eafd0583063c1fba7a6efe745b20b3eb26934f5) · [CI](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49131315217)

№238: [офіційний CI із серверним блокуванням закупівлі](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49705942738). №357: [раніше пройдений браузерний XLSX-цикл](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49260949948), без повторного прогону; нативне відкриття в Excel ще не прийнято.

Стендовий крок №357: у дозволеній тестовій збірці експортуйте кошторис із контрольним рядком «Монтаж панелі» · `м²` · `24,5` · «Робота» як `sbuild-estimate-customer.xlsx` (не використовуйте навмисно некоректний `tests/fixtures/existing-estimate.xlsx`). Відкрийте експорт у Google Таблицях, завантажте як XLSX та відкрийте в нативному Excel; зафіксуйте SHA збірки й версію Excel, перевірте правильні колонки, кирилицю, тип і що `24,5` лишилося числом, а не датою. Імпортуйте саме завантажений із Таблиць XLSX у чернетку та звірте той самий рядок.

№225 та №304 перенесено до стендового приймання за вже зеленими браузерними проходами [№225](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49286955862/job/151644046669) та [№304](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49289850315/job/151654129676). Ізольований доказ не замінює реальний Auth або доставку через Telegram.

№27: [ізольоване підтвердження](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49712221173) трьох серверних дій і браузерного маршруту. №356: [процедура пробного перенесення та перевірки відкату](staging-reference-transfer.md).

№348–349: [інвентар приватних даних і критерії приймання](staging-data-inventory.md), без доступу до особистих записів і значень секретів.

№95 перенесено до черги приватного приймання за [вже зеленим PostgreSQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49836126694/job/153556914304). [Окремі поправки](report-quantity-addendum.md) не змінюють оригінал; правила компенсації вже виставлених рахунків і виплат лишаються окремою відкритою темою.

№76, №224, №236 та №373: підтягнуто вже зелені ізольовані докази без ручного повторення тестів. Фізичний мікрофон та приватний складський цикл не прийняті.

№191: джерельні послідовності для Knauf W111/W112/D112 перевірено ізольовано. №311: окремий маршрут працівника підтверджено у PostgreSQL; нові чернеткові повідомлення ще не прив’язані до подання звіту.

№189: перевірена схематична послідовність за джерелом Mapei. №338: [новий рядок повністю пройшов ізольований маршрут](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49715989847) без нового повторення старого приватного RPC-доказу.

№36: прив’язано раніше підтверджений прямий маршрут директора й матрицю доступу. №311: окремо перевірено атомарне подання звіту з проблемою, без фактичної відправки зовнішніх повідомлень.

№12 та №176: [наявний успішний CI](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49716884894) підтвердив складський пошук і історію редакцій технологічної бази; стендовий статус не змінено.

№192: довідник відокремлений від вибору перерізу та захисту, ізольований тест підтвердив умови конкретної таблиці G20.

№66: [індивідуальні ставки до погодження](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49717169999) підтверджено ізольованими браузером і PostgreSQL. №301 переведено з повторного написання коду до погодження живого способу доставки.

№302: є зелена перевірка лише Telegram у застосункових джерелах; реальні ролі й відправки не приймалися.

№1, №13, №40, №61: прив’язано [успішні ізольовані сценарії](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49717739052); приймання фізичних пристроїв, реальних ролей і живого кошторисного циклу не зараховано.

№17: початкова валюта фактичної оплати збережена; вибрана примітка в клієнтському звіті не змінює гривневі підсумки. [Браузер і SQL](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49719111551). Приватне приймання відкрите.

№11/16: дев’ять стовпців таблиці перевірки кошторису перекладаються трьома мовами; клавіатурний фокус, прокручування і вирівнювання чисел пройшли окремий Chromium-скрипт без повторного імпорту. Інші таблиці та повне покриття перекладом лишаються відкритими.

№121/154/155/159: додано уточнені сценарії для стандартного Baumit MPI 25, окремо для щільного бетону й керамічної цегли, за [технічним листом Baumit Україна](https://baumit.ua/files/ua/pdf_files/pds_mpi_25_bua_uk_14549.pdf). Легкий MPI 25 L не отримує цієї інструкції; [бібліотека Mapei](https://www.mapei.com/it/en/tools-and-downloads/documentation/products-library) і [каталог Baumit](https://baumit.ua/produkti) доступні без передавання рядка запиту. Це конкретні довідкові сценарії, не довільна AI-генерація чи приймання всього асортименту.

№16: форма фотофіксації й панель налаштувань вимог до фото мають українські, російські та англійські підписи; локальний Chromium підтвердив, що мова не змінює вибрані етап/вид фото або введений коментар. Динамічні повідомлення та повний переклад усіх екранів залишаються відкритими, завантаження фотографій не змінено.

№159/160: окремий крок після завершення другого шару CL 51 Express використовує лише [український технічний лист виробника](https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf). Перед строком у 16 годин, без огляду чи за непідтверджених умов довідник не дозволяє трактувати час як готовність. Після строку пропонує огляд, а не автоматичне погодження. Це не сумісність усіх плиткових клеїв і не доказ роботи поза зазначеними умовами.
