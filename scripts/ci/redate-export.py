"""Writes the synthetic Lyfta export again with its newest Session dated seven days ago, which is always last week: a Maestro
flow that imports it has a trained week to review. Usage: python3 -I scripts/ci/redate-export.py <export.xlsx> <out.xlsx>
"""

import datetime
import math
import re
import sys
import zipfile

SHEET = "xl/worksheets/sheet1.xml"
# The cells the fixture styles as date-time (src/domain/fixtures/synthetic-lyfta.ts), as Excel serials.
DATE = re.compile(r'(<c r="[A-Z]+\d+" s="2"><v>)([^<]+)(</v>)')


def main(source: str, out: str) -> None:
    with zipfile.ZipFile(source) as book:
        parts = {name: book.read(name) for name in book.namelist()}
    sheet = parts[SHEET].decode()
    newest = max(math.floor(float(found[1])) for found in DATE.findall(sheet))
    last_week = (datetime.date.today() - datetime.date(1899, 12, 30)).days - 7
    shifted = DATE.sub(lambda found: f"{found[1]}{float(found[2]) + last_week - newest!r}{found[3]}", sheet)
    parts[SHEET] = shifted.encode()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as book:
        for name, data in parts.items():
            book.writestr(name, data)


main(*sys.argv[1:])
