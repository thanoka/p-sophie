"""Small read-only OOXML reader for the existing reference workbook.
No Excel formulas/macros/external links are executed. No new dependency.
"""
from datetime import datetime, timedelta
from pathlib import PurePosixPath
from zipfile import ZipFile
from xml.etree import ElementTree as ET
import posixpath
import re

import pandas as pd

from .artifacts import InferenceError

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def read_sheet(path, name):
    with ZipFile(path) as archive:
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        props = workbook.find(NS + "workbookPr")
        if props is not None and props.get("date1904") in {"1", "true"}:
            raise InferenceError("REFERENCE_REQUIRES_EXCEL_1900_EPOCH")
        sheets = [node for node in workbook.iter(NS + "sheet") if node.get("name", "").strip().casefold() == name.casefold()]
        if len(sheets) != 1: raise InferenceError("UNIQUE_SOURCE_SHEET_REQUIRED")
        relationships = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        relation = next(node for node in relationships if node.get("Id") == sheets[0].get(REL))
        if relation.get("TargetMode") == "External": raise InferenceError("EXTERNAL_SHEET_NOT_ALLOWED")
        target = relation.get("Target", "")
        member = target.lstrip("/") if target.startswith("/") else posixpath.normpath("xl/" + target)
        if ".." in PurePosixPath(member).parts or not member.startswith("xl/"): raise InferenceError("INVALID_XLSX_MEMBER")
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            with archive.open("xl/sharedStrings.xml") as stream:
                for _, node in ET.iterparse(stream, events=("end",)):
                    if node.tag == NS + "si":
                        strings.append("".join(n.text or "" for n in node.iter(NS + "t"))); node.clear()
        styles = ET.fromstring(archive.read("xl/styles.xml"))
        formats = {int(node.get("numFmtId")): node.get("formatCode", "") for node in styles.iter(NS + "numFmt")}
        date_styles = set()
        xfs = styles.find(NS + "cellXfs")
        for index, xf in enumerate(xfs if xfs is not None else []):
            code = int(xf.get("numFmtId", "0"))
            pattern = re.sub(r'"[^"]*"|\\.|\[[^\]]*\]', "", formats.get(code, ""))
            if code in set(range(14, 23)) | {45, 46, 47} or re.search(r"[ymdhis]", pattern, re.I): date_styles.add(index)
        rows = []
        with archive.open(member) as stream:
            for _, node in ET.iterparse(stream, events=("end",)):
                if node.tag != NS + "row": continue
                number = int(node.get("r", len(rows) + 1)); values = []
                for cell in node.findall(NS + "c"):
                    letters = re.match(r"[A-Z]+", cell.get("r", "A1")).group()
                    column = 0
                    for letter in letters: column = column * 26 + ord(letter) - 64
                    while len(values) < column: values.append(None)
                    data = cell.find(NS + "v"); kind = cell.get("t")
                    if cell.find(NS + "f") is not None and data is None: raise InferenceError("FORMULA_WITHOUT_CACHED_VALUE")
                    value = data.text if data is not None else None
                    if kind == "inlineStr": value = "".join(t.text or "" for t in cell.iter(NS + "t"))
                    elif value is not None and kind == "s": value = strings[int(value)]
                    elif value is not None and kind == "b": value = value == "1"
                    elif value is not None and kind not in {"str", "d", "e"}:
                        value = float(value)
                        if int(cell.get("s", "0")) in date_styles:
                            if 0 < value < 60: value += 1  # Excel 1900 leap-year compatibility, as openpyxl.
                            value = datetime(1899, 12, 30) + timedelta(days=value)
                        elif value.is_integer(): value = int(value)
                    if kind == "e": raise InferenceError("EXCEL_ERROR_CELL")
                    values[column - 1] = value
                while len(rows) < number - 1: rows.append([])
                rows.append(values); node.clear()
        while rows and not any(value is not None for value in rows[-1]): rows.pop()
        if not rows: raise InferenceError("EMPTY_SOURCE_SHEET")
        width = len(rows[0])
        return pd.DataFrame([(row + [None] * width)[:width] for row in rows[1:]], columns=rows[0], dtype=object)
