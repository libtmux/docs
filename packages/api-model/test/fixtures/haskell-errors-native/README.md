# Native Error facade interface fixture

This export describes [source 160a0e9](https://github.com/libtmux/libtmux-haskell/commit/160a0e97a6f5dd0cdaf9613deec2b982abe6397b).
The exporter at [b27a594](https://github.com/libtmux/docs/commit/b27a5948ae513255ec7b50ae20bc4fda76202fcb)
built it with GHC 9.14.1, Haddock 2.33.0 and Cabal 3.18.2.0 on x86_64 Linux in
[an export-only workflow run](https://github.com/libtmux/docs/actions/runs/50565086728).
The artifact records 42 committed source and build inputs and hashes 59
native pages. The site's Haskell reference at that revision is extracted from
this export.

The 18 public modules add `LibTmux.Error`. It declares `DomainError`, the
`ToDomainError` class and `liftDomain`, and re-exports selected error types
from `LibTmux.Server`, `LibTmux.Control`, `LibTmux.Program` and
`LibTmux.Capabilities`. `OptionTargetFor` in `LibTmux.Options` is a
two-parameter class whose instances pair an option scope with a store.
Earlier profile fixtures remain unchanged.

The export's 18 module pages, installed interface and source line anchors are
committed with it, so extraction can be checked end to end against
`artifact.json`. Of the 39 source pages, only `LibTmux.Internal.Graph`'s is
committed: extraction parses only the pages that define constructor-hidden
records. Every committed page matches its recorded hash.
