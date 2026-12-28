# Changelog

## Unreleased

- Read the PHP library's guides, runnable programs and API reference at
  [/php/](https://libtmux.org/php/). A method that other languages also have
  links to it there. (#578)
- Choose a Core example from one dropdown, on the front page and in the
  Go, OCaml, Ruby and Rust docs. It shows your place in the list, and
  the button beside it opens the next example. (#581)
- Go's docs can show all three of their Core examples again, and Lua's
  all five. Most were hidden as soon as either project had a newer
  commit. (#583)
- Run four Lean programs in a new Lake project. The install guide and
  API source links use the same Git revision, including recovery when a
  moved window link leaves its old slot vacant. Search for `Connection`
  to open the type, or compare `Selection.one` with `Selection.one?`
  to see how each handles an empty result. You can look up names as
  written after `open Tmux`. Long names wrap on phones. (#467)
- Install tmux with mise or in GitHub Actions from
  [/mise-tmux/](https://libtmux.org/mise-tmux/) and
  [/setup-tmux/](https://libtmux.org/setup-tmux/). Both can read one
  `mise.toml`. In the language picker, find them under Tools, and press
  Enter to open the entry whose name you typed. (#577)
