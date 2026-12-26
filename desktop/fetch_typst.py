"""Stage rika!'s pinned Typst for the Resumes module's `typst` pack.

The program goes to desktop/.build/typst/typst, which scripts/build-packs.py packs as
`bin/typst` with the release's own Apache-2.0 licence and NOTICE (desktop/third_party/typst/).
Only an archive whose SHA-256 matches the pin below is opened, and only its `typst` leaves it.
Upgrading Typst means changing the version and all four digests here, and copying the new
release's LICENSE and NOTICE.

    python desktop/fetch_typst.py [--from <already downloaded typst-*-unknown-linux-musl.tar.xz>]
"""
from __future__ import annotations

import io
import tarfile
from collections.abc import Callable
from pathlib import Path

from pinned_program import download, matches, run, stage, verify

TYPST_VERSION = "0.15.1"
RELEASE = "https://github.com/typst/typst/releases/download/v{version}/{asset}"
#: Rust target triple -> (release asset, SHA-256 GitHub publishes for that asset, SHA-256 of the `typst` in it).
#: The static musl builds run on any Linux.
PINS: dict[str, tuple[str, str, str]] = {
    "x86_64-unknown-linux-gnu": (
        "typst-x86_64-unknown-linux-musl.tar.xz",
        "a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c",
        "29273eaa04f6d00edd0c2bec578f565fc9c65be856bfbffc894567c68ed0b237"),
    "aarch64-unknown-linux-gnu": (
        "typst-aarch64-unknown-linux-musl.tar.xz",
        "5aa8d74a3d906e60ea12a66ac2f37f8eef1b14cbad7182a745e393a10c23dcee",
        "3088dd985a891d804a98c69db24dfca77a35878e45d40e38c79cf36d72bcd4c1"),
}


def install(triple: str, folder: Path, fetch: Callable[[str], bytes] = download) -> Path:
    """Stage ``typst`` in `folder`, verified against the pin."""
    if triple not in PINS:
        raise SystemExit(f"There is no pinned Typst {TYPST_VERSION} release for {triple}")
    asset, digest, program_digest = PINS[triple]
    target = folder / "typst"
    if matches(target, program_digest):
        return target
    data = verify(asset, fetch(RELEASE.format(version=TYPST_VERSION, asset=asset)), digest)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:xz") as archive:
        member = archive.getmember(f"{asset.removesuffix('.tar.xz')}/typst")
        if not member.isfile():
            raise SystemExit(f"{asset}: typst is not a regular file")
        program = archive.extractfile(member).read()
    return stage(verify(f"{asset}'s typst", program, program_digest), target)


if __name__ == "__main__":
    run(__doc__, "typst", install)
