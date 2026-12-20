---
port: cxx
route: topics/options-and-hooks
title: Options and hooks
description: Read and update tmux options, and register commands for tmux events.
sidebar:
  label: Options and hooks
  group: Topics
  order: 6
tableOfContents: true
---

Use options to change tmux behavior, such as `automatic-rename` or the
status-line format. Use hooks to run commands on events such as
`session-renamed` or `after-split-window`. Choose the scope supported by the
option or hook.

## Reading and writing options

Read, set, or unset an option at its supported scope. Distinguish a local
override from the effective value inherited from a parent scope.

**Read all:** `pane->options()` sends `show-options -p -A`, so it lists every
pane option, including the values a wider scope supplies. Entries whose
`inherited` is false are this pane's own. The list leaves out window and
session options.

**Read effective/inherited:** `pane->option(name)` reads one option the same
way. For a pane option, its `OptionEntry::inherited` is true when a wider scope
supplies the value. For a window option such as `automatic-rename`, the call
reads the pane's window, and `inherited` is true when that window does not set
the option itself.

**Set:** `pane->set_option(name, value)`

**Unset:** `pane->unset_option(name)`

### Examples

After a successful write completes, read the option to obtain its updated value.
The following examples set, read, and unset an option:

```cpp
pane->set_option("remain-on-exit", "on");
pane->option("remain-on-exit"); // value "on", inherited false
pane->unset_option("remain-on-exit");
```

## Hooks

**Set:** `session.set_hook(name, command)`,
`server.options().set_global_hook(name, command)`: no `Window`/`Pane` overload
exists at all

**Unset:** Not listed.

**List:** `session.hooks()`, `server.options().global_hooks()`

**Run now, without the event:** Not listed.

### Examples

tmux stores hook commands in indexed arrays, such as `after-new-window[0]`.

Set and list a session hook. The next section explains window and pane scope
limitations:

```cpp
session.set_hook("session-renamed", "display-message 'renamed'");
session.hooks(); // No session unset helper is listed above.
```

<a id="window-and-pane-hook-scopes-are-mostly-fiction"></a>

## Supported hook scopes

tmux stores hooks globally or per session. Accepted `set-hook -w` or `-p` flags
do not imply a separate window or pane hook table, and `show-hooks` does not
provide a corresponding listing. Check the event's supported scope if a hook is
accepted but never fires.

Use `Session::set_hook`, or `ServerOptions::set_global_hook` and
`global_hooks()` through `server.options()`. Window and pane handles do not
provide hook methods.

Options have window and pane tables of their own. The hook-scope limitation does
not apply to ordinary options.

## tmux version compatibility

Check the library's supported tmux versions before using a version-specific
option or hook.

<details>
<summary>tmux manual and source</summary>

The tmux manual defines [option scopes and inherited reads](https://github.com/tmux/tmux/blob/94796f6b1182507efac8a272fc309a79e22e58a5/tmux.1#L4725).
Unsetting a local value restores inheritance. Hook programs run in tmux when
their event occurs; see the [hook implementation](https://github.com/tmux/tmux/blob/94796f6b1182507efac8a272fc309a79e22e58a5/cmd-set-option.c).

</details>
