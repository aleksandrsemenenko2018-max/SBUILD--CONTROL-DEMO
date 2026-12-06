"""Export the source-backed register. Requires openpyxl for the workbook."""
import csv
import re
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
GITHUB = "https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO"
COMMIT = "c4718fce4140994ec0c33effd74ad3ce7ab53375"
CI = f"{GITHUB}/actions/runs/47533195388"
HEADERS = (
    "ID джерела", "Оригінальний номер", "Номер і назва блоку", "Повний текст у доступному джерелі",
    "Джерело", "Дата погодження", "Статус реалізації", "Код", "Автоматичний тест",
    "Результат тестування", "Відкриті роботи або обмеження", "Тип доказу", "Точний повтор ID",
)
ID = r"[A-Z]+\d*(?:-\d+)+"
LINK = re.compile(r"\]\(\.\./([^#)]+)(?:#[^)]*)?\)")


def cells(line):
    if not line.startswith("| ") or not line.rstrip().endswith("|"):
        return []
    return [cell.strip().replace(r"\|", "|") for cell in re.split(r"(?<!\\)\|", line.strip())[1:-1]]


def blob(path):
    if not (ROOT / path).is_file():
        raise ValueError(f"Broken evidence path: {path}")
    revision = "work" if path in {"modules/portfolio.js", "tests/portfolio.browser.test.cjs", "modules/report-delegation.js",
                                   "tests/report-delegation.browser.test.cjs", "modules/material-request-draft.js",
                                   "supabase/staged/payroll_corrections.sql", "tests/sql/payroll-corrections.sql",
                                   "modules/report-draft.js", "tests/report-draft.browser.test.cjs",
                                   "supabase/staged/quality_checklist_review.sql", "tests/sql/quality-checklist-review.sql",
                                   "tests/sql/delegated-payroll-chain.sql"} else COMMIT
    return f"{GITHUB}/blob/{revision}/{quote(path, safe='/')}"


def code_links(paths):
    return " · ".join(blob(path) for path in sorted(paths))


def evidence():
    indexed = defaultdict(lambda: [set(), set()])
    for line in (DOCS / "requirements-coverage.md").read_text().splitlines():
        row = cells(line)
        if len(row) != 5 or not re.fullmatch(f"{ID}(?:, {ID})*", row[0]):
            continue
        for ident in row[0].split(", "):
            for target, cell in zip(indexed[ident], row[2:4]):
                target.update(LINK.findall(cell))
    return indexed


def source_info(ident):
    if ident.startswith("INT-"):
        return f"{GITHUB}/pull/8 · Міжнародне доповнення", "2026-11-29", "Погоджене доповнення"
    if ident.startswith("G-"):
        return f"{GITHUB}/issues/1 · Індекс у requirements-inventory.md", "", "Переказ Issue"
    if ident.startswith("H"):
        return "REQUIREMENTS_STATUS_2026-11-26.md · див. відповідний тематичний розділ", "", "Історичний запис"
    if ident.startswith("P"):
        return "Раніше надане комплексне завдання · індекс у docs/requirements-inventory.md", "", "Раніше надана вимога"
    return "Додаток «S-BUILD Control — продолжение разработки» · індекс у docs/requirements-inventory.md", "", "Доповнення із завдання"


def build_rows():
    indexed = evidence()
    rows = []
    topic = ""
    first = {}
    for number, line in enumerate((DOCS / "requirements-inventory.md").read_text().splitlines(), 1):
        if line.startswith(("## ", "### ")):
            topic = line.split(" ", 1)[1]
        row = cells(line)
        if len(row) != 4 or not re.fullmatch(ID, row[0]):
            continue
        ident, requirement, status, note = row
        source, date, kind = source_info(ident)
        paths, tests = indexed[ident]
        for path in re.findall(r"`((?:modules|scripts|supabase)/[\w./-]+)`", note):
            if (ROOT / path).is_file():
                paths.add(path)
        for path in re.findall(r"`(tests/[\w./-]+)`", note):
            if (ROOT / path).is_file():
                tests.add(path)
        block = {
            "A14": "14 — Контроль якості",
            "A15": "15 — Будівельна база знань",
            "A16": "16 — Telegram",
        }.get(ident.split("-")[0], f"Не підтверджено · тема: {topic}")
        key = " ".join(requirement.split())
        duplicate_of = first.setdefault(key, ident)
        index_link = f"{blob('docs/requirements-inventory.md')}#L{number}"
        rows.append((ident, "", block, requirement, f"{source} · {index_link}", date, status, code_links(paths),
                     code_links(tests), "Див. тести відповідного етапу через посилання у цьому рядку" if ident in {"H06-05", "A14-07", "APDF-06", "P02-02", "A14-05", "A15-02", "AMOB-04", "ATEST-09"} else (
                         f"Є зіставлені перевірки; межі у карті CI · {CI}" if tests else "Окремий результат не підтверджено"),
                     note, kind, duplicate_of if duplicate_of != ident else ""))
    owner_source = DOCS / "owner-dependencies.md"
    for number, line in enumerate(owner_source.read_text().splitlines(), 1):
        row = cells(line)
        if len(row) != 3 or not re.fullmatch(r"V0[1-9]", row[0]):
            continue
        ident, decision, note = row
        rows.append((ident, "", "Не підтверджено · рішення власника", decision,
                     f"{blob('docs/owner-dependencies.md')}#L{number}", "2026-11-30", "Рішення власника",
                     "", "", "Окремий результат не підтверджено", note, "Погоджене уточнення", ""))
    if len({row[0] for row in rows}) != len(rows):
        raise ValueError("Duplicate source identifiers")
    return rows


def md_cell(value):
    return value.replace("|", r"\|").replace("\n", "<br>")


def save(rows):
    counts = Counter(row[6] for row in rows)
    extras = sum(row[11] in {"Погоджене доповнення", "Доповнення із завдання", "Погоджене уточнення"} for row in rows)
    duplicates = sum(bool(row[-1]) for row in rows)
    summary = [
        ("Підтверджені пронумеровані оригінали", "0 із 383"),
        ("Непідтверджені оригінальні позиції", "383. Без вигаданих рядків або номерів."),
        ("Рядки доступних джерел", str(len(rows))),
        ("Рядки доповнень і рішень власника", str(extras)),
        ("Точні повтори тексту в індексі", str(duplicates)),
        ("Семантичні перетини", "Збережені. Без оригіналу повний підрахунок недостовірний."),
    ]
    summary.extend((status, str(count)) for status, count in sorted(counts.items()))
    csv_path = DOCS / "requirements-master.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(HEADERS)
        writer.writerows(rows)

    workbook = Workbook()
    table = workbook.active
    table.title = "Реєстр"
    table.append(HEADERS)
    for row in rows:
        table.append(row)
    table.freeze_panes = "D2"
    table.auto_filter.ref = table.dimensions
    for i, width in enumerate((17, 18, 35, 70, 52, 17, 28, 45, 45, 45, 65, 26, 19), 1):
        table.column_dimensions[get_column_letter(i)].width = width
    meta = workbook.create_sheet("Підсумок")
    meta.append(["Показник", "Значення"])
    for row in summary:
        meta.append(row)
    meta.column_dimensions["A"].width = 48
    meta.column_dimensions["B"].width = 72
    for sheet in workbook:
        for cell in sheet[1]:
            cell.font = Font(bold=True)
        for row in sheet.iter_rows(min_row=2):
            for cell in row:
                cell.data_type = "s"
                cell.alignment = Alignment(wrap_text=True, vertical="top")
    xlsx_path = DOCS / "requirements-master.xlsx"
    workbook.save(xlsx_path)
    try:
        with csv_path.open(encoding="utf-8-sig", newline="") as source:
            assert list(csv.reader(source)) == [list(HEADERS), *[list(row) for row in rows]]
        loaded = load_workbook(xlsx_path, read_only=True)
        assert [[cell or "" for cell in row] for row in loaded["Реєстр"].values] == [list(HEADERS), *[list(row) for row in rows]]
        loaded.close()
    except AssertionError as error:
        raise ValueError("Exports differ from source rows") from error

    lines = ["# Єдиний реєстр вимог S-BUILD Control", "",
             "Контрольна ревізія коду та останній підтверджений CI для цього аудиту наведені нижче. Порожня дата або номер означає, що першоджерело їх не підтверджує. ID джерела — внутрішній ідентифікатор зіставлення.",
             "", f"[Ревізія коду]({GITHUB}/commit/{COMMIT}) · [CI]({CI}) · [Issue №16]({GITHUB}/issues/16)",
             "", "## Підсумок", "", "| Показник | Значення |", "| --- | --- |"]
    lines.extend(f"| {name} | {value} |" for name, value in summary)
    lines.extend([
        "", "Статуси перенесені з доступного індексу. Стан усіх 383 вимог і відсоток готовності всього застосунку поки невідомі. У покриття входять часткові сценарії та підміни зовнішніх сервісів.",
        "", "## Перевірені джерела і прогалини", "",
        "- Доступні файли завдань, Git-історія, історичний індекс і карта перевірок зіставлені. Issue №16 містить доручення відновити архів, без вкладення чи коментарів із самим переліком.",
        "- Excel «SBUILD_Полный_список_требований_для_выбора.xlsx», особисті чати від 13 і 27 листопада й видалені матеріали поза історією репозиторію недоступні. Час 23:37 — орієнтир без підтвердженого повідомлення.",
        "- Число 164 з Issue №16 описує очікуване джерело. Воно не додає рядків до реєстру.",
        "- Відкриті роботи наведені по кожному рядку. Офіційні номери блоків підтверджені лише для груп 14–16. Групова згадка 6–8 не дає назв або складу окремих блоків.",
        "", "## Записи", "", "| " + " | ".join(HEADERS) + " |",
        "| " + " | ".join("---" for _ in HEADERS) + " |",
    ])
    lines.extend("| " + " | ".join(md_cell(cell) for cell in row) + " |" for row in rows)
    (DOCS / "requirements-master.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(dict(summary))


if __name__ == "__main__":
    save(build_rows())
