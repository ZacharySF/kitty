"""One recruiter's lists, role by role: finding the role somebody means, and splitting a line into what a page can show."""
import json

import pytest

from kitty.core.resume import roles


def role(*latest, name="Test Engineer", aliases=(), intern=False, videos=10, repeated=()):
    return roles.Role(name, tuple(aliases), intern, videos, roles.Panel("t", "https://example.org", "2026-01-01", latest), tuple(repeated))


KNOWN = (role("Degree", name="Software Engineer Intern", aliases=("SWE Intern",), intern=True, videos=90), role("Degree", name="Embedded Software Engineer Intern", intern=True, videos=40),
         role("Degree", name="Quantitative Developer / Analyst Intern", aliases=("Quant Intern",), intern=True, videos=20), role("Degree", name="Software Engineer", videos=300),
         role("Degree", name="Embedded Software Engineer", aliases=("Firmware Engineer",), videos=80), role("Degree", name="FPGA Engineer", videos=9), role("Degree", name="Full Stack Software Engineer", videos=120))


@pytest.mark.parametrize("name, expected", [
    ("swe intern", "Software Engineer Intern"), ("Software Engineering Internship", "Software Engineer Intern"), ("embedded", "Embedded Software Engineer"), ("Embedded Systems Intern (Summer 2027)", "Embedded Software Engineer Intern"),
    ("quantitative trading internship", "Quantitative Developer / Analyst Intern"), ("fullstack dev", "Full Stack Software Engineer"), ("embeded enginer", "Embedded Software Engineer"), ("firmware intern", "Embedded Software Engineer Intern"),
    ("FPGA intern", "FPGA Engineer"),  # no list of its own for interns
])
def test_a_role_is_found_under_the_names_people_use(name, expected):
    assert roles.find(name, KNOWN).role == expected


@pytest.mark.parametrize("name", ["pastry chef", "", "intern", "engineer of bridges"])
def test_a_role_without_a_list_is_nothing(name):
    assert roles.find(name, KNOWN) is None


def test_lists_are_read_from_the_persons_own_file_and_none_are_needed(tmp_path):
    path = tmp_path / "recruiter-roles.json"
    assert roles.read(path) == ()
    path.write_text("[]")
    assert roles.read(path) == ()
    panel = {"title": "t", "url": "https://example.org", "date": "2026-01-01", "asks": ["Python"]}
    path.write_text(json.dumps({"roles": [{"role": "Cook", "aliases": [], "intern": False, "videos": 9, "latest": panel, "repeated": [{"asks": "Knives", "videos": 5}]},
                                          {"role": "Cook Intern", "aliases": [], "intern": True, "videos": 2, "latest": panel, "repeated": []}]}))
    assert [found.role for found in roles.read(path)] == ["Cook Intern", "Cook"]
    assert roles.read(path)[1].repeated == (("Knives", 5),)


@pytest.mark.parametrize("line, terms, kind", [
    ("Python/C/C++, (Linux/RTOS)", ["Python", "C/C++", "Linux", "RTOS"], "skill"),
    ("Python, C/C++, SQL", ["Python", "C/C++", "SQL"], "skill"),
    ("One of the following Languages: Java, C++, Go, TypeScript, (JavaScript, HTML, CSS), Python, C#", ["Java", "C++", "Go", "TypeScript", "JavaScript", "HTML", "CSS", "Python", "C#"], "skill"),
    ("Basic knowledge of Tech Stack (Language, Library, SQL, Cloud)", ["Programming language", "Library", "SQL", "Cloud"], "skill"),
    ("TCP/IP, Real Time Operating System (RTOS), Agile", ["TCP/IP", "RTOS", "Agile"], "skill"), ("FPGA (SystemVerilog or VHDL)", ["FPGA", "SystemVerilog", "VHDL"], "skill"),
    ("Machine Learning (ML)", ["Machine Learning"], "skill"), ("React or React.js, Node.js, Angular, Next.js", ["React", "Node.js", "Angular", "Next.js"], "skill"),
    ("RESTful API or REST API", ["REST API"], "skill"), (".NET OR Python OR Java", [".NET", "Python", "Java"], "skill"), ("C#/.NET, SQL", ["C#", ".NET", "SQL"], "skill"),
    ("Cloud and its words (AWS/GCP/Azure)", ["Cloud", "AWS", "GCP", "Azure"], "skill"), ("TensorFlow, PyTorch, Pandas, and NumPy", ["TensorFlow", "PyTorch", "Pandas", "NumPy"], "skill"),
    ("Git, CI/CD, UI/UX", ["Git", "CI/CD", "UI/UX"], "skill"),
    ("Ability to work with others", ["Working with others"], "trait"), ("Takes direction and criticism", ["Taking direction and criticism"], "trait"),
    ("Explain technical concepts to non-technical people", ["Explaining technical work to non-technical people"], "trait"), ("Cross Functional", ["Cross-functional work"], "trait"), ("Multitask and meet deadlines", ["Several tasks and deadlines"], "trait"),
    ("Degree", ["Degree"], "degree"), ("Education", ["Degree"], "degree"), ("Degree (CS, Math, etc)", ["Degree"], "degree"), ("BS with 2+ years or MS or PHD", ["Degree"], "degree"),
    ("Degree, Go", ["Degree", "Go"], "skill"), ("Agile, cross-functionally", ["Agile", "Cross-functional work"], "skill"),
    ("Bonus: SPI, I2C, UART/serial", ["SPI", "I2C", "UART", "serial"], "bonus"), ("Nice to Have: Cloud, AI", ["Cloud", "AI"], "bonus"), ("Rare but nice to have: DevOps, Maven", ["DevOps", "Maven"], "bonus"), ("Extra Credit: Kafka", ["Kafka"], "bonus"),
])
def test_a_line_is_split_into_what_a_page_could_show(line, terms, kind):
    ask, = roles.asks(role(line))
    assert (list(ask.terms), ask.kind, ask.text) == (terms, kind, line)


def test_the_newest_panel_comes_first_and_older_lines_follow_only_when_common_and_new():
    made = role("Python, SQL", "Degree", repeated=[("Degree", 9), ("Python", 8), ("Docker, SQL", 5), ("Python, SQL", 4), ("Perl", 1)])
    assert [(ask.text, ask.videos) for ask in roles.asks(made)] == [("Python, SQL", 4), ("Degree", 9), ("Docker, SQL", 5)]
