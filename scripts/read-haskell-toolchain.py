#!/usr/bin/env python3
"""Read exact GHC and Cabal pins from the selected source for documentation CI.

A pin the API exporter would refuse fails here, before CI installs the compiler.
"""

from __future__ import annotations

import os
import pathlib
import re
import runpy
import sys

EXPORTER = (
    pathlib.Path(__file__).resolve().parents[1] / "packages/api-model/scripts/export-haskell.py"
)


def read(source: pathlib.Path) -> dict[str, str]:
    """Validate both versions before returning any GitHub Actions output values."""
    lines = [line.split() for line in (source / ".tool-versions").read_text().splitlines()]
    selected = {}
    for tool, pattern in {
        "ghc": r"[0-9]+\.[0-9]+\.[0-9]+",
        "cabal": r"[0-9]+(?:\.[0-9]+){3}",
    }.items():
        pins = [line for line in lines if line and line[0] == tool]
        if len(pins) != 1 or len(pins[0]) != 2 or not re.fullmatch(pattern, pins[0][1]):
            message = f"haskell: selected source must pin an exact, unique {tool} version"
            raise ValueError(message)
        selected[tool] = pins[0][1]
    exporter = runpy.run_path(str(EXPORTER))
    if (
        selected["ghc"] not in exporter["QUALIFIED_TOOLCHAINS"]
        or selected["cabal"] != exporter["QUALIFIED_CABAL"]
    ):
        message = (
            f"haskell: selected source pins GHC {selected['ghc']} and Cabal {selected['cabal']}, "
            f"but the API exporter accepts only {exporter['ACCEPTED_TOOLCHAINS']}. "
            f"Qualify the new toolchain in {EXPORTER.name}"
        )
        raise ValueError(message)
    return selected


def main() -> None:
    """Append validated versions; a missing, moving, duplicate or unqualified pin writes nothing."""
    if len(sys.argv) != 2:
        message = "Usage: read-haskell-toolchain.py SOURCE_DIRECTORY"
        raise SystemExit(message)
    selected = read(pathlib.Path(sys.argv[1]))
    with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
        output.write(f"ghc-version={selected['ghc']}\n")
        output.write(f"cabal-version={selected['cabal']}\n")


if __name__ == "__main__":
    main()
