"""New numbers for a problem he solved (kitty.core.rika.hand_solve, kitty.core.math.steps): with a stand-in for the model, whose
steps are sometimes wrong. What does not give his own results is never shown."""
from __future__ import annotations

import base64
import json

import pytest
from test_notes import front  # noqa: F401 - fixture
from test_rika_hand import OPUS, app, finished, models, page  # noqa: F401 - fixtures
from test_rika_loop import no_network  # noqa: F401 - fixture
from test_rika_pictures import png

from kitty import web_rika_hand as web
from kitty.core.math import steps
from kitty.core.rika import hand, hand_solve, omp
from kitty.web_server import APIError


def given(name, value, unit="", keep=False):
    return {"name": name, "value": value, "unit": unit, "keep": keep}


def step(name, expr, value, unit="", line=None):
    return {"name": name, "expr": expr, "value": value, "unit": unit, "line": line}


SHELL = {"text": "Shell and paper {both}, paper {paper}, {V} of gas at {T} and {P}. How much of the shell is CaCO\u2083?",
         "given": [given("both", "3.715", "g"), given("paper", "1.675", "g"), given("V", "375", "mL"), given("T", "72", "\u00b0F"), given("P", "1", "atm", True), given("R", "0.0821", "", True)],
         "steps": [step("m", "both-paper", "2.040", "g", 1), step("K", "(T-32)*5/9+273.15", "295", "K", 2), step("n", "P*(V/1000)/(R*K)", "0.01546", "mol", 3),
                   step("c", "n*100", "1.546", "g", 4), step("p", "c/m*100", "75.8", "%", 5)]}
LINES = [{"n": 1, "text": "mass shell = 3.715 - 1.675 = 2.040 g", "latex": None}, {"n": 2, "text": "", "latex": "T=(72-32)\\frac{5}{9}=22.2+273=295\\,K"},
         {"n": 3, "text": "", "latex": "n=\\frac{(1)(0.375)}{0.0821(295)}=0.01546"}, {"n": 4, "text": "375 mL, 1.546 g", "latex": None}, {"n": 5, "text": "", "latex": "\\frac{1.546}{2.040}(100)=75.8\\%"}]


# Working it out ----------------------------------------------------------------------------

@pytest.mark.parametrize(("value", "his", "is_his"), [
    (4.5, "4.50", True), (4.504, "4.50", True), (4.509, "4.50", True), (4.511, "4.50", False), (4.494, "4.50", False), (11756.25, "11800", True), (11700, "11800", False),
    (295.4, "300", False), (4.2, "5", False), (4.8, "4", False), (2.6666666666666665, "8/3", True), (2.67, "8/3", False), (1.5707963267948966, "pi/2", True), (-0.0156, "-0.0155", True), (640000.0, "6.4e5", True)])
def test_a_result_is_his_when_it_is_rounded_or_cut_off_as_he_wrote_it(value, his, is_his):
    assert steps.fits(value, his) is is_his


def test_the_steps_with_his_numbers_give_his_results():
    assert steps.right(SHELL)


@pytest.mark.parametrize("change", [
    {"expr": "(T-32)*5/9+274"}, {"expr": "(T-32)*9/5+273"}, {"expr": "(72-32)*5/9+273.15"}, {"value": "310"}, {"expr": "0*T+295.2"}])
def test_wrong_steps_wrong_results_and_numbers_that_would_stay_are_refused(change):
    other = json.loads(json.dumps(SHELL))
    other["steps"][1].update(change)
    assert not steps.right(other)


def test_a_number_that_changes_nothing_is_no_given():
    other = json.loads(json.dumps(SHELL))
    other["given"].append(given("z", "12.5"))
    assert not steps.right(other)


@pytest.mark.parametrize("expr", ["__import__('os').getcwd()", "a.b", "a[0]", "lambda: 1", "open('x')", "a if a else a", "9**9**9", "f'{a}'", "integrate(x, x, 0)", "[1]", "a == 1", "1/0", "x" * 500])
def test_nothing_but_arithmetic_is_read(expr):
    with pytest.raises((steps.Unreadable, ArithmeticError)):
        steps._real(steps.read(expr, {"a": steps.read("2", {})}))


def test_integrals_sums_and_slopes_are_worked_out():
    problem = {"given": [given("b", "3")], "steps": [step("A", "integrate(x**2, x, 0, b)", "9"), step("s", "diff(x**3, x, b)", "27"), step("q", "integrate(sqrt(x), x, 0, b)", "2*sqrt(3)")]}
    assert steps.right(problem)
    new = steps.renewed(problem, "one")
    b = int(new["given"]["b"])
    assert b != 3 and new["results"][1] == str(3 * b * b)


def test_new_numbers_are_like_his_and_their_results_are_right_and_the_same_seed_gives_them_again():
    seen = set()
    for turn in range(12):
        new = steps.renewed(SHELL, f"spot {turn}")
        assert new == steps.renewed(SHELL, f"spot {turn}")
        both, paper, volume, degrees = (float(new["given"][name]) for name in ("both", "paper", "V", "T"))
        assert (new["given"]["P"], new["given"]["R"]) == ("1", "0.0821") and set(new["changed"]) == {"both", "paper", "V", "T"}
        assert len(new["given"]["both"].split(".")[1]) == 3 and new["given"]["V"].isdigit()
        mass, kelvin = both - paper, (degrees - 32) * 5 / 9 + 273.15
        moles = volume / 1000 / (0.0821 * kelvin)
        want = [mass, kelvin, moles, moles * 100, moles * 100 / mass * 100]
        assert all(abs(float(text) / value - 1) < 0.006 for text, value in zip(new["results"], want)), (new, want)
        assert 0 < want[4] <= 100, "no shell is more than all of it"
        seen.add(new["given"]["both"])
    assert len(seen) > 8


def test_a_result_has_as_many_figures_as_his():
    problem = {"given": [given("m", "125", "g"), given("T", "22.5", "K"), given("c", "4.18", "", True)], "steps": [step("q", "m*c*T", "11800", "J")]}
    assert steps.right(problem)
    assert steps.renewed(problem, "x")["results"][0][-2:] == "00"
    series = {"given": [given("a", "100"), given("b", "220")], "steps": [step("R", "a+b", "320")]}
    assert any(not steps.renewed(series, str(turn))["results"][0].endswith("0") for turn in range(6)), "a sum of whole numbers is no round number"
    own = {"given": [given("e", "1.602e-19"), given("n", "25")], "steps": [step("q", "n*e", "4.0e-18")]}
    assert steps.right(own), "e is his before it is Euler's"
    area = {"given": [given("a", "0"), given("b", "4")], "steps": [step("A", "integrate(x**2, x, a, b)", "21.3")]}
    assert steps.right(area) and steps.renewed(area, "x")["changed"] == ["b"], "from 0 stays from 0"
    assert steps._figures(0.0154632, 3) == "0.0155" and steps._figures(6.4e8, 2) == "$6.4\\times10^{8}$" and steps._figures(20.0, 3) == "20.0"


# What the model says ------------------------------------------------------------------------

def test_what_the_model_says_is_taken_only_whole_and_only_with_numbers_that_were_read_there():
    assert hand_solve.problem_in(SHELL, LINES) == SHELL
    def but(**change):
        return hand_solve.problem_in({**json.loads(json.dumps(SHELL)), **change}, LINES)
    assert but(text="A shell of {m}?") is None, "it gives a result away"
    assert but(text="Shell and paper {both}.") is None, "what is changed has to be said"
    first = SHELL["given"][0]
    assert not first["keep"] and but(text=f"{SHELL['text']} It began with {first['value']}.") is None, "his old number is another problem"
    assert but(text=f"{SHELL['text']} Show that it is {SHELL['steps'][-1]['value']}.") is None, "his result is no question"
    assert but(given=[*SHELL["given"], given("x", "12.7", "", True)]) is None, "nobody read a 12.7"
    assert but(given=[*SHELL["given"], given("sin", "1", "", True)]) is None
    assert but(steps=[{**SHELL["steps"][0], "value": "2.041"}]) is None
    assert but(steps=[]) is None and hand_solve.problem_in("x", LINES) is None and hand_solve.problem_in({}, []) is None
    lost = [{**one, "line": 99} for one in SHELL["steps"]]
    assert all(one["line"] is None for one in but(steps=lost)["steps"])


def asks(page, turn=0, spot="a" * 16, lines=LINES):  # noqa: F811
    return {"page": page.number, "spot": spot, "picture": base64.b64encode(png()).decode(), "lines": lines, "turn": turn}


def test_a_problem_comes_back_with_other_numbers_and_is_asked_about_once(workspace, app, models, page):  # noqa: F811
    wrong = json.loads(json.dumps(SHELL))
    wrong["steps"][0]["expr"] = "both+paper"
    models.answers = {OPUS: "Here:\n" + json.dumps({"problems": [wrong, SHELL]})}
    first = finished(app, web.post(app, workspace.conn, web.PREFIX + "/problem", asks(page)))["result"]["problem"]
    assert first["of"] == 1, "the one whose steps are wrong is not there"
    assert first["text"] == SHELL["text"] and first["given"]["P"] == {"text": "1 atm", "changed": False} and first["given"]["both"]["changed"]
    assert [one["line"] for one in first["results"]] == [1, 2, 3, 4, 5] and first["results"][4]["text"].endswith(" %")
    again, other = (finished(app, web.post(app, workspace.conn, web.PREFIX + "/problem", asks(page, turn=turn)))["result"]["problem"] for turn in (0, 1))
    assert again == first and other["given"] != first["given"] and len(models.asked) == 1
    [body] = models.asked
    assert body["messages"][1]["content"][0]["text"].startswith("Read there:\n1: mass shell") and len(body["messages"]) == 2
    kept = workspace.conn.execute("SELECT problems FROM hand_problems").fetchall()
    assert len(kept) == 1 and len(json.loads(kept[0]["problems"])) == 1


def test_where_every_step_is_wrong_there_is_no_problem_and_it_is_not_asked_again(workspace, app, models, page):  # noqa: F811
    wrong = json.loads(json.dumps(SHELL))
    wrong["steps"][4]["expr"] = "m/c*100"
    models.answers = {OPUS: json.dumps({"problems": [wrong]})}
    for _ in range(2):
        assert finished(app, web.post(app, workspace.conn, web.PREFIX + "/problem", asks(page)))["result"] == {"problem": None}
    assert len(models.asked) == 1


def test_an_answer_that_is_none_is_asked_for_again_and_says_so_in_a_line(workspace, app, models, page):  # noqa: F811
    for answer in ("I cannot do that.", "{\"problems\": 3}", omp.OmpFailed("signed out")):
        models.answers = {OPUS: answer}
        task = finished(app, web.post(app, workspace.conn, web.PREFIX + "/problem", asks(page)))
        assert (task["status"], task["error"]) == ("failed", hand_solve.FAILED)
    assert workspace.conn.execute("SELECT COUNT(*) FROM hand_problems").fetchone()[0] == 0


def test_nothing_is_sent_while_handwriting_is_off_or_for_what_is_no_question(workspace, app, models, page):  # noqa: F811
    for bad in ({**asks(page), "spot": "x"}, {**asks(page), "lines": []}, {**asks(page), "turn": -1}, {**asks(page), "picture": "x"}, {**asks(page), "lines": [{"n": 1}]}):
        with pytest.raises(APIError) as refused:
            web.post(app, workspace.conn, web.PREFIX + "/problem", bad)
        assert refused.value.status == 400
    hand.allow(workspace.settings, False)
    with pytest.raises(APIError) as refused:
        web.post(app, workspace.conn, web.PREFIX + "/problem", asks(page))
    assert refused.value.status == 403 and models.asked == []


def test_the_demo_has_a_stand_in_that_is_believed_as_little():
    lines = [{"n": n, "text": "", "latex": latex} for n, latex in enumerate(["m=4.20\\,kg", "F=18.9\\,N", "a=\\frac{F}{m}=4.50\\,m/s^{2}", "F=ma"], 1)]
    [problem] = hand_solve.stand_in(lines)
    assert problem["text"] == "m = {m}, F = {F}. What is a?" and hand_solve.right_ones([problem], lines) == [problem]
    lines[2]["latex"] = "a=\\frac{F}{m}=4.90\\,m/s^{2}"
    assert hand_solve.right_ones(hand_solve.stand_in(lines), lines) == []
