"""Figures: what a written number means, and when a record backs it."""
import pytest

from kitty.core.resume.amounts import amounts, unbacked


def missing(claim: str, record: str) -> list[str]:
    return [amount.shown for amount, _ in unbacked(claim, record)]


@pytest.mark.parametrize("claim, record", [
    ("Served 5M regulars", "Served 5 regulars"), ("Served 5 million regulars", "Served 5 regulars"), ("Handled a $96M budget", "Handled a cash box of $96"),
    ("Handled $96K", "Handled $96"), ("Trained seventy hires", "Trained 35 hires"), ("Trained ninety hires", "Trained 35 hires"), ("Raised sales by seventy percent", "Raised sales"),
    ("Served thousands of customers", "Served customers"), ("Saved millions", "Saved $4,000"), ("Worked with dozens of volunteers", "Worked with 9 volunteers"),
    ("Quadrupled sales", "Raised sales"), ("Halved waste", "Cut waste"), ("Raised output tenfold", "Raised output"),
    ("Cut current from 410 mA to 38 mA", "Cut current from 410 µA to 38 µA"), ("Held 5 V", "Held 5 A"), ("Finished in 6 months", "Finished in 6 weeks"),
    ("Served over 300 customers", "Served about 300 customers"), ("Served more than 300 customers", "Served up to 300 customers"), ("Served 300+ customers", "Served about 300 customers"),
    ("Served over 300 customers", "Served 300 customers"), ("Served over 300 customers", "Served 900 customers"), ("About 300 customers", "Served 200 customers"),
    ("With 12 years in coffee", "Calibrated 12 gauges"), ("Cut waste 50%", "Fed 50 people"), ("Raised $40k", "Served 40k people"), ("Took 8 weeks", "Took 8 months"),
    ("Served hundreds of guests", "Opened alone in spring 2025"), ("Served over 2000 guests", "Opened in 2025"), ("Took first place", "Took a place"), ("Took 1st of 5", "One of 5 teams"), ("Cut it by 40%", "Cut it"), ("Ran 5 of them", "Ran a few, 50 of them"),
])
def test_a_figure_the_record_does_not_hold_is_found(claim, record):
    assert missing(claim, record)


@pytest.mark.parametrize("claim, record", [
    ("Trained 35 hires", "Trained thirty-five hires"), ("Trained thirty-five hires", "Trained 35 hires"), ("Trained two hundred hires", "Trained 200 hires"),
    ("Trained 1,250 hires", "Trained one thousand two hundred and fifty hires"), ("Cut waste by half", "Cut waste by 50%"), ("Halved waste", "Waste went from 8 kg to 4 kg a day"),
    ("Doubled output", "Output went from 200 to 400 a week"), ("Passed 3 audits with zero findings", "Passed 3 audits with no findings"), ("Cut load time to 1.8 s", "Cut load time to 1800 ms"),
    ("Ran a 90-minute class", "Ran a class of 1.5 hours"), ("Handled $1.2M", "Handled $1,200,000"), ("Handled $1.2 million", "Handled $1.2M"), ("Trained 40+ hires", "Trained over 40 hires"),
    ("Trained at least 40 hires", "Trained 40 hires"), ("Served over 300 customers", "Served 312 customers"), ("Served about 300 customers", "Served 312 customers"),
    ("Served nearly 300 customers", "Served 294 customers"), ("Served about 300 customers", "Served 300 customers"), ("Served 300 customers", "Served over 300 customers"),
    ("Tutored first-year students", "Tutored freshmen"), ("Checked the link first, then ran 5 trials", "Checked the link before 5 trials"), ("Ran 1 of 5 desks", "Ran one of 5 desks"),
    ("Finished 1st of 5", "Finished first of 5"), ("Won in October 2025", "Won on 2025-10-03"), ("Served thousands of customers", "Served 6,400 customers"),
    ("Served dozens of guests", "Served about 40 guests"), ("A dozen volunteers", "12 volunteers"), ("Opened one more desk", "Opened another desk"), ("Drove 100 m", "Drove 100 metres"),
    ("Cut time by 5% to 10%", "Cut time by 5–10%"), ("Cut it from 9 days to 4 days", "Went from 9 to 4 days"), ("Raised $400", "Raised 400 dollars"), ("Held 5 V", "Held 5 volts"),
    ("Cut time 50%", "Cut time 50 percent"), ("Closed at 9 p.m.", "Closed at 9"), ("Ran 5 of 9 lines", "Ran 5 of 9 lines"), ("Held 9-12 meetings", "Held 9–12 meetings"),
])
def test_the_same_figure_written_another_way_is_backed(claim, record):
    assert missing(claim, record) == []


@pytest.mark.parametrize("claim, record, dropped", [
    ("Served 300 customers", "Served about 300 customers", True), ("Served 300 customers", "Served up to 300 customers", True), ("Held 12 meetings", "Held 9–12 meetings", True),
    ("Served roughly 300 customers", "Served about 300 customers", False), ("Served 300 customers", "Served 300 customers", False), ("Served 300 customers or so", "Served about 300 customers", False),
    ("Served 300 customers", "Served over 300 customers", False), ("Streamed video over CAN at 30 frames", "Streamed video over CAN at 30 frames", False),
])
def test_an_estimate_stays_an_estimate(claim, record, dropped):
    from kitty.core.resume.amounts import firmer
    assert bool(firmer(claim, record)) is dropped


def test_a_figure_keeps_its_wording_unit_and_size():
    found = amounts("Cut current from 410 µA to about 38 µA in 3 weeks")
    assert [(a.shown, a.unit, a.hedge) for a in found] == [("410 µA", "A", ""), ("38 µA", "A", "about"), ("3 weeks", "s", "")]
    assert found[0].size == pytest.approx(410e-6)


def test_names_with_digits_do_not_become_figures():
    assert [a.shown for a in amounts("Wrote STM32F4 and ESP32 firmware with SHA-256, v2.1, H.264, 3D parts, part 123abc and a 5G modem")] == []
