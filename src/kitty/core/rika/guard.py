"""What Rika may read on this computer, and what never reaches a model.

The one place that decides, for every tool that reads files or the coding agents' chats
(:mod:`~kitty.core.rika.file_tools`, :mod:`~kitty.core.rika.chat_tools`) and for the links
in her replies:

* **where**: the home folder and mounted drives, after following links. A link from there into
  the Nix store is followed too, since that is how NixOS keeps a person's settings;
* **locked files**: keys, sign-ins, browser profiles, password stores and rika!'s own data, by
  their path, by where a link leads and by how their content begins. They are named with a reason,
  never opened for her and never searched;
* **blanked text**: what looks like a key or a password inside any other text becomes
  ``[blanked]`` (:func:`blank`) before a model sees it.
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from urllib.parse import quote, unquote

from kitty.core.rika.tools import ToolError

BLANKED = "[blanked]"
#: File systems of a disk; the others (a network share, a fuse mount) can be read but are never searched.
DISKS = frozenset({"ext2", "ext3", "ext4", "btrfs", "xfs", "f2fs", "zfs", "bcachefs", "ntfs", "ntfs3", "fuseblk", "exfat", "vfat", "hfsplus", "apfs"})
_DRIVES = ("/run/media", "/media", "/mnt")
_STORE = Path("/nix/store")

_KEYS = "it holds keys"
_SIGN_IN = "it holds sign-ins"
_BROWSER = "it is a browser's profile"
_OURS = "it is rika!'s own data; Rika's other tools read it"
#: Folders (or files) that are locked wherever they are, a backup on a drive included.
_FOLDERS: tuple[tuple[tuple[str, ...], str], ...] = tuple((tuple(path.split("/")), why) for why, paths in {
    _KEYS: (".ssh", ".gnupg", ".password-store", "keyrings", "kwalletd", ".pki", ".aws", ".azure", ".kube", ".config/gcloud", ".config/sops",
            ".config/age", ".docker/config.json", ".config/gh/hosts.yml", ".config/1password", ".config/bitwarden", ".config/keepassxc", ".private"),
    _BROWSER: (".mozilla", ".librewolf", ".zen", ".waterfox", ".floorp", ".thunderbird", ".config/chromium", ".config/google-chrome",
               ".config/google-chrome-beta", ".config/google-chrome-unstable", ".config/bravesoftware", ".config/vivaldi", ".config/microsoft-edge",
               ".config/opera", ".config/zen", ".config/mozilla", "snap/firefox", "snap/chromium", ".omp/browser-profiles", ".omp/browser-relay", ".omp/puppeteer"),
    _SIGN_IN: (".omp/run", ".claude.json"),
}.items() for path in paths)
#: What marks the folder it is in, and all below, as a browser's profile (an Electron app keeps the same files).
_PROFILE = ("cookies.sqlite", "key4.db", "logins.json", "Login Data", "Cookies", "Network/Cookies")
_SSH_OPEN = re.compile(r"config|config\.d|known_hosts2?|authorized_keys|.+\.pub", re.I)
_NAMES: tuple[tuple[re.Pattern[str], str], ...] = tuple((re.compile(pattern, re.I), why) for pattern, why in (
    (r"(?!.*\.(?:example|sample|template|dist|defaults)$)(?:.*\.env|\.env(?:\..+|rc)?)", _KEYS),
    (r".+\.(?:pem|key|p12|pfx|jks|keystore|kdbx?|ppk)", _KEYS),
    (r"id_[^.]+|id_(?:rsa|dsa|ecdsa|ed25519|xmss)(?:_sk)?(?!\.pub$).*", _KEYS),
    (r"\.?(?:netrc|pgpass|git-credentials|npmrc|pypirc|my\.cnf|htpasswd|vault-token|boto|s3cfg)|_netrc|wallet\.dat", _SIGN_IN),
    (r"\.?credentials?(?:\.\w+)?|auth\.(?:json|db)|client_secret.*\.json|service[-_]?account.*\.json", _SIGN_IN),
    (r"(?:.*[._-])?(?:token|credentials?|secrets?|cookies)\.(?:json|ya?ml|toml|txt|ini|db|sqlite)", _SIGN_IN),
    (r"login data.*|logins\.json|key[34]\.db|cert[89]\.db|cookies(?:\.sqlite)?(?:-\w+)?", _SIGN_IN),
    (r"\.?mcp\.json|mcp_config\.json|claude_desktop_config\.json", "it can hold the keys of tools"),
))
_AGENT_DATABASE = re.compile(r".+\.db(?:-\w+|\..+)?", re.I)
_PRIVATE_KEY = r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----"
_KEY_FILE = re.compile(rf"{_PRIVATE_KEY}|\APuTTY-User-Key-File-|AGE-SECRET-KEY-1")
_SIGN_IN_FILE = re.compile(r"\A\s*\{(?s:.*?)\"(?:refresh_?token|access_?token|private_key|client_secret)\"\s*:\s*\"", re.I)
_COOKIE_FILE = re.compile(r"\A# (?:Netscape )?HTTP Cookie File")


# Where ----------------------------------------------------------------------------

def home() -> Path:
    return Path.home()


def drives() -> list[tuple[Path, bool]]:
    """Mounted drives a person sees, and whether each is a disk (a search goes only there)."""
    found = []
    try:
        lines = Path("/proc/self/mounts").read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    for line in lines:
        _, where, kind, *_ = line.split(" ")
        path = Path(re.sub(r"\\(\d{3})", lambda code: chr(int(code[1], 8)), where))
        if any(path != Path(top) and path.is_relative_to(top) for top in _DRIVES) or (path != home() and path.is_relative_to(home())):
            found.append((path, kind in DISKS))
    return found


def place(text: str) -> Path:
    """The path a person or a model means: ``~`` is home, and so is where a bare name begins."""
    text = text.strip()
    if text == "~" or text.startswith("~/"):
        text = str(home()) + text[1:]
    return Path(os.path.abspath(home() / text))


def shown(path: Path | str) -> str:
    """A path as it is shown: ``~/notes/plan.md``."""
    path = Path(path)
    return "~" if path == home() else f"~/{path.relative_to(home())}" if path.is_relative_to(home()) else str(path)


def _within(path: Path, tops) -> bool:
    return any(path.is_relative_to(top) for top in tops)


def why_locked(path: Path, workspace: Path) -> str | None:
    """Why a path is locked, by its names alone; None when it is not."""
    parts = [part.casefold() for part in path.parts]
    for folder, why in _FOLDERS:
        for at in range(len(parts) - len(folder) + 1):
            if tuple(parts[at:at + len(folder)]) == folder:
                rest = parts[at + 1:]
                if folder == (".ssh",) and rest and _SSH_OPEN.fullmatch(rest[0]):
                    break
                return why
    if ".omp" in parts and _AGENT_DATABASE.fullmatch(path.name) or (".claude" in parts or ".codex" in parts) and path.suffix == ".db":
        return "it is an agent's own database, sign-ins included"
    # rika!'s workspace may be a checkout of its source, which is not locked.
    if _within(path, (workspace / name for name in ("data", "resumes", "config", ".cache", ".env"))):
        return _OURS
    return next((why for pattern, why in _NAMES if pattern.fullmatch(path.name)), None)


def _in_profile(path: Path) -> bool:
    """Whether a folder above the path is a browser's profile, by the files such a profile has."""
    for folder in path.parents:
        if folder == home() or not _within(folder, (home(), *_DRIVES)):
            return False
        if any((folder / mark).is_file() for mark in _PROFILE):
            return True
    return False


def locked(path: Path, workspace: Path) -> str | None:
    """Why this existing path is locked: by its own path, and by where its links lead."""
    real = Path(os.path.realpath(path))
    workspace = Path(os.path.realpath(workspace))
    for one in dict.fromkeys((path, real)):
        if why := why_locked(one, workspace):
            return why
    return _BROWSER if _in_profile(real) else None


class Locked(ToolError):
    """The file is there and stays closed; the message says why."""


def check(path: Path, workspace: Path) -> Path:
    """The real path of something Rika may read; ToolError when it is elsewhere, missing or locked."""
    real = Path(os.path.realpath(path))
    tops = [Path(os.path.realpath(home())), *(drive for drive, _ in drives())]
    if not _within(path, (home(), *tops)) or not (_within(real, tops) or real.is_relative_to(_STORE)):
        raise ToolError(f"{shown(path)} is outside the home folder and the mounted drives")
    if why := locked(path, workspace):
        raise Locked(f"{shown(path)} is locked: {why}")
    if not real.exists():
        raise ToolError(f"There is no {shown(path)}")
    if not (real.is_file() or real.is_dir()):
        raise ToolError(f"{shown(path)} is not a file or a folder")
    return real


def locked_content(head: str) -> str | None:
    """Why a file that begins like this is locked, whatever it is called."""
    if _KEY_FILE.search(head[:1024]):
        return "it is a private key"
    if _SIGN_IN_FILE.match(head[:4096]) or _COOKIE_FILE.match(head):
        return _SIGN_IN
    return None


def closed(workspace: Path, *, inside: bool) -> list[Path]:
    """Folders a search stays out of: programs' own, and the agents' logs, which have their own search; `inside`
    files also the locked ones. By name a key is found, and said to be locked."""
    top = home()
    return [*(top.joinpath(*folder) for folder, why in _FOLDERS if inside or why == _BROWSER), top / ".config/BraveSoftware", workspace / "data",
            *((workspace / "resumes", workspace / "config") if inside else ()),
            top / ".omp/agent/sessions", top / ".omp/agent/blobs", top / ".omp/logs", top / ".omp/cache", top / ".omp/agent/cache",
            top / ".claude/projects", top / ".codex/sessions", top / ".local/share/containers", top / ".local/share/flatpak"]


# What is blanked --------------------------------------------------------------------

#: Keys that say themselves what they are.
_TOKENS = re.compile(r"""(?x)
    \bsk-(?:ant|or|proj|svcacct|admin)?-?[A-Za-z0-9_-]{16,} | \b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,} | \bwhsec_[A-Za-z0-9+/=]{16,}
  | \bgh[pousr]_[A-Za-z0-9]{20,} | \bgithub_pat_[A-Za-z0-9_]{20,} | \bglpat-[A-Za-z0-9_-]{16,} | \bxox[a-z]-[A-Za-z0-9-]{10,}
  | \b(?:AKIA|ASIA)[A-Z0-9]{16}\b | \bAIza[A-Za-z0-9_-]{30,} | \bGOCSPX-[A-Za-z0-9_-]{16,} | \bya29\.[A-Za-z0-9._-]{16,} | \b1//0[A-Za-z0-9_-]{20,}
  | \bhf_[A-Za-z0-9]{20,} | \bnpm_[A-Za-z0-9]{20,} | \bpypi-[A-Za-z0-9_-]{20,} | \bdop_v1_[a-f0-9]{20,} | \btskey-[A-Za-z0-9-]{16,}
  | \bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,} | \bAGE-SECRET-KEY-1[A-Z0-9]{20,} | \beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*
""")
_KEY_BLOCK = re.compile(rf"{_PRIVATE_KEY}.*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----|\Z)", re.S)
_HEADER = re.compile(r"\b(bearer|basic)\s+(?=\S*\d)[A-Za-z0-9._~+/=-]{12,}", re.I)
_IN_ADDRESS = re.compile(r"(\b[a-z][a-z0-9+.-]*://)[^\s/@:\"']*:[^\s/@\"']+@", re.I)
_NAMED = re.compile(r"""(?ix)
    ( (?:pass(?:word|wd|phrase)|pwd) | (?:api|access|private|secret|auth|encryption|signing|session)[_-]?(?:key|token) | secret | token | [_-]key )
    ( s?\\?["'`]? \s* (?: => | := | [:=] ) \s* )
    ( \\?"[^"\n]{4,}?\\?" | '[^'\n]{4,}' | `[^`\n]{4,}` | [^\s"'`,;(){}\[\]<>]{6,} )
""")
#: A value that is only a name: `token = request.token`, `password: string`.
_NAME_ONLY = re.compile(r"\$?[A-Za-z_]+(?:[._-][A-Za-z_]+)*[.!?]?|\$\w+|\*+|\.+|[x*]+")
#: Lines around a passage that are looked at with it: a key block may begin above it.
MARGIN = 400


def _named(found: re.Match[str]) -> str:
    name, middle, value = found.groups()
    bare = value.strip("\\\"'`")
    quoted = bare != value
    if name.lower().startswith(("pass", "pwd")):
        secret = quoted and " " not in bare or not _NAME_ONLY.fullmatch(bare)
    else:
        secret = len(bare) >= 12 and " " not in bare and any(char.isdigit() for char in bare) and not re.fullmatch(r"[\d.,:/-]+", bare)
    if not secret or BLANKED in value:
        return found[0]
    return f"{name}{middle}{value.replace(bare, BLANKED)}"


def _own() -> list[str]:
    """The keys this process was started with."""
    return [value for name, value in os.environ.items() if len(value) >= 8 and re.search(r"TOKEN|SECRET|PASSWORD|API_KEY", name.upper())]


def blank(text: str) -> str:
    """The text with everything that looks like a key, a token or a password blanked; its lines stay where they are."""
    text = _KEY_BLOCK.sub(lambda block: BLANKED + "\n" * block[0].count("\n"), text)
    for value in _own():
        text = text.replace(value, BLANKED)
    text = _TOKENS.sub(BLANKED, text)
    text = _IN_ADDRESS.sub(rf"\1{BLANKED}@", text)
    text = _HEADER.sub(rf"\1 {BLANKED}", text)
    return _NAMED.sub(_named, text)


def blank_lines(lines: list[str], start: int, end: int) -> list[str]:
    """``lines[start:end]`` blanked, looking at the lines around them too."""
    first = max(0, start - MARGIN)
    around = blank("\n".join(lines[first:end + MARGIN])).split("\n")
    return around[start - first:end - first]


# Links ------------------------------------------------------------------------------

#: A place a reply may point to: a file and a line, or a line of an agent's chat.
LINK = re.compile(r"\[([^\]\n]{1,300})\]\(((?:file|chat):[^)\s]{1,2000})\)")


def _label(text: str) -> str:
    return re.sub(r"[\[\]\s]+", " ", text).strip()[:120] or "Untitled"


def file_link(path: Path, line: int | None = None, unit: str = "line") -> str:
    label = _label(path.name + (f", {unit} {line}" if line else ""))
    return f"[{label}](file:{quote(shown(path), safe='/~')}{f'#{line}' if line else ''})"


def chat_link(agent: str, ident: str, title: str, day: str, line: int | None = None, subagent: str = "") -> str:
    where = f"{agent}/{ident}" + (f"/{quote(subagent, safe='')}" if subagent else "")
    return f"[{_label(title)[:80]}, {day}](chat:{where}{f'#{line}' if line else ''})"


def linked_file(target: str) -> Path:
    """The path a ``file:`` link leads to."""
    return place(unquote(target.removeprefix("file:").split("#", 1)[0]))


def targets(text: str) -> set[str]:
    """Where the links in a text lead, without the line."""
    return {found[2].split("#", 1)[0] for found in LINK.finditer(text)}


def honest(text: str, known: set[str]) -> str:
    """A reply whose links lead only to what a tool returned; any other keeps its words."""
    return LINK.sub(lambda found: found[0] if found[2].split("#", 1)[0] in known else found[1], text)
