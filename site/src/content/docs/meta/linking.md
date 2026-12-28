---
title: Linking and consuming our docs
description: Find documentation exports for search engines, bots, LLMs and other documentation sites.
inventoryId: linking-and-consuming-docs
sidebar:
  group: Linking and consuming our docs
  label: Overview
  order: 89
---

We welcome bots, search engines, SEO tools, LLMs and other clients to use our
documentation. Read a page in your browser, fetch its Markdown, discover
pages through a manifest, or link to documented objects from another site.

## Choose an export

The page footer links to the exports for its documentation tree. Use those
links to select a programming language, a tmux version or a preview.

| File or format | Use it for |
| --- | --- |
| [llms.txt](/llms.txt) | Discover guides, API references and agent prompts through a Markdown index. |
<!-- port:root,py,ruby,julia,ts,rs,go,java,csharp,cxx,swift -->
| [llms-full.txt](/llms-full.txt) | Fetch guides and MCP contracts together as Markdown. API references are linked separately. |
<!-- /port -->
<!-- port:lua,powershell,erlang,elixir,haskell,lean,lisp,ocaml,perl,php,raku -->
| [llms-full.txt](/llms-full.txt) | Fetch the guides together as Markdown. API references are linked separately. |
<!-- /port -->
| [docs.json](/docs.json) | Discover page titles, URLs, descriptions, headings and Markdown URLs in a structured manifest. |
| Markdown | Read one page as text using its footer's **Markdown** link. |
| Raw source | Inspect the source file using its footer's **Raw source** link, where available. |
| [objects-full.inv](/objects-full.inv) | Resolve Sphinx references across the shared docs, every port and each tmux version. |
| objects.inv | Resolve Sphinx references within one port, or one tmux documentation tree. |
| [targets.json](/targets.json) | Browse inventory keys, display names and destination URLs as JSON. A scoped catalog sits beside each root inventory. The root one lists the ports left out. |

The root exports above cover the assembled site. A port's exports describe
that port. For a single API declaration, start with
`docs.json` and follow its reference and symbol-index links.

## Link from Sphinx

The [Intersphinx guide](/meta/intersphinx/) explains how to configure
inventories, choose native roles or portable labels, and preserve references
when a page moves or changes its title.

Browse [Intersphinx examples](/meta/intersphinx/examples/) for copyable RST
and MyST references to library APIs, tmux C declarations, hooks, format
variables, CLI commands and schema fields, paired with their destinations.

## Discover and index pages

Use the [sitemap](https://libtmux.org/sitemap-index.xml) to discover indexable pages. Follow
[robots.txt](https://libtmux.org/robots.txt) and each page's robots metadata:
pull-request previews, component demos and search-index shards are excluded
from crawling, and older tmux manuals carry `noindex`.

A port's pages describe its default branch, which can be ahead of its newest
release. For what an earlier release contained, read the source at its tag: the
home of a port with a release links to its tags. tmux keeps an address per
version, so choose `/tmux/3.7c/` when a reference needs that release.
