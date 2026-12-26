"""Stage rika!'s pinned herdr release binary for the Terminal module's `herdr` pack.

The binary goes to desktop/.build/herdr/herdr, which scripts/build-packs.py packs as
`bin/herdr` with its Apache-2.0 licence (desktop/third_party/herdr/LICENSE; the upstream
release has no NOTICE file). Only a binary whose SHA-256 matches the pin
below is staged; upgrading herdr means changing the version and both digests here.

    python desktop/fetch_herdr.py [--from <already downloaded herdr-linux-*>]
"""
from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from pinned_program import download, matches, run, stage, verify

HERDR_VERSION = "0.9.5"
RELEASE = "https://github.com/herdrdev/herdr/releases/download/v{version}/{asset}"
#: Rust target triple -> (release asset, SHA-256 GitHub publishes for that asset).
PINS: dict[str, tuple[str, str]] = {
    "x86_64-unknown-linux-gnu": (
        "herdr-linux-x86_64", "14d9e8bc8b4a9e0118d77c32266f76d461f09b40342eb23752960bd89f59929d"),
    "aarch64-unknown-linux-gnu": (
        "herdr-linux-aarch64", "17d7536f2da50859523680ef279dffcac8e4a235f4e46fe8da6c2ec44141897c"),
}


def install(triple: str, folder: Path, fetch: Callable[[str], bytes] = download) -> Path:
    """Stage ``herdr`` in `folder`, verified against the pin."""
    if triple not in PINS:
        raise SystemExit(f"There is no pinned herdr {HERDR_VERSION} release for {triple}")
    asset, digest = PINS[triple]
    target = folder / "herdr"
    if matches(target, digest):
        return target
    return stage(verify(asset, fetch(RELEASE.format(version=HERDR_VERSION, asset=asset)), digest), target)


if __name__ == "__main__":
    run(__doc__, "herdr", install)
