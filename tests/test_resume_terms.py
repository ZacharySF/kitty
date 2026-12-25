"""Names of tools, in postings and on résumés: which words count, and what proves what."""
import pytest

from kitty.core.resume import terms


@pytest.mark.parametrize("line, absent", [
    ("Spring 2027 co-op, returning student", "Spring"), ("Spring or summer 2027", "Spring"), ("TS/SCI clearance", "TypeScript"),
    ("Own project scope, schedule and budget", "Oscilloscope"), ("Unload shipping containers", "Docker"), ("Unload shipping containers", "Containers"), ("Write epics and user stories", "Epic"),
    ("Strong internal controls background", "Control systems"), ("Reduce rework on the line", "Soldering"), ("Mechanical assembly of fixtures", "Assembly language"),
    ("Assembly and test of circuit boards", "Assembly language"), ("Hold 0 to 45 °C in the oven", "C"), ("Hold 45 C", "C"), ("Series C startup; vitamin C.", "C"),
    ("A C-suite role", "C"), ("Measure airflow in ducts", "Airflow"), ("React quickly to change", "React"), ("Count flask cultures", "Flask"),
    ("Angular momentum of the wheel", "Angular"), ("Go above and beyond, go to market", "Go"), ("Go to market plans", "Go"), ("Plan R; R&D", "R"),
    ("Excel at teamwork", "Excel"), ("CAN do attitude", None), ("Remove rust from the grinder", "Rust"), ("I can excel", "CAN"), ("Clear access to the site", "Microsoft Access"),
    ("Write a word on the board", "Microsoft Word"), ("A positive outlook, always", "Microsoft Outlook"),
])
def test_everyday_words_are_not_read_as_tools(line, absent):
    assert absent is None or absent not in terms.asked(line)


@pytest.mark.parametrize("line, present", [
    ("SQL and R", {"SQL", "R"}), ("R, SAS, SQL", {"R", "SAS", "SQL"}), ("Python or R", {"Python", "R"}), ("experience in R.", {"R"}), ("Go or Rust", {"Go", "Rust"}),
    ("Go, Java", {"Go", "Java"}), ("Services written in Go.", {"Go"}), ("Golang", {"Go"}), ("C/C++", {"C", "C++"}), ("3+ years with embedded C", {"C"}), ("C and Python", {"C", "Python"}),
    ("Machine learning", {"Machine learning"}), ("Ability to work with ML", {"Machine learning"}), ("Salesforce", {"Salesforce"}), ("JS/TS", {"JavaScript", "TypeScript"}),
    ("Java, Spring, Hibernate", {"Java", "Spring"}), ("Spring Boot", {"Spring"}), ("C, C++, Assembly", {"C", "C++", "Assembly language"}), ("Word, Excel and Outlook", {"Microsoft Word", "Excel", "Microsoft Outlook"}),
    ("Microsoft Access", {"Microsoft Access"}), ("Kubernetes (K8s)", {"Kubernetes"}), ("reports in Tableau", {"Tableau"}), ("I2C and SPI", {"I²C", "SPI"}),
])
def test_tools_are_found_where_postings_name_them(line, present):
    assert present <= set(terms.asked(line))


@pytest.mark.parametrize("name, text, proven", [
    ("RTOS", "Ported FreeRTOS to a new board", True), ("FreeRTOS", "Wrote a small RTOS", False),
    ("SPICE", "Simulated it in LTspice", True), ("LTspice", "Simulated it in SPICE", False),
    ("Cloud computing", "Deployed it on AWS", True), ("Cloud computing", "Hold AWS D1.1 for plate", False),
    ("Linux", "Ran 4 Ubuntu servers", True), ("RHEL", "Ran 4 Ubuntu servers", False), ("Git", "Reviewed code on GitHub", True),
    ("Oscilloscope", "Found it with a scope", True), ("GAAP", "Closed the books under IFRS", False), ("TensorFlow", "Trained it in Keras", False),
    ("Prometheus", "Drew it in Grafana", False), ("PX4", "Flew ArduPilot", False), ("OSHA 10", "Holds OSHA 30", False), ("Functional coverage", "Reached 90% code coverage", False),
    ("CRM", "Kept 400 accounts in Salesforce", True), ("Salesforce", "Kept 400 accounts in a CRM", False), ("CAN", "Taught what a new hire can do", False),
    ("Spring", "Spring", True), ("Spring", "Opened alone in spring 2025", False),
    ("R", "Modelled 4,000 responses in R and plotted them", True), ("Go", "Served it from a Go service", True), ("C", "Held 4 °C in the R&D fridge", False),
])
def test_a_narrower_term_proves_the_broader_one_and_never_the_reverse(name, text, proven):
    assert terms.shown(name, text) is proven


@pytest.mark.parametrize("item, name", [
    ("CAN", "CAN"), ("can", None), ("K8s", "Kubernetes"), ("Microsoft Excel", "Excel"), ("Excel", "Excel"), ("excel", None), ("R", "R"), ("Go", "Go"), ("Assembly", "Assembly language"),
    ("Word", "Microsoft Word"), ("python", "Python"), ("Spring", "Spring"), ("spring", None), ("React", "React"), ("welding", "Welding"), ("reflow and hand soldering", None), ("Tidal modelling", None),
])
def test_a_listed_skill_is_matched_to_its_term_as_a_whole(item, name):
    assert terms.called(item) == name


def test_only_names_of_things_count_as_tools_in_a_sentence():
    assert set(terms.tools("Wrote the checklist with kubernetes, terraform, pandas and docker")) == {"Kubernetes", "Terraform", "pandas", "Docker"}
    assert terms.tools("Cut rework, trained staff on scheduling and sales, and fixed the inventory count") == []


def test_every_narrower_term_belongs_to_a_known_one():
    vocabulary = terms.vocabulary()
    assert not [name for name in terms.narrower() if name not in vocabulary]


@pytest.mark.parametrize("skill, said, ok", [
    ("scheduling", "Scheduled patients", True), ("Tutoring", "Tutored 12 freshmen", True), ("Kubernetes", "Ran a cluster", False), ("C/C++", "Wrote C and C++ drivers", True),
    ("Python/Java", "Wrote it in Python", False), ("Linux", "Ran 4 Ubuntu servers", True), ("tidal modelling", "Modelled the tidal range", True), ("payroll", "Paid 4 people", False),
])
def test_a_skill_is_proven_by_its_name_a_narrower_tool_or_the_same_ordinary_words(skill, said, ok):
    assert terms.proven(skill, [said]) is ok


@pytest.mark.parametrize("text, names", [
    ("Experience with SQL, Snowpark and Dagster", ["Snowpark", "Dagster"]), ("Volunteered with the Boy Scouts in May", ["Boy Scouts"]), ("Shift trainer, Stanford PhD", ["Stanford PhD"]),
    ("Fixed it. Then Dana left", ["Dana"]), ("Interned at Google on Tuesdays", ["Google"]), ("Worked at Acme on Tuesdays", []), ("Cared for ICU patients in the U.S. Army", []),
    ("Built a Foobar-based rig", ["Foobar"]), ("Self-taught, on-call and part-time", []),
    ("Sent readings over Wi-Fi Direct", ["Wi-Fi Direct"]), ("Drove an E-Ink panel and a Zig-Bee hub", ["E-Ink", "Zig-Bee"]),
    ("Filed X-ray images and printed T-shirts", []), ("Backed up the SQL-Dumper files", ["Dumper"]),
])
def test_names_nobody_recorded_are_found(text, names):
    assert terms.strangers(text, ["Clerk, Acme", "intensive care unit", "US Army", "SQL"]) == names


@pytest.mark.parametrize("text, titled", [("Regional Operations Director", True), ("New Hire Training and Daily Coffee Operations", True), ("Operations manager, multi-site clinics", False), ("Shift trainer, Stanford PhD", False)])
def test_a_headline_in_title_case_is_recognised(text, titled):
    assert terms.title_case(text) is titled
