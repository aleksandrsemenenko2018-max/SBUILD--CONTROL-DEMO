"""Index literal PostgREST calls and flag expressions for manual review. No network."""
import csv
import re
import sys
from pathlib import Path

out = csv.writer(sys.stdout, lineterminator="\n")
out.writerow(["source","line","method","route_or_expression","managed_user"])
reviewed = {"sbuild_worker_report_issues","sbuild_worker_resolve_report_issue"}
for path in sorted([*Path(".").glob("*.html"), *Path("modules").rglob("*.js")]):
    if path.name.startswith("vendor-"):
        continue
    text = path.read_text()
    for m in re.finditer(r"(?<!Array)\.(rpc|from|invoke)\(\s*([^,)\n]+)",text):
        method, arg = m.groups()
        literal = re.fullmatch(r"""['"](sbuild[-_]\w[\w-]*)['"]""",arg)
        if not literal and method == "from" and not re.fullmatch(r"[\w.]+",arg):
            continue
        route = literal[1] if literal else arg[:80]
        if method == "from" and text[:m.start()].endswith(".storage"):
            method = "storage"
            if route == "bucket" and path.name == "private-project-pdfs.js":
                route = "sbuild-project-pdfs"
            disposition = "owner only for managed staff: deny" if route == "sbuild-receipts" else "storage RLS"
        elif method == "rpc":
            disposition = "reviewed worker" if route in reviewed else "deny unless reviewed"
        elif method == "from":
            if path.name == "work-assignments.js":
                route = {"table":"sbuild_work_assignments","reportTable":"sbuild_work_reports"}.get(route,route)
            disposition = "RLS + hook" if route.startswith("sbuild_") else "resolve manually"
        else:
            disposition = "Edge authorization separate"
        out.writerow([path, text.count("\n",0,m.start())+1,method,route,disposition])
