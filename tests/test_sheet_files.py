"""Sheets import (CSV, XLSX) with preview then confirm, and formula-safe CSV / XLSX export."""
from __future__ import annotations

import base64
import csv
import dataclasses
import io
import zipfile

import pytest

from kitty.core import sheet_files, sheets, study

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def xlsx(worksheets: dict[str, str], shared: list[str] = (), *, date1904: bool = False, styles: str | None = None) -> str:
    """A minimal workbook (base64): worksheets name -> <sheetData> XML, plus shared strings and styles."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as package:
        package.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        sheets_xml = "".join(f'<sheet name="{name}" sheetId="{i}" r:id="rId{i}"/>' for i, name in enumerate(worksheets, 1))
        pr = '<workbookPr date1904="1"/>' if date1904 else ""
        package.writestr("xl/workbook.xml", f'<workbook xmlns="{MAIN}" xmlns:r="{RELS}">{pr}<sheets>{sheets_xml}</sheets></workbook>')
        rels = "".join(f'<Relationship Id="rId{i}" Type="{RELS}/worksheet" Target="worksheets/sheet{i}.xml"/>'
                       for i in range(1, len(worksheets) + 1))
        package.writestr("xl/_rels/workbook.xml.rels",
                         f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>')
        for i, data in enumerate(worksheets.values(), 1):
            package.writestr(f"xl/worksheets/sheet{i}.xml", f'<worksheet xmlns="{MAIN}"><sheetData>{data}</sheetData></worksheet>')
        if shared:
            items = "".join(f"<si><t>{text}</t></si>" for text in shared)
            package.writestr("xl/sharedStrings.xml", f'<sst xmlns="{MAIN}">{items}</sst>')
        package.writestr("xl/styles.xml", styles or (
            f'<styleSheet xmlns="{MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>'
            '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>'))
    return base64.b64encode(out.getvalue()).decode()


GRADES = (
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Taken</t></is></c></row>'
    '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>92.5</v></c><c r="C2" s="1"><v>46279</v></c></row>'
    '<row r="4"><c r="A4" t="str"><f>A2&amp;"!"</f><v>Quiz 2</v></c><c r="B4"><v>88</v></c><c r="C4" s="2"><v>46280</v></c></row>'
)


def test_csv_preview_detects_the_header_and_infers_number_and_date_columns(workspace):
    text = "Problem,Score,Logged,Notes\n1a,4,2026-09-14,=SUM(A1)\n2b,\"1,250.5\",2026-09-15,\n\n3,7,9/16/2026,ok\n"
    preview = sheet_files.preview({"format": "csv", "data": text})
    assert preview["header"] is True and preview["sheets"] == [] and preview["sheet"] is None
    assert preview["columns"] == [{"name": "Problem", "type": "text"}, {"name": "Score", "type": "number"},
                                  {"name": "Logged", "type": "date"}, {"name": "Notes", "type": "text"}]
    assert preview["rows"] == [["1a", 4, "2026-09-14", "=SUM(A1)"], ["2b", 1250.5, "2026-09-15", None],
                               ["3", 7, "2026-09-16", "ok"]]
    assert preview["total_rows"] == 3 and preview["skipped"] == 1


@pytest.mark.parametrize("values", [
    ["00123", "456"],
    ["0", "00"],
    ["+441234567890", "12345"],
    ["2026-09-14T13:45:12Z", "2026-09-15"],
    ["2026-09-14 13:45:12", "2026-09-15T00:00:00+02:00"],
])
def test_import_inference_preserves_identifier_and_timestamp_text(workspace, values):
    body = {"format": "csv", "data": "Value\n" + "\n".join(values) + "\n"}
    preview = sheet_files.preview(body)
    assert preview["columns"] == [{"name": "Value", "type": "text"}]
    assert preview["rows"] == [[value] for value in values]
    made = sheet_files.import_sheet(workspace.conn, body)
    column = made["columns"][0]
    assert column["type"] == "text"
    assert [row["cells"][column["id"]] for row in made["rows"]] == values


@pytest.mark.parametrize("value, kind, expected", [
    ("00123", "number", 123),
    ("+441234567890", "number", 441234567890),
    ("2026-09-14T13:45:12Z", "date", "2026-09-14"),
])
def test_explicit_import_types_still_convert_preserved_text(workspace, value, kind, expected):
    made = sheet_files.import_sheet(workspace.conn, {
        "format": "csv", "data": f"Value\n{value}\n",
        "columns": [{"name": "Value", "type": kind}],
    })
    assert made["rows"][0]["cells"] == {made["columns"][0]["id"]: expected}


def test_csv_without_a_header_names_columns_and_semicolons_are_sniffed(workspace):
    preview = sheet_files.preview({"format": "csv", "data": "4;2026-01-02\n5;2026-01-03\n"})
    assert preview["header"] is False
    assert preview["columns"] == [{"name": "Column 1", "type": "number"}, {"name": "Column 2", "type": "date"}]
    forced = sheet_files.preview({"format": "csv", "data": "a,b\nc,d\n", "header": False})
    assert forced["header"] is False and forced["total_rows"] == 2


def test_day_first_dates_are_recognised_when_a_day_exceeds_twelve(workspace):
    preview = sheet_files.preview({"format": "csv", "data": "When\n03/04/2026\n25/12/2026\n"})
    assert preview["columns"] == [{"name": "When", "type": "date"}]
    assert preview["rows"] == [["2026-04-03"], ["2026-12-25"]]


def test_csv_import_creates_a_typed_sheet_in_a_class(workspace):
    conn = workspace.conn
    subject = study.save_entity(conn, "subjects", {"name": "Quant"})["item"]["id"]
    sheet = sheet_files.import_sheet(conn, {"format": "csv", "data": "Problem,Score\n1a,4\n2b,x\n",
                                            "title": "Set 3", "subject_id": subject})
    assert sheet["title"] == "Set 3" and sheet["subject_id"] == subject
    assert [(c["name"], c["type"]) for c in sheet["columns"]] == [("Problem", "text"), ("Score", "text")]
    assert [list(row["cells"].values()) for row in sheet["rows"]] == [["1a", "4"], ["2b", "x"]]
    typed = sheet_files.import_sheet(conn, {"format": "csv", "data": "Problem,Score\n1a,4\n",
                                            "columns": [{"name": "Number", "type": "text"}, {"name": "Points", "type": "number"}]})
    assert typed["title"] == "Imported sheet" and typed["rows"][0]["cells"] == {
        typed["columns"][0]["id"]: "1a", typed["columns"][1]["id"]: 4}
    with pytest.raises(sheets.SheetError) as bad:
        sheet_files.import_sheet(conn, {"format": "csv", "data": "Problem,Score\n1a,x\n",
                                        "columns": [{"name": "P", "type": "text"}, {"name": "S", "type": "number"}]})
    assert str(bad.value) == "S has 1 cell that cannot become number"


@pytest.mark.parametrize("body, message", [
    ({"format": "csv", "data": ""}, "The file has no rows"),
    ({"format": "csv", "data": 'a,"b\n'}, "This CSV could not be read: unexpected end of data"),
    ({"format": "csv", "data": "a\x00b\n"}, "This CSV could not be read: it contains NUL characters"),
    ({"format": "csv", "data": "x" * (sheet_files.MAX_CSV + 1)}, "CSV files are limited to 2 MiB"),
    ({"format": "csv", "data": ",".join(["a"] * 51)}, "A sheet has at most 50 columns; this file has 51"),
    ({"format": "csv", "data": "a\n" * 5002}, "A sheet has at most 5000 rows; this file has 5001"),
    ({"format": "ods", "data": "x"}, "Import a csv or xlsx file"),
    ({"format": "xlsx", "data": "not base64!"}, "The XLSX file must be base64"),
    ({"format": "xlsx", "data": base64.b64encode(b"plain text").decode()}, "This is not an XLSX workbook"),
    ({"format": "csv", "data": "a", "extra": 1}, "Unexpected or missing import fields"),
    ({"format": "csv", "data": "a\nb\n", "header": "yes"}, "Header must be true or false"),
])
def test_malformed_imports_are_refused(workspace, body, message):
    with pytest.raises(sheets.SheetError) as refused:
        sheet_files.preview(body)
    assert str(refused.value) == message and refused.value.status == 400


def test_xlsx_preview_reads_shared_inline_formula_and_date_cells_of_the_chosen_sheet(workspace):
    data = xlsx({"Grades": GRADES, "Other": '<row r="1"><c r="A1"><v>1</v></c></row>'}, ["Test", "Score", "Quiz 1"])
    preview = sheet_files.preview({"format": "xlsx", "data": data})
    assert preview["sheets"] == ["Grades", "Other"] and preview["sheet"] == "Grades" and preview["header"] is True
    assert preview["columns"] == [{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                  {"name": "Taken", "type": "date"}]
    assert preview["rows"] == [["Quiz 1", 92.5, "2026-09-14"], ["Quiz 2", 88, "2026-09-15"]]
    other = sheet_files.preview({"format": "xlsx", "data": data, "sheet": "Other"})
    assert other["sheet"] == "Other" and other["rows"] == [[1]] and other["header"] is False
    with pytest.raises(sheets.SheetError) as missing:
        sheet_files.preview({"format": "xlsx", "data": data, "sheet": "Nope"})
    assert str(missing.value) == "The workbook has no worksheet called Nope"


def test_xlsx_1904_dates_and_broken_parts(workspace):
    data = xlsx({"S": '<row r="1"><c r="A1" s="1"><v>0</v></c></row>'}, date1904=True)
    assert sheet_files.preview({"format": "xlsx", "data": data})["rows"] == [["1904-01-01"]]
    broken = io.BytesIO()
    with zipfile.ZipFile(broken, "w") as package:
        package.writestr("xl/workbook.xml", "<workbook><sheets><sheet")
    with pytest.raises(sheets.SheetError) as refused:
        sheet_files.preview({"format": "xlsx", "data": base64.b64encode(broken.getvalue()).decode()})
    assert str(refused.value) == "This XLSX workbook could not be read"


def test_xlsx_import_round_trips_through_xlsx_export(workspace):
    conn = workspace.conn
    sheet = sheets.create(conn, "Grades/[1]", columns=[{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                                      {"name": "Taken", "type": "date"}])
    test, score, taken = (c["id"] for c in sheet["columns"])
    sheet = sheets.add_row(conn, 1, sheet["revision"], {test: "=cmd|' /C calc'!A0", score: 2.5, taken: "2026-09-14"})
    sheet = sheets.add_row(conn, 1, sheet["revision"], {test: "Quiz <2> & more"})
    data, kind, name = sheet_files.export(conn, 1, "xlsx")
    assert kind == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" and name == "Grades1.xlsx"
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        worksheet = package.read("xl/worksheets/sheet1.xml").decode()
        assert "<f>" not in worksheet and 'workbook' in package.read("xl/workbook.xml").decode()
    preview = sheet_files.preview({"format": "xlsx", "data": base64.b64encode(data).decode()})
    assert preview["sheets"] == ["Grades 1"]
    assert preview["columns"] == [{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                  {"name": "Taken", "type": "date"}]
    assert preview["rows"] == [["=cmd|' /C calc'!A0", 2.5, "2026-09-14"], ["Quiz <2> & more", None, None]]


def test_csv_export_escapes_formula_cells_and_keeps_numbers(workspace):
    conn = workspace.conn
    sheet = sheets.create(conn, "Log", columns=[{"name": "=Name", "type": "text"}, {"name": "N", "type": "number"},
                                                 {"name": "On", "type": "date"}])
    name, n, on = (c["id"] for c in sheet["columns"])
    for cells in ({name: "=1+2", n: -3, on: "2026-01-02"}, {name: "+x"}, {name: "@SUM(A1)"}, {name: "-y"},
                  {name: "plain, with comma"}):
        sheet = sheets.add_row(conn, 1, sheet["revision"], cells)
    data, kind, filename = sheet_files.export(conn, 1, "csv")
    assert kind == "text/csv; charset=utf-8" and filename == "Log.csv"
    rows = list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))
    assert rows == [["'=Name", "N", "On"], ["'=1+2", "-3", "2026-01-02"], ["'+x", "", ""], ["'@SUM(A1)", "", ""],
                    ["'-y", "", ""], ["plain, with comma", "", ""]]
    with pytest.raises(sheets.SheetError) as missing:
        sheet_files.export(conn, 9, "csv")
    assert missing.value.status == 404


def test_import_and_export_over_http(workspace, tmp_path):
    """Import and export are answered by the Python worker (kitty.web_sheets)."""
    from kitty.web_server import APIError, WebApplication

    config = dataclasses.replace(workspace.config, modules=(*workspace.config.modules, "workspace"))
    app = WebApplication(workspace.settings, config, tmp_path, ui_session="ui-test")
    try:
        conn = workspace.conn
        preview = app.mutate(conn, "/api/sheets/import/preview", {"format": "csv", "data": "A,B\n1,x\n"})
        assert preview["columns"][0] == {"name": "A", "type": "number"}
        made = app.mutate(conn, "/api/sheets/import", {"format": "csv", "data": "A,B\n1,x\n", "title": "Mine"})
        assert made["title"] == "Mine" and len(made["rows"]) == 1
        with pytest.raises(APIError) as refused:
            app.mutate(conn, "/api/sheets/import", {"format": "csv", "data": ""})
        assert refused.value.status == 400
        from kitty import web_sheets

        data, kind, name = web_sheets.download(app, conn, f"/api/sheets/{made['id']}/export.csv", {})
        assert name == "Mine.csv" and data.decode("utf-8-sig").splitlines() == ["A,B", "1,x"]
        assert web_sheets.download(app, conn, "/api/sheets/1/pdf", {}) is None
        with pytest.raises(APIError) as query:
            web_sheets.download(app, conn, f"/api/sheets/{made['id']}/export.csv", {"x": "1"})
        assert query.value.status == 400
    finally:
        app.close()


def test_the_front_forwards_import_and_export_to_the_worker(workspace):
    from terminal_support import front_site

    with front_site(workspace.settings) as site:
        status, made = site.request("/api/sheets/import", {"format": "csv", "data": "Trick\nTelescoping\n", "title": "T"})
        assert status == 200 and made["rows"][0]["cells"] == {made["columns"][0]["id"]: "Telescoping"}
        status, sheet = site.request(f"/api/sheets/{made['id']}")
        assert status == 200 and sheet["title"] == "T"
