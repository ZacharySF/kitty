"""A résumé that names a certificate goes out only with a link that proves it (kitty.core.resume.certificates)."""
from __future__ import annotations

import pytest

from kitty.core.resume import certificates, model, studio
from test_resume_studio import BANK, folder  # noqa: F401 (fixture: an invented person's resumes and facts)

TIDES, SONAR = "Acme Certified Tide Analyst – Associate", "Borealis Institute Modern Sonar C++"
ICE = "Borealis-Certified Associate: Drifting Ice"


@pytest.mark.parametrize(("page", "names"), [
    (f"SKILLS & CERTIFICATIONS\nLanguages: C, Python\nCertifications: {TIDES}, {SONAR}\nPROJECTS\nTide Gauge", [TIDES, SONAR]),
    (f"Certifications: {SONAR}, Acme Buoy Certified Associate,\n{ICE}\nLanguages: C", [SONAR, "Acme Buoy Certified Associate", ICE]),
    ("CERTIFICATIONS\nCCNA\nOSHA 10, ServSafe\nEDUCATION\nExample State University", ["CCNA", "OSHA 10", "ServSafe"]),
    (f"Certifications: {TIDES} (in progress, exam in March)", []),
    ("Tools: Git\nRejected images with a broken certificate chain", []),
])
def test_the_certificates_a_resume_lists(page, names):
    assert certificates.listed(page) == names


@pytest.mark.parametrize(("answer", "named"), [
    ("I cut the drift to 2 mm in C, and I earned Borealis's drifting ice certification and a sonar certificate.", ["ice", "sonar"]),
    ("I also earned the Borealis Sonar and Acme Buoy certificates, which cover calibration.", ["Borealis Sonar", "Acme Buoy"]),
    ("I also hold the Borealis-Certified Associate certificate in Drifting Ice.", ["Borealis", "Drifting Ice"]),
    ("As an Acme Certified Tide Analyst, I know the harbour.", ["Acme Certified Tide Analyst"]),
    ("I certify that this is true and complete. The craft moves toward certification, and I pinned the server's certificate.", []),
    ("I am studying for the CCNA certification.", []),
])
def test_the_certificates_an_answer_claims(answer, named):
    found = certificates.claimed(answer)
    assert len(found) == len(named) and all(name in claim for name, claim in zip(named, found))


def test_a_link_proves_its_own_certificate_and_no_other():
    known = certificates.among([(f"Certifications {SONAR} (Borealis certificate)", "https://badges.example/1"), ("Certifications Acme Buoy Certified Associate", "said so"), ("Tide Gauge", "log")])
    assert certificates.unproven([SONAR, "Acme Buoy Certified Associate", "a sonar certificate", "CCNA", "CCNA"], known) == ["Acme Buoy Certified Associate", "CCNA"]


# ---- on the page --------------------------------------------------------------------------------------------

def certified(folder, source, row="{label: Certifications, items: [Acme Certified Buoy Pilot, Harbour Radio (in progress)]}"):
    (folder.parent / "bank.yaml").write_text(BANK + f'''  pilot:
    what: Certifications
    tools: [Harbour Radio]
    facts:
      buoy: {{fact: "Acme Certified Buoy Pilot", source: "{source}"}}
''', encoding="utf-8")
    path = folder / "first.yaml"
    path.write_text(path.read_text(encoding="utf-8").replace("      - {label: Languages", f"      - {row}\n      - {{label: Languages"), encoding="utf-8")
    return studio.Studio(folder)


def test_a_certificate_without_a_link_is_an_error_and_keeps_the_pdf_from_being_exported(folder):  # noqa: F811
    """An employer can look one up."""
    desk = certified(folder, "said 2026-12-22; badge link still to add")
    found = [one for one in desk.checks("first.yaml")["found"] if one["rule"] == "certificate"]
    assert [(one["level"], one["key"]) for one in found] == [("error", "s2.g0")] and "Acme Certified Buoy Pilot" in found[0]["message"]
    with pytest.raises(model.ResumeError, match="Acme Certified Buoy Pilot"):
        desk.save(["second.yaml", "first.yaml"])
    assert not list(folder.parent.glob("*.pdf")), "and the others wait with it"
    assert desk.save(["second.yaml"])


def test_a_certificate_with_its_badge_goes_out(folder):  # noqa: F811
    desk = certified(folder, "https://badges.example/acme-pilot")
    assert not [one for one in desk.checks("first.yaml")["found"] if one["rule"] == "certificate"] and desk.save(["first.yaml"])


def test_a_certificate_named_in_a_line_or_a_section_of_its_own_needs_one_too(folder):  # noqa: F811
    desk = certified(folder, "said so", row="{label: Tools, items: [Git]}")
    path = folder / "first.yaml"
    text = path.read_text(encoding="utf-8").replace("Slept 59 seconds a minute", "Earned the Acme Certified Buoy Pilot badge")
    path.write_text(text + "  - title: Certifications\n    items: [Acme Certified Buoy Pilot]\n", encoding="utf-8")
    desk.desk.reload()
    assert [one["key"] for one in desk.checks("first.yaml")["found"] if one["rule"] == "certificate"] == ["s0.e1.b1", "s3.i0"]


def test_without_a_fact_file_nothing_is_held_to_it(folder):  # noqa: F811
    desk = certified(folder, "said so")
    common = folder / "common.yaml"
    common.write_text(common.read_text(encoding="utf-8").replace("bank: ../bank.yaml\n", ""), encoding="utf-8")
    desk.desk.reload()
    assert not [one for one in desk.checks("first.yaml")["found"] if one["rule"] == "certificate"] and desk.save(["first.yaml"])
