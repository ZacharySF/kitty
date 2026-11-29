"""The owner's terms-of-service authorization: which required consent boxes kitty may tick."""
from dataclasses import replace

import pytest

from kitty.config import _inert_config
from kitty.core.apply.fields import FormField, accepted_terms, plan_for


def box(label: str, option: str = "", *, required: bool = True, kind: str = "checkbox", options=None) -> FormField:
    return FormField(key="k", kind=kind, label=label, required=required,
                     options=tuple(options) if options is not None else (option or label,), option_keys=("o",))


def config(accept: bool):
    base = _inert_config(("applyai",))
    return replace(base, apply=base.apply.model_copy(update={"accept_application_terms": accept}))


@pytest.mark.parametrize("label,option", [
    ("Terms and Conditions*", "By submitting, you declare that you have read, understood, and accepted the terms in this policy"),
    ("I agree to the Terms of Service", ""),
    ("I have read and accept the Privacy Policy", ""),
    ("Privacy Notice", "I acknowledge the Applicant Privacy Notice"),
    ("I consent to the processing of my personal data for this application", ""),
    ("Datenschutzerklärung", "Ich habe die Datenschutzerklärung gelesen"),
])
def test_required_terms_and_privacy_boxes_are_accepted(label, option):
    assert accepted_terms(box(label, option))


@pytest.mark.parametrize("label", [
    "I certify that the information I have provided is true and complete",
    "I agree to the Terms of Service and certify that my answers are accurate",   # terms + certification
    "By typing my name I provide my electronic signature and accept the Terms of Use",
    "I authorize a background check as described in the Privacy Notice",
    "I consent to a credit check and drug screening",
    "I agree to receive marketing emails under the Privacy Policy",
    "I agree to receive SMS / text messages about my application (Terms of Service apply)",
    "Join our talent community (Privacy Policy)",
    "Keep my data to consider me for future opportunities per the Privacy Notice",
    "I waive my right to a jury trial under the Terms and Conditions",
    "I agree to the Arbitration Agreement",
    "Share my information with third parties under the Privacy Policy",
    "I attest that I have read the Terms and Conditions",
    "I agree",                                                                     # no terms named at all
])
def test_everything_the_owner_keeps_is_never_accepted(label):
    assert not accepted_terms(box(label))


def test_only_a_required_single_checkbox_counts():
    assert not accepted_terms(box("I agree to the Terms of Service", required=False))
    assert not accepted_terms(box("Do you accept the Terms of Service?", kind="radio", options=("Yes", "No")))
    assert not accepted_terms(box("Terms of Service", options=("Accept", "Marketing emails")))


def test_the_switch_decides_and_the_tick_is_logged_as_a_consent_ruling():
    terms = box("I agree to the Terms of Service")
    assert plan_for(terms, config(False)) is None
    planned = plan_for(terms, config(True))
    assert planned is not None and planned.candidates == ("Yes",)
    assert planned.source == "consent_ruling:terms"
    assert plan_for(box("I certify my answers are true"), config(True)) is None
