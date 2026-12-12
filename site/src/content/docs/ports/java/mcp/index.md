---
title: tmux MCP server for Java
description: Run or embed the Java MCP server with typed tmux tools and a static capability resource.
port: java
product: mcp
sidebar:
  label: Overview
  order: 0
cards:
  - label: Install
    href: '#install'
    body: Point an MCP client at this server.
  - label: Tools
    href: ./tools/
    body: Every MCP operation, with its arguments and results.
  - label: Guides
    href: ./guides/
    body: Build the server and connect a client.
  - label: Topics
    href: ./topics/
    body: Toolsets, input preflight, and wait semantics.
  - label: Examples
    href: ./examples/
    body: Call a tool, then explore server internals.
  - label: Language API
    href: ./reference/
    body: Embedding and implementation types.
---

[`io.github.libtmux:libtmux-mcp`](https://github.com/libtmux/libtmux-java/blob/4f057d367a25dee818d70876fa283fc503a3a7eb/libtmux-mcp/README.md)
provides a Java MCP server and a
`libtmux-mcp` application launcher. It discovers tmux objects, captures
terminal output, runs framed shell commands, and applies typed topology
operations.

Use JDK 21 or newer and tmux. The launcher selects its endpoint and
toolsets at startup. It serves MCP over stdin and stdout.

The only MCP resource is the static `tmux://capabilities` report.
The server does not register workflow prompts or dynamic resource
subscriptions.

The [Workspace Manager](../workspace/) is a separate Java module.
Application code can parse and build declarative workspaces; MCP clients
compose the exposed topology tools.

[Module documentation](https://github.com/libtmux/libtmux-java/blob/4f057d367a25dee818d70876fa283fc503a3a7eb/libtmux-mcp/README.md).
