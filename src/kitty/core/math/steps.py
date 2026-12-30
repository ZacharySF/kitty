"""The steps of a worked problem, worked out again: with his numbers, to see that they give his results, and with others.

A problem is ``{"given": [{"name", "value", "keep"}], "steps": [{"name", "expr", "value"}]}`` (:mod:`kitty.core.rika.hand_solve`):
a step is an expression in the names before it. An expression is read by Python's own parser and built up from the few
things listed here; nothing of it is ever run. Values are text, because how many places he wrote says how exact he was.

Both jobs run in the worker of :mod:`kitty.core.math.cas`, which a timeout can kill.
"""
from __future__ import annotations

import ast
import itertools
import math
import random
import re
from decimal import ROUND_HALF_EVEN, Decimal, InvalidOperation

import sympy

MOST_TEXT = 400
#: A power no problem on paper has.
HIGHEST = 400
_DECIMAL = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")
_FUNCTIONS = {"sqrt": sympy.sqrt, "sin": sympy.sin, "cos": sympy.cos, "tan": sympy.tan, "asin": sympy.asin, "acos": sympy.acos, "atan": sympy.atan,
              "sinh": sympy.sinh, "cosh": sympy.cosh, "tanh": sympy.tanh, "ln": sympy.log, "log10": lambda x: sympy.log(x, 10), "exp": sympy.exp,
              "abs": sympy.Abs, "factorial": sympy.factorial}
#: ``integrate(f, x, a, b)``, ``summation(f, n, a, b)`` and ``diff(f, x, at)``: the second is a letter of their own.
_BOUND = {"integrate": 4, "summation": 4, "diff": 3}
_CONSTANTS = {"pi": sympy.pi, "e": sympy.E}
#: What no number can be called; his own e or pi goes before the constant.
RESERVED = frozenset(_FUNCTIONS) | frozenset(_BOUND)
#: Other numbers are tried so often until all results make sense.
TRIES = 60


class Unreadable(ValueError):
    """Not an expression of the kind above."""


def _number(text: str) -> sympy.Rational:
    return sympy.Rational(text.replace("_", ""))


def read(text: str, names: dict) -> sympy.Expr:
    """``text`` as SymPy has it, with a value for each of its names."""
    if not isinstance(text, str) or len(text) > MOST_TEXT:
        raise Unreadable("too long")
    text = text.strip().replace("^", "**")
    try:
        tree = ast.parse(text, mode="eval").body
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        raise Unreadable(text) from None

    def build(node, own):
        match node:
            case ast.Constant(value=int() | float()) if not isinstance(node.value, bool):
                return _number(ast.get_source_segment(text, node))
            case ast.Name(id=name):
                if name in own:
                    return own[name]
                if name in _CONSTANTS:
                    return _CONSTANTS[name]
            case ast.UnaryOp(op=ast.USub(), operand=inner):
                return -build(inner, own)
            case ast.UnaryOp(op=ast.UAdd(), operand=inner):
                return build(inner, own)
            case ast.BinOp(left=left, op=op, right=right):
                a, b = build(left, own), build(right, own)
                match op:
                    case ast.Add():
                        return a + b
                    case ast.Sub():
                        return a - b
                    case ast.Mult():
                        return a * b
                    case ast.Div() if b != 0:
                        return a / b
                    case ast.Pow() if not b.is_number or abs(b.evalf(8)) <= HIGHEST:
                        return a ** b
            case ast.Call(func=ast.Name(id=name), args=args, keywords=[]) if name in _FUNCTIONS and len(args) == 1:
                return _FUNCTIONS[name](build(args[0], own))
            case ast.Call(func=ast.Name(id=name), args=[inner, ast.Name(id=letter), *ends], keywords=[]) if _BOUND.get(name) == 2 + len(ends):
                symbol = sympy.Symbol(letter, real=True)
                inner, ends = build(inner, {**own, letter: symbol}), [build(end, own) for end in ends]
                if name == "diff":
                    return sympy.diff(inner, symbol).subs(symbol, ends[0])
                return (sympy.integrate if name == "integrate" else sympy.summation)(inner, (symbol, *ends))
        raise Unreadable(ast.dump(node)[:80])

    return build(tree, names)


def _real(value: sympy.Expr) -> float:
    number = complex(value.evalf(30))
    if number != number or abs(number.imag) > 1e-12 * max(1.0, abs(number.real)) or math.isinf(number.real):
        raise Unreadable("no real number")
    return number.real


def _place(text: str) -> Decimal:
    """What one unit in the last place he wrote is worth: 0.01 of 4.50, 100 of 11800, 1 of 300."""
    number = Decimal(text)
    digits, exponent = "".join(map(str, number.as_tuple().digits)), number.as_tuple().exponent
    zeros = len(digits) - len(digits.rstrip("0"))
    if exponent == 0 and zeros and len(digits) - zeros >= 2:
        exponent = zeros
    return Decimal(1).scaleb(exponent)


def fits(value: float, his: str) -> bool:
    """Whether `value`, rounded or cut off as he wrote it, is his."""
    if not _DECIMAL.fullmatch(his):
        want = _real(read(his, {}))
        return abs(value - want) <= 1e-9 * max(1.0, abs(want))
    want, unit = float(his), float(_place(his))
    off = value - want
    return abs(off) <= unit * (0.5 + 1e-9) or (unit < 1 and 0 < off * (1 if want >= 0 else -1) < unit)


def _names(expr: str) -> set[str]:
    return {node.id for node in ast.walk(ast.parse(expr.strip().replace("^", "**"), mode="eval")) if isinstance(node, ast.Name)}


def _chain(given: dict[str, str], steps: list[dict]) -> dict[str, sympy.Expr]:
    values = {name: read(value, {}) for name, value in given.items()}
    for step in steps:
        values[step["name"]] = read(step["expr"], values)
    return {step["name"]: values[step["name"]] for step in steps}


def right(problem: dict) -> bool:
    """Whether its steps give his results from his numbers, each from the rounded results before it or from the exact ones,
    and whether what was given is really what they are worked out from."""
    given, steps = {one["name"]: one["value"] for one in problem["given"]}, problem["steps"]
    exact = _chain(given, steps)
    his = {step["name"]: read(step["value"], {}) for step in steps}
    base = {name: read(value, {}) for name, value in given.items()}
    known = [value for value in [*given.values(), *(step["value"] for step in steps)] if _DECIMAL.fullmatch(value)]
    for at, step in enumerate(steps):
        if _written_in(step["expr"], known):
            return False
        before = sorted(_names(step["expr"]) & {one["name"] for one in steps[:at]})
        ways = itertools.product((exact, his), repeat=len(before)) if len(before) <= 4 else [(exact,) * len(before), (his,) * len(before)]
        if not any(_fits_from(step, {**base, **{name: way[name] for name, way in zip(before, chosen)}}) for chosen in ways):
            return False
    # Every number that is changed has to change something.
    for one in problem["given"]:
        if not one["keep"] and _DECIMAL.fullmatch(one["value"]) and not _matters(one["name"], given, steps, exact):
            return False
    return any(not one["keep"] and _DECIMAL.fullmatch(one["value"]) for one in problem["given"])


def _fits_from(step: dict, values: dict) -> bool:
    try:
        return fits(_real(read(step["expr"], values)), step["value"])
    except (Unreadable, ArithmeticError, TypeError):
        return False


def _digits(text: str) -> str:
    return "".join(map(str, Decimal(text).as_tuple().digits)).strip("0")


def _written_in(expr: str, known: list[str]) -> bool:
    """Whether one of his numbers stands in a step as itself, so that it would stay when it is changed. A power of ten or a
    single digit says nothing."""
    own = {_digits(text) for text in known}
    return any(len(_digits(text)) > 1 and _digits(text) in own for text in _DECIMAL.findall(re.sub(r"[A-Za-z_]\w*", " ", expr)))


def _matters(name: str, given: dict[str, str], steps: list[dict], exact: dict) -> bool:
    moved = _chain({**given, name: f"({given[name]})*1.0625+0.001"}, steps)
    return any(not math.isclose(_real(moved[step["name"]]), _real(exact[step["name"]]), rel_tol=1e-9) for step in steps)


def _other(text: str, rng: random.Random) -> str:
    """Another number of the same size, with as many places."""
    number = Decimal(text)
    if number == 0:
        return text
    if number == number.to_integral_value() and abs(number) < 10 and "." not in text and "e" not in text.lower():
        own = int(abs(number))
        return str((1 if number > 0 else -1) * rng.choice([one for one in range(2, 10) if one != own and abs(one - own) <= 4]))
    mantissa, _, power = text.lower().partition("e")
    unit, value = _place(mantissa), Decimal(mantissa)
    for _ in range(20):
        factor = Decimal(str(round(rng.uniform(0.72, 1.34), 4)))
        new = (value * factor / unit).quantize(Decimal(1), ROUND_HALF_EVEN) * unit
        if new != value and new != 0 and abs(new / value - 1) > Decimal("0.03"):
            shown = format(new.quantize(Decimal(1).scaleb(min(0, value.as_tuple().exponent))), "f")
            return shown + (f"e{power}" if power else "")
    return str(value + unit) + (f"e{power}" if power else "")


def _as_his(value: sympy.Expr, his: str) -> str:
    """A result as he would have written it: with as many figures, or exact where his was."""
    if not _DECIMAL.fullmatch(his):
        exact = sympy.nsimplify(value) if value.is_Rational else sympy.simplify(value)
        if exact.has(sympy.Integral, sympy.Sum, sympy.Float) or exact.count_ops() > 12:
            return _figures(_real(value), 4)
        return f"${sympy.latex(exact)}$" if not exact.is_Integer else str(exact)
    unit, number, now = _place(his), Decimal(his), _real(value)
    counted = number == number.to_integral_value() and "." not in his
    if counted and _place(his) == 1 and math.isclose(now, round(now), rel_tol=1e-12):
        return str(round(now))
    # 320 may be two figures or three: less than three of a whole number would hide what comes out.
    return _figures(now, max(3 if counted else 2, number.adjusted() - unit.adjusted() + 1) if number else 2)


def _figures(value: float, figures: int) -> str:
    if value == 0:
        return "0"
    number = Decimal(repr(value))
    rounded = number.quantize(Decimal(1).scaleb(number.adjusted() - figures + 1), ROUND_HALF_EVEN)
    if -5 <= rounded.adjusted() < 7:
        return format(rounded, "f")
    return shown(f"{rounded.scaleb(-rounded.adjusted())}e{rounded.adjusted()}")


def shown(text: str) -> str:
    """``6.4e5`` as it is written: with a power of ten between dollar signs."""
    mantissa, _, power = text.lower().partition("e")
    return f"${mantissa}\\times10^{{{int(power)}}}$" if power and _DECIMAL.fullmatch(text) else text


def renewed(problem: dict, seed: str) -> dict | None:
    """The problem with other numbers, ``{"given": {name: text}, "results": [text, …]}``; None when no numbers near his make sense.
    `seed`: the same one gives the same numbers again."""
    given, steps, rng = {one["name"]: one["value"] for one in problem["given"]}, problem["steps"], random.Random(seed)
    free = [one["name"] for one in problem["given"] if not one["keep"] and _DECIMAL.fullmatch(one["value"]) and Decimal(one["value"]) != 0]
    was = {name: _real(value) for name, value in _chain(given, steps).items()}
    for _ in range(TRIES):
        new = {**given, **{name: _other(given[name], rng) for name in free}}
        try:
            values = _chain(new, steps)
            if all(_makes_sense(_real(values[step["name"]]), was[step["name"]], step.get("unit", "")) for step in steps):
                return {"given": {name: shown(value) for name, value in new.items()}, "changed": free, "results": [_as_his(values[step["name"]], step["value"]) for step in steps]}
        except (Unreadable, ArithmeticError, TypeError, InvalidOperation):
            continue
    return None


def _makes_sense(now: float, was: float, unit: str) -> bool:
    """Of the same sign and about the size his was; a share of the whole stays one."""
    if was == 0:
        return abs(now) < 1e3
    return now * was > 0 and 0.2 < now / was < 5 and not (unit.strip() == "%" and abs(was) <= 100 < abs(now))
