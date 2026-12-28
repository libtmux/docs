/** Written by scripts/port-docs.mjs from each port's docs/libtmux-docs.toml. */
export const REGISTERED: readonly unknown[] = [
  {
    "slug": "py",
    "projectName": "libtmux",
    "logoLanguage": "python",
    "shortName": "Py",
    "name": "Python",
    "language": "Python",
    "packageName": "libtmux",
    "workspaceCli": "tmuxp load",
    "workspaceCliAvailability": "released",
    "repo": "tmux-python/libtmux",
    "checkout": "~/work/python/libtmux",
    "worktree": "~/work/python/libtmux-python-docs",
    "tagGrammar": "pep440",
    "renderer": "sphinx",
    "publishesOwnApi": true,
    "generator": "Sphinx + sphinx-gp-theme",
    "installNote": "If this project already uses pip, Poetry or PDM, add the dependency with that tool instead: the package is the same.",
    "packages": [
      {
        "id": "workspace",
        "name": "tmuxp",
        "registry": "https://pypi.org/project/tmuxp/",
        "executable": "tmuxp",
        "source": {
          "repo": "tmux-python/tmuxp",
          "path": "src/tmuxp",
          "ref": "master"
        },
        "installs": [
          {
            "label": "uv tool",
            "target": "Terminal",
            "lang": "console",
            "code": "uv tool install tmuxp",
            "note": "Installs tmuxp in an isolated Python environment. Run tmuxp load ./workspace.yaml."
          },
          {
            "label": "uvx",
            "target": "Terminal",
            "lang": "console",
            "code": "uvx tmuxp --help",
            "note": "Runs without a permanent installation. Replace --help with load ./workspace.yaml to load a workspace."
          },
          {
            "label": "pipx",
            "target": "Terminal",
            "lang": "console",
            "code": "pipx install tmuxp",
            "note": "Installs the tmuxp command in an isolated Python environment."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "libtmux-mcp",
        "registry": "https://pypi.org/project/libtmux-mcp/",
        "source": {
          "repo": "tmux-python/libtmux-mcp",
          "path": "src/libtmux_mcp",
          "ref": "main"
        }
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml",
      "ref": "docs-site-deploy"
    },
    "installs": [
      {
        "label": "pip",
        "target": "Terminal",
        "lang": "console",
        "code": "pip install libtmux",
        "cooldown": {
          "note": "pip cannot exempt libtmux from its own cooldown, so a cooldown here would also hold back the release this installs. This command runs without one."
        }
      },
      {
        "label": "uv",
        "target": "Terminal",
        "lang": "console",
        "code": "uv add libtmux",
        "cooldown": {
          "code": "uv add \\\n    --exclude-newer <COOLDOWN_DURATION> \\\n    --exclude-newer-package libtmux=2099-01-01 \\\n    libtmux",
          "bypass": "uv add --no-config libtmux"
        }
      },
      {
        "label": "pipx",
        "target": "Terminal",
        "lang": "console",
        "code": "pipx install libtmux",
        "cooldown": {
          "note": "pipx cannot exempt libtmux from its own cooldown, so a cooldown here would also hold back the release this installs. This command runs without one."
        }
      }
    ],
    "registry": {
      "name": "PyPI",
      "url": "https://pypi.org/project/libtmux/",
      "icon": "pypi"
    },
    "initProject": {
      "code": "uv init",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "uv add libtmux",
        "lang": "console"
      },
      "prerelease": {
        "code": "uv add --prerelease=allow 'libtmux=={version}'",
        "lang": "console"
      },
      "git": {
        "code": "uv add \"libtmux @ git+https://github.com/tmux-python/libtmux@{tag}\"",
        "lang": "console"
      }
    }
  },
  {
    "slug": "ruby",
    "projectName": "libtmux-ruby",
    "logoLanguage": "ruby",
    "shortName": "Rb",
    "name": "Ruby",
    "language": "Ruby",
    "packageName": "libtmux",
    "workspaceCli": "libtmux-workspace load",
    "workspaceCliAvailability": "released",
    "repo": "libtmux/libtmux-ruby",
    "checkout": "~/work/libtmux/libtmux-ruby",
    "worktree": "~/work/libtmux/libtmux-ruby-docs",
    "tagGrammar": "rubygems",
    "renderer": "astro",
    "generator": "public inventory + YARD JSON + RBS",
    "productAvailability": {
      "workspace": "available",
      "mcp": "available"
    },
    "packages": [
      {
        "id": "core",
        "name": "libtmux",
        "registry": "https://rubygems.org/gems/libtmux",
        "require": "libtmux"
      },
      {
        "id": "async",
        "name": "libtmux-async",
        "registry": "https://rubygems.org/gems/libtmux-async",
        "require": "libtmux/async",
        "source": {
          "path": "gems/libtmux-async",
          "ref": "master"
        },
        "installs": [
          {
            "label": "gem",
            "target": "Terminal",
            "lang": "console",
            "code": "gem install libtmux-async"
          },
          {
            "label": "Bundler",
            "target": "Gemfile",
            "lang": "ruby",
            "code": "gem \"libtmux-async\""
          }
        ]
      },
      {
        "id": "mcp",
        "name": "libtmux-mcp",
        "registry": "https://rubygems.org/gems/libtmux-mcp",
        "require": "libtmux/mcp",
        "executable": "libtmux-mcp",
        "source": {
          "path": "gems/libtmux-mcp",
          "ref": "master"
        },
        "installs": [
          {
            "label": "gem",
            "target": "Terminal",
            "lang": "console",
            "code": "gem install libtmux-mcp"
          },
          {
            "label": "Bundler",
            "target": "Gemfile",
            "lang": "ruby",
            "code": "gem \"libtmux-mcp\""
          }
        ]
      },
      {
        "id": "workspace",
        "name": "libtmux-workspace",
        "registry": "https://rubygems.org/gems/libtmux-workspace",
        "require": "libtmux/workspace",
        "executable": "libtmux-workspace",
        "source": {
          "path": "gems/libtmux-workspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "gem",
            "target": "Terminal",
            "lang": "console",
            "code": "gem install libtmux-workspace"
          },
          {
            "label": "Bundler",
            "target": "Gemfile",
            "lang": "ruby",
            "code": "gem \"libtmux-workspace\""
          }
        ]
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "installs": [
      {
        "label": "gem",
        "target": "Terminal",
        "lang": "console",
        "code": "gem install libtmux"
      },
      {
        "label": "Bundler",
        "target": "Gemfile",
        "lang": "ruby",
        "code": "gem \"libtmux\""
      }
    ],
    "registry": {
      "name": "RubyGems",
      "url": "https://rubygems.org/gems/libtmux",
      "icon": "rubygems"
    },
    "initProject": {
      "code": "bundle init",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "bundle add libtmux",
        "lang": "console"
      },
      "prerelease": {
        "code": "bundle add libtmux --version {version}",
        "lang": "console"
      },
      "git": {
        "code": "bundle add libtmux --git https://github.com/libtmux/libtmux-ruby.git --ref {tag}",
        "lang": "console"
      }
    }
  },
  {
    "slug": "lua",
    "projectName": "libtmux-lua",
    "logoLanguage": "lua",
    "shortName": "Lua",
    "name": "Lua",
    "language": "Lua",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-lua",
    "checkout": "~/work/libtmux/libtmux-lua",
    "worktree": "~/work/libtmux/libtmux-lua-docs",
    "tagGrammar": "luarocks",
    "renderer": "astro",
    "generator": "LuaLS JSON",
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "installs": [
      {
        "label": "LuaRocks",
        "target": "Terminal",
        "lang": "console",
        "code": "luarocks --local install libtmux"
      }
    ],
    "registry": {
      "name": "LuaRocks",
      "url": "https://luarocks.org/modules/tony/libtmux",
      "icon": "luarocks"
    },
    "initProject": {
      "code": "luarocks init",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "luarocks --local install libtmux",
        "lang": "console"
      },
      "prerelease": {
        "code": "luarocks --local install libtmux {version}",
        "lang": "console"
      },
      "git": {
        "code": "git clone --branch {tag} --depth 1 https://github.com/libtmux/libtmux-lua.git vendor/libtmux && ./luarocks make vendor/libtmux/rockspecs/libtmux-scm-1.rockspec",
        "lang": "console"
      }
    }
  },
  {
    "slug": "powershell",
    "projectName": "libtmux-powershell",
    "logoLanguage": "powershell",
    "shortName": "PowerShell",
    "name": "PowerShell",
    "language": "PowerShell",
    "packageName": "LibTmux",
    "repo": "libtmux/libtmux-powershell",
    "apiDependencies": [
      "csharp"
    ],
    "checkout": "~/work/libtmux/libtmux-powershell",
    "worktree": "~/work/libtmux/libtmux-powershell-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "PowerShell command metadata, manifests, PlatyPS and C# source",
    "installNote": "Import LibTmux after installation. LibTmux.Workspace is a separate module; the .NET MCP tool does not import either module.",
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "apiDependencyNavigation": [
      {
        "port": "csharp",
        "label": ".NET",
        "package": "LibTmux",
        "version": "0.1.2",
        "revision": "43a15f53c12fcde92760f196a5c3c96829a60954",
        "declaration": {
          "path": "Directory.Packages.props",
          "sha256": "9049dd087b1276f182f32a32bef85ce80d4e87daede93893557fb02893b17cd7"
        },
        "sections": {
          "server": [
            "LibTmux.Server"
          ],
          "session": [
            "LibTmux.Session"
          ],
          "window": [
            "LibTmux.Window"
          ],
          "pane": [
            "LibTmux.Pane"
          ],
          "client": [
            "LibTmux.Client",
            "LibTmux.ClientAttachment"
          ],
          "snapshots": [
            "LibTmux.CapturedRelation",
            "LibTmux.CapturedValue",
            "LibTmux.SnapshotDepth"
          ],
          "queries": [
            "LibTmux.Query.QueryDocument",
            "LibTmux.Query.QueryPlan",
            "LibTmux.Query.QueryResult",
            "LibTmux.Query.QueryTarget",
            "LibTmux.Query.QueryPushdown"
          ],
          "queries-fields": [
            "LibTmux.Query.QueryFieldDescriptor"
          ]
        }
      }
    ],
    "source": {
      "path": "src/LibTmux.PowerShell",
      "ref": "master"
    },
    "productAvailability": {
      "mcp": "excluded"
    },
    "productDescriptions": {
      "workspace": "Read, validate, plan and load workspace files with the LibTmux.Workspace cmdlets."
    },
    "packages": [
      {
        "id": "workspace",
        "name": "LibTmux.Workspace",
        "registry": "https://www.powershellgallery.com/packages/LibTmux.Workspace",
        "source": {
          "path": "src/LibTmux.Workspace.PowerShell",
          "ref": "master"
        },
        "installs": [
          {
            "label": "PowerShellGet",
            "target": "PowerShell",
            "lang": "powershell",
            "code": "Install-Module -Name LibTmux.Workspace",
            "note": "Installs the matching LibTmux core dependency. Run PowerShell and tmux on the same Unix host."
          },
          {
            "label": "PSResourceGet",
            "target": "PowerShell",
            "lang": "powershell",
            "code": "Install-PSResource -Name LibTmux.Workspace",
            "note": "Installs the matching LibTmux core dependency. Run PowerShell and tmux on the same Unix host."
          }
        ]
      }
    ],
    "installs": [
      {
        "label": "PowerShellGet",
        "target": "PowerShell",
        "lang": "powershell",
        "code": "Install-Module -Name LibTmux",
        "note": "Requires PowerShell 7.4 or later and tmux on the same Unix host."
      },
      {
        "label": "PSResourceGet",
        "target": "PowerShell",
        "lang": "powershell",
        "code": "Install-PSResource -Name LibTmux",
        "note": "Requires PowerShell 7.4 or later and tmux on the same Unix host."
      }
    ],
    "registry": {
      "name": "PowerShell Gallery",
      "url": "https://www.powershellgallery.com/packages/LibTmux",
      "icon": "powershell"
    },
    "initProject": {
      "code": "Create a PowerShell script in this directory; no project manifest is required.",
      "lang": "text"
    },
    "installForms": {
      "release": {
        "code": "Install-Module -Name LibTmux",
        "lang": "powershell"
      },
      "prerelease": {
        "code": "Install-Module -Name LibTmux -RequiredVersion {version} -AllowPrerelease",
        "lang": "powershell"
      },
      "git": {
        "code": "git clone --branch {tag} --depth 1 https://github.com/libtmux/libtmux-powershell.git\npwsh -NoProfile -File libtmux-powershell/eng/Build.ps1 -Restore",
        "lang": "console"
      }
    }
  },
  {
    "slug": "julia",
    "projectName": "LibTmux.jl",
    "logoLanguage": "julia",
    "shortName": "Julia",
    "name": "Julia",
    "language": "Julia",
    "packageName": "LibTmux",
    "repo": "libtmux/libtmux-julia",
    "checkout": "~/work/libtmux/libtmux-julia",
    "worktree": "~/work/libtmux/libtmux-julia-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "Julia syntax, native methods and documentation",
    "workspaceCli": "libtmux-workspace load",
    "workspaceCliAvailability": "local",
    "installNote": "Requires Julia 1.13.1 and tmux 3.3a or newer. JSON layouts require tmux 3.8. Companion packages install from the same revision as the core.",
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "source": {
      "path": "src",
      "ref": "master"
    },
    "productDescriptions": {
      "workspace": "Read and plan tmuxp-style workspaces, then load them with LibTmuxWorkspace or its CLI.",
      "mcp": "Run LibTmuxMCP to expose tmux tools to an MCP client."
    },
    "packages": [
      {
        "id": "workspace",
        "name": "LibTmuxWorkspace",
        "require": "LibTmuxWorkspace",
        "executable": "libtmux-workspace",
        "source": {
          "path": "packages/LibTmuxWorkspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "Pkg (Git)",
            "target": "Julia REPL",
            "lang": "julia",
            "code": "using Pkg\nPkg.activate(\".\")\nrepo = \"https://github.com/libtmux/libtmux-julia.git\"\nref = {revision}\nPkg.add([\n    PackageSpec(url=repo, rev=ref),\n    PackageSpec(url=repo, rev=ref, subdir=\"packages/LibTmuxWorkspace\"),\n])",
            "note": "Run in Julia. Neither package is registered in General, so this installs from Git. Add the core and workspace packages in one call so both use the same revision."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "LibTmuxMCP",
        "require": "LibTmuxMCP",
        "executable": "libtmux-mcp",
        "source": {
          "path": "packages/LibTmuxMCP",
          "ref": "master"
        },
        "installs": [
          {
            "label": "Pkg (Git)",
            "target": "Julia REPL",
            "lang": "julia",
            "code": "using Pkg\nPkg.activate(\".\")\nrepo = \"https://github.com/libtmux/libtmux-julia.git\"\nref = {revision}\nPkg.add([\n    PackageSpec(url=repo, rev=ref),\n    PackageSpec(url=repo, rev=ref, subdir=\"packages/LibTmuxMCP\"),\n])",
            "note": "Run in Julia. Neither package is registered in General, so this installs from Git. Add the core and MCP packages in one call so both use the same revision."
          }
        ]
      }
    ],
    "installs": [
      {
        "label": "Pkg (Git)",
        "target": "Julia REPL",
        "lang": "julia",
        "code": "using Pkg\nPkg.activate(\".\")\nPkg.add(PackageSpec(\n    url=\"https://github.com/libtmux/libtmux-julia.git\",\n    rev={revision},\n))",
        "note": "Run in Julia with tmux on PATH. The package is not registered in General, so this installs from Git; Manifest.toml records the package tree hash."
      }
    ],
    "initProject": {
      "code": "using Pkg\nPkg.activate(\".\")",
      "lang": "julia"
    },
    "installForms": {
      "release": {
        "code": "using Pkg\nPkg.add(PackageSpec(url=\"https://github.com/libtmux/libtmux-julia.git\", rev=\"master\"))",
        "lang": "julia"
      },
      "prerelease": {
        "code": "using Pkg\nPkg.add(PackageSpec(url=\"https://github.com/libtmux/libtmux-julia.git\", rev=\"master\"))",
        "lang": "julia"
      },
      "git": {
        "code": "using Pkg\nPkg.add(PackageSpec(url=\"https://github.com/libtmux/libtmux-julia.git\", rev=\"master\"))",
        "lang": "julia"
      }
    }
  },
  {
    "slug": "erlang",
    "capabilityPage": false,
    "projectName": "libtmux-erlang",
    "logoLanguage": "erlang",
    "shortName": "Erl",
    "name": "Erlang",
    "language": "Erlang",
    "packageName": "libtmux_erlang",
    "repo": "libtmux/libtmux-erlang",
    "checkout": "~/work/libtmux/libtmux-erlang",
    "worktree": "~/work/libtmux/libtmux-erlang-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "OTP documentation chunks and native typespecs",
    "installNote": "Add libtmux_erlang to your application dependencies and start it with application:ensure_all_started/1. Native records are experimental in OTP 29. The Git alternative selects the core application from its umbrella repository with a subdirectory.",
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "source": {
      "path": "apps/libtmux_erlang",
      "ref": "master"
    },
    "installs": [
      {
        "label": "Rebar3 (Hex)",
        "target": "rebar.config",
        "filename": "rebar.config",
        "lang": "erlang",
        "code": "{deps, [{libtmux_erlang, \"{version}\"}]}.",
        "note": "Merge this deps entry into rebar.config. Requires Erlang/OTP 29.1.2, Rebar3 3.28.0, Linux, tmux 3.3a–3.8, make and a C11 compiler. The API is still developing, so the entry pins an exact version. Commit rebar.lock to retain the resolved package checksum.",
        "additionalBlocks": [
          {
            "lang": "console",
            "code": "rebar3 compile"
          }
        ]
      },
      {
        "label": "Rebar3 (Git)",
        "target": "rebar.config",
        "filename": "rebar.config",
        "lang": "erlang",
        "code": "{deps, [\n    {libtmux_erlang, {git_subdir,\n        \"https://github.com/libtmux/libtmux-erlang.git\",\n        {ref, {revision}}, \"apps/libtmux_erlang\"}}\n]}.",
        "note": "Installs the documented source revision instead of the Hex release. Merge this deps entry into rebar.config. Commit rebar.lock to retain the resolved Git revision.",
        "additionalBlocks": [
          {
            "lang": "console",
            "code": "rebar3 compile"
          }
        ]
      }
    ],
    "registry": {
      "name": "Hex",
      "url": "https://hex.pm/packages/libtmux_erlang",
      "icon": "hex"
    },
    "initProject": {
      "code": "rebar3 new lib tmux_example && cd tmux_example",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "{deps, [{libtmux_erlang, \"{version}\"}]}.",
        "lang": "erlang"
      },
      "prerelease": {
        "code": "{deps, [{libtmux_erlang, \"{version}\"}]}.",
        "lang": "erlang"
      },
      "git": {
        "code": "{deps, [\n    {libtmux_erlang, {git_subdir,\n        \"https://github.com/libtmux/libtmux-erlang.git\",\n        {ref, \"master\"}, \"apps/libtmux_erlang\"}}\n]}.",
        "lang": "erlang"
      }
    }
  },
  {
    "slug": "elixir",
    "defaultBranch": "main",
    "projectName": "libtmux-elixir",
    "logoLanguage": "elixir",
    "shortName": "Ex",
    "name": "Elixir",
    "language": "Elixir",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-elixir",
    "checkout": "~/work/libtmux/libtmux-elixir",
    "worktree": "~/work/libtmux/libtmux-elixir-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "Elixir documentation chunks and typespecs",
    "installNote": "Add the tuple to the deps list in mix.exs and run mix deps.get. Requires Elixir 1.20.4 or newer, Erlang/OTP 29.1.2 or a newer 29.x release, and tmux 3.3 or newer (the planned floor); Linux builds need a C11 compiler.",
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "source": {
      "path": "lib",
      "ref": "main"
    },
    "ecosystemHost": {
      "name": "HexDocs",
      "url": "https://libtmux.hexdocs.pm/",
      "rationale": "ExDoc API reference and guides for published package versions on HexDocs."
    },
    "installs": [
      {
        "label": "mix.exs",
        "target": "mix.exs",
        "lang": "elixir",
        "filename": "mix.exs",
        "code": "{:libtmux, \"~> {version}\"}",
        "note": "Add the tuple to the deps list in mix.exs, then fetch it. Needs Elixir 1.20.4 or newer, Erlang/OTP 29.1.2 or a newer 29.x release, tmux 3.3 or newer (the planned floor), and a C11 compiler on Linux.",
        "additionalBlocks": [
          {
            "lang": "console",
            "code": "mix deps.get"
          }
        ]
      }
    ],
    "registry": {
      "name": "Hex",
      "url": "https://hex.pm/packages/libtmux",
      "icon": "hex"
    },
    "initProject": {
      "code": "mix new my_app",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "{:libtmux, \"~> {version}\"}",
        "lang": "elixir"
      },
      "prerelease": {
        "code": "{:libtmux, \"== {version}\"}",
        "lang": "elixir"
      },
      "git": {
        "code": "{:libtmux, github: \"libtmux/libtmux-elixir\", tag: \"{tag}\"}",
        "lang": "elixir"
      }
    }
  },
  {
    "slug": "haskell",
    "projectName": "libtmux-haskell",
    "logoLanguage": "haskell",
    "shortName": "Hs",
    "name": "Haskell",
    "language": "Haskell",
    "packageName": "libtmux-haskell",
    "repo": "libtmux/libtmux-haskell",
    "checkout": "~/work/libtmux/libtmux-haskell",
    "worktree": "~/work/libtmux/libtmux-haskell-docs",
    "tagGrammar": "cabal",
    "renderer": "astro",
    "generator": "Configured Haddock public interfaces",
    "installNote": "Start a private daemon or borrow an existing one, capture snapshots, query and change targets, transfer buffers and observe bounded control notifications. The agents guide connects the external libtmux-mcp adapter to the application socket.",
    "source": {
      "path": "src",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml",
      "ref": "master"
    },
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "packages": [
      {
        "id": "core",
        "name": "libtmux-haskell",
        "require": "LibTmux",
        "source": {
          "path": "src",
          "ref": "master"
        }
      }
    ],
    "installs": [
      {
        "label": "Cabal",
        "target": "cabal.project",
        "lang": "cabal",
        "filename": "cabal.project",
        "code": "packages: .\n\nsource-repository-package\n  type: git\n  location: https://github.com/libtmux/libtmux-haskell\n  tag: {revision}",
        "note": "Save as cabal.project and add libtmux-haskell ^>=0.0.1.0 to your component's build-depends. Requires Linux x86_64 with glibc 2.39+ and pidfd support. Private daemon scopes also need Linux 6.5 peer pidfds and readable /proc process data. Owned programs require tmux 3.8, Linux 6.9 process-group pidfds and compatible Bash. Choose GHC and Cabal versions that satisfy the package manifest. The core package is available from source; it is not published on Hackage."
      }
    ],
    "initProject": {
      "lang": "console",
      "code": "cabal init --non-interactive --exe --language=GHC2024 --dependency=\"base >=4.22 && <4.23, libtmux-haskell ^>=0.0.1.0\""
    },
    "installForms": {
      "release": {
        "code": "packages: .\n\nsource-repository-package\n  type: git\n  location: https://github.com/libtmux/libtmux-haskell\n  tag: master",
        "lang": "cabal"
      },
      "prerelease": {
        "code": "packages: .\n\nsource-repository-package\n  type: git\n  location: https://github.com/libtmux/libtmux-haskell\n  tag: master",
        "lang": "cabal"
      },
      "git": {
        "code": "packages: .\n\nsource-repository-package\n  type: git\n  location: https://github.com/libtmux/libtmux-haskell\n  tag: master",
        "lang": "cabal"
      }
    }
  },
  {
    "slug": "lean",
    "projectName": "libtmux-lean",
    "logoLanguage": "lean",
    "shortName": "Ln",
    "name": "Lean",
    "language": "Lean",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-lean",
    "checkout": "~/work/libtmux/libtmux-lean",
    "worktree": "~/work/libtmux/libtmux-lean-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "referenceKind": "model",
    "generator": "Lean compiler declarations, docstrings and source ranges",
    "installRevision": "6285b47a678fe6dbbae54d72684d10f2a638f1c4",
    "installNote": "Install the library from Git with Lake. Commit lean-toolchain and lake-manifest.json so another checkout resolves the same compiler and library.",
    "source": {
      "path": "Tmux",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml",
      "ref": "master"
    },
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "packages": [
      {
        "id": "core",
        "name": "libtmux",
        "require": "Tmux",
        "source": {
          "path": "Tmux",
          "ref": "6285b47a678fe6dbbae54d72684d10f2a638f1c4"
        }
      }
    ],
    "installs": [
      {
        "label": "Lake",
        "target": "lakefile.toml",
        "lang": "toml",
        "filename": "lakefile.toml",
        "code": "[[require]]\nname = \"libtmux\"\ngit = \"https://github.com/libtmux/libtmux-lean.git\"\nrev = {revision}",
        "note": "Append this dependency to lakefile.toml in a Lean 4.37.0 project. Run lake --wfail update and lake build. Import Tmux.Pure for recordings or Tmux for live calls on Linux or macOS with stable tmux 3.3a or later."
      }
    ],
    "initProject": {
      "lang": "console",
      "code": "lake +leanprover/lean4:v4.37.0 new downstream exe && cd downstream"
    },
    "installForms": {
      "release": {
        "code": "[[require]]\nname = \"libtmux\"\ngit = \"https://github.com/libtmux/libtmux-lean.git\"\nrev = \"6285b47a678fe6dbbae54d72684d10f2a638f1c4\"",
        "lang": "toml"
      },
      "prerelease": {
        "code": "[[require]]\nname = \"libtmux\"\ngit = \"https://github.com/libtmux/libtmux-lean.git\"\nrev = \"6285b47a678fe6dbbae54d72684d10f2a638f1c4\"",
        "lang": "toml"
      },
      "git": {
        "code": "[[require]]\nname = \"libtmux\"\ngit = \"https://github.com/libtmux/libtmux-lean.git\"\nrev = \"6285b47a678fe6dbbae54d72684d10f2a638f1c4\"",
        "lang": "toml"
      }
    }
  },
  {
    "slug": "lisp",
    "projectName": "libtmux-lisp",
    "logoLanguage": "lisp",
    "shortName": "CL",
    "name": "Common Lisp",
    "language": "Common Lisp",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-lisp",
    "checkout": "~/work/libtmux/libtmux-lisp",
    "worktree": "~/work/libtmux/libtmux-lisp-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "SBCL package introspection, docstrings and CLOS metadata",
    "workspaceCli": "mise exec -- sbcl --script tools/workspace-cli.lisp",
    "workspaceCliRun": "sbcl --script tools/workspace-cli.lisp",
    "workspaceCliAvailability": "local",
    "installNote": "Source-only and unreleased. Requires Linux x86-64, SBCL 2.6.10, ASDF/UIOP 3.3.7 and tmux 3.3a or newer; plain tmux 3.3 is rejected.",
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "source": {
      "path": "src",
      "ref": "master"
    },
    "productAvailability": {
      "workspace": "available",
      "mcp": "excluded"
    },
    "productDescriptions": {
      "workspace": "Build the CLI from source to validate, plan, apply and inspect owned JSON workspaces through the native Common Lisp engine."
    },
    "packages": [
      {
        "id": "workspace",
        "name": "libtmux/workspace",
        "require": "(asdf:load-system \"libtmux/workspace\")",
        "executable": "mise exec -- sbcl --script tools/workspace-cli.lisp",
        "source": {
          "path": "src",
          "ref": "master"
        },
        "installs": [
          {
            "label": "Source checkout",
            "target": "Terminal",
            "lang": "console",
            "code": "git clone https://github.com/libtmux/libtmux-lisp.git\ncd libtmux-lisp\nmise trust\nmise install\nmise run setup",
            "note": "Loads the workspace ASDF systems and command from the same locked source checkout as the core library."
          }
        ]
      }
    ],
    "installs": [
      {
        "label": "Source checkout",
        "target": "Terminal",
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-lisp.git\ncd libtmux-lisp\nmise trust\nmise install\nmise run setup",
        "note": "The 0.1.0 ASDF systems are unreleased. This installs the pinned SBCL, ASDF and Qlot toolchain from source."
      }
    ],
    "initProject": {
      "code": "mkdir my-tmux-app\ncd my-tmux-app",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "git clone --branch {tag} --depth 1 https://github.com/libtmux/libtmux-lisp.git vendor/libtmux-lisp",
        "lang": "console"
      },
      "prerelease": {
        "code": "git clone --branch {tag} --depth 1 https://github.com/libtmux/libtmux-lisp.git vendor/libtmux-lisp",
        "lang": "console"
      },
      "git": {
        "code": "git clone https://github.com/libtmux/libtmux-lisp.git vendor/libtmux-lisp",
        "lang": "console"
      }
    }
  },
  {
    "slug": "ts",
    "projectName": "libtmux-ts",
    "logoLanguage": "typescript",
    "shortName": "TS",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "published",
    "name": "TypeScript",
    "language": "TypeScript",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-ts",
    "checkout": "~/work/libtmux/libtmux-ts",
    "worktree": "~/work/libtmux/libtmux-ts-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "@microsoft/api-extractor JSON",
    "packages": [
      {
        "id": "mcp",
        "name": "@libtmux/mcp",
        "registry": "https://www.npmjs.com/package/@libtmux/mcp",
        "require": "@libtmux/mcp",
        "executable": "libtmux-mcp",
        "source": {
          "path": "packages/mcp",
          "ref": "master"
        }
      },
      {
        "id": "workspace",
        "name": "@libtmux/workspace-cli",
        "registry": "https://www.npmjs.com/package/@libtmux/workspace-cli",
        "executable": "tmux-workspace",
        "source": {
          "path": "packages/workspace-cli",
          "ref": "master"
        },
        "installs": [
          {
            "label": "npx",
            "target": "Terminal",
            "lang": "console",
            "code": "npx -y @libtmux/workspace-cli --help",
            "note": "Runs tmux-workspace without installing it. Pass a command such as load ./workspace.yaml in place of --help.",
            "cooldown": {
              "bypass": "npx -y --min-release-age=0 @libtmux/workspace-cli --help",
              "note": "npx ignores --min-release-age-exclude, so a cooldown here would also hold back the release this runs. This command runs without one."
            }
          },
          {
            "label": "bunx",
            "target": "Terminal",
            "lang": "console",
            "code": "bunx --bun @libtmux/workspace-cli --help",
            "note": "--bun runs the command on Bun. Without it, bunx runs the command on Node when Node is installed, because its shebang names node.",
            "cooldown": {
              "bypass": "bunx --bun --minimum-release-age=0 @libtmux/workspace-cli --help",
              "note": "Bun cannot exempt @libtmux/workspace-cli from its own cooldown, so a cooldown here would also hold back the release this installs. This command runs without one."
            }
          },
          {
            "label": "pnpm dlx",
            "target": "Terminal",
            "lang": "console",
            "code": "pnpm dlx @libtmux/workspace-cli --help",
            "cooldown": {
              "code": "EXCLUDE='[\"@libtmux/workspace-cli\",\"libtmux\"]' && \\\npnpm_config_minimum_release_age=<COOLDOWN_MINUTES> \\\n    pnpm_config_minimum_release_age_exclude=\"$EXCLUDE\" \\\n    pnpm dlx @libtmux/workspace-cli --help",
              "bypass": "pnpm_config_minimum_release_age=0 pnpm dlx @libtmux/workspace-cli --help"
            }
          },
          {
            "label": "yarn dlx",
            "target": "Terminal",
            "lang": "console",
            "code": "yarn dlx @libtmux/workspace-cli --help",
            "note": "Yarn refuses a release younger than its npmMinimalAgeGate, one day by default.",
            "cooldown": {
              "code": "YARN_NPM_MINIMAL_AGE_GATE=<COOLDOWN_DAYS>d \\\n    YARN_NPM_PREAPPROVED_PACKAGES=@libtmux/workspace-cli,libtmux \\\n    yarn dlx @libtmux/workspace-cli --help",
              "bypass": "YARN_NPM_MINIMAL_AGE_GATE=0 yarn dlx @libtmux/workspace-cli --help"
            }
          },
          {
            "label": "npm -g",
            "target": "Terminal",
            "lang": "console",
            "code": "npm install -g @libtmux/workspace-cli",
            "note": "Puts tmux-workspace on PATH, so a workspace loads with tmux-workspace load ./workspace.yaml.",
            "cooldown": {
              "code": "npm install -g \\\n    --min-release-age=<COOLDOWN_DAYS> \\\n    --min-release-age-exclude=@libtmux/workspace-cli \\\n    --min-release-age-exclude=libtmux \\\n    @libtmux/workspace-cli",
              "bypass": "npm install -g --min-release-age=0 @libtmux/workspace-cli"
            }
          },
          {
            "label": "pnpm -g",
            "target": "Terminal",
            "lang": "console",
            "code": "pnpm add -g @libtmux/workspace-cli",
            "cooldown": {
              "code": "EXCLUDE='[\"@libtmux/workspace-cli\",\"libtmux\"]' && \\\npnpm_config_minimum_release_age=<COOLDOWN_MINUTES> \\\n    pnpm_config_minimum_release_age_exclude=\"$EXCLUDE\" \\\n    pnpm add -g @libtmux/workspace-cli",
              "bypass": "pnpm_config_minimum_release_age=0 pnpm add -g @libtmux/workspace-cli"
            }
          },
          {
            "label": "bun -g",
            "target": "Terminal",
            "lang": "console",
            "code": "bun add -g @libtmux/workspace-cli",
            "cooldown": {
              "bypass": "bun add -g --minimum-release-age=0 @libtmux/workspace-cli",
              "note": "Bun cannot exempt @libtmux/workspace-cli from its own cooldown, so a cooldown here would also hold back the release this installs. This command runs without one."
            }
          }
        ]
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "installs": [
      {
        "label": "npm",
        "target": "Terminal",
        "lang": "console",
        "code": "npm install libtmux",
        "cooldown": {
          "code": "npm install \\\n    --min-release-age=<COOLDOWN_DAYS> \\\n    --min-release-age-exclude=libtmux \\\n    libtmux",
          "bypass": "npm install --min-release-age=0 libtmux"
        }
      },
      {
        "label": "pnpm",
        "target": "Terminal",
        "lang": "console",
        "code": "pnpm add libtmux",
        "cooldown": {
          "code": "pnpm_config_minimum_release_age=<COOLDOWN_MINUTES> \\\n    pnpm_config_minimum_release_age_exclude='[\"libtmux\"]' \\\n    pnpm add libtmux",
          "bypass": "pnpm_config_minimum_release_age=0 pnpm add libtmux"
        }
      },
      {
        "label": "yarn",
        "target": "Terminal",
        "lang": "console",
        "code": "yarn add libtmux",
        "cooldown": {
          "code": "YARN_NPM_MINIMAL_AGE_GATE=<COOLDOWN_DAYS>d \\\n    YARN_NPM_PREAPPROVED_PACKAGES=libtmux \\\n    yarn add libtmux",
          "bypass": "YARN_NPM_MINIMAL_AGE_GATE=0 yarn add libtmux"
        }
      },
      {
        "label": "bun",
        "target": "Terminal",
        "lang": "console",
        "code": "bun add libtmux",
        "cooldown": {
          "bypass": "bun add --minimum-release-age=0 libtmux",
          "note": "Bun cannot exempt libtmux from its own cooldown, so a cooldown here would also hold back the release this installs. This command runs without one."
        }
      }
    ],
    "registry": {
      "name": "npm",
      "url": "https://www.npmjs.com/package/libtmux",
      "icon": "npm"
    },
    "initProject": {
      "code": "bun init",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "bun add libtmux",
        "lang": "console"
      },
      "prerelease": {
        "code": "bun add libtmux@{version}",
        "lang": "console"
      },
      "git": {
        "code": "git clone --branch {tag} https://github.com/libtmux/libtmux-ts && bun add ./libtmux-ts/packages/libtmux",
        "lang": "console"
      }
    }
  },
  {
    "slug": "rs",
    "projectName": "libtmux-rs",
    "logoLanguage": "rust",
    "shortName": "Rs",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "published",
    "name": "Rust",
    "language": "Rust",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-rs",
    "checkout": "~/work/libtmux/libtmux-rs",
    "worktree": "~/work/libtmux/libtmux-rs-docs",
    "tagGrammar": "semver",
    "tagPrefix": "libtmux@",
    "renderer": "astro",
    "generator": "",
    "packages": [
      {
        "id": "workspace",
        "name": "tmux-workspace",
        "registry": "https://crates.io/crates/tmux-workspace",
        "reference": "https://docs.rs/tmux-workspace",
        "executable": "tmux-workspace",
        "source": {
          "path": "crates/tmux-workspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "cargo",
            "target": "Terminal",
            "lang": "console",
            "code": "cargo install --locked tmux-workspace",
            "note": "Needs Rust 1.85 or newer. This builds and installs the native CLI; run tmux-workspace --help afterward."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "tmux-mcp",
        "registry": "https://crates.io/crates/tmux-mcp",
        "reference": "https://docs.rs/tmux-mcp",
        "source": {
          "path": "crates/tmux-mcp",
          "ref": "master"
        }
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "ecosystemHost": {
      "name": "docs.rs",
      "url": "https://docs.rs/libtmux",
      "rationale": "Rust API documentation for published crate versions on docs.rs."
    },
    "clientModes": {
      "crate": "libtmux",
      "defaultFeatures": [
        "blocking",
        "query"
      ],
      "hiddenFeatures": [
        "default",
        "full",
        "test-support",
        "unstable-fuzzing",
        "conformance"
      ],
      "clients": [
        {
          "id": "blocking",
          "label": "Blocking",
          "feature": "blocking"
        },
        {
          "id": "tokio",
          "label": "Tokio",
          "feature": "tokio"
        }
      ],
      "featureDescriptions": {
        "blocking": "Call tmux synchronously.",
        "tokio": "Await tmux calls on a Tokio runtime.",
        "control-mode": "Subscribe to tmux events and pane output.",
        "derive": "Derive Filterable for your own types.",
        "plan": "Record commands to run later.",
        "query": "Filter lists of sessions, windows and panes.",
        "schema": "Generate JSON schemas for plans and filters.",
        "serde": "Serialize and deserialize plans and filters.",
        "tracing": "Trace tmux commands."
      },
      "moduleFeatures": {
        "control": "control-mode",
        "plan": "plan",
        "query": "query",
        "test": "test-support"
      },
      "featureImplies": {
        "derive": [
          "query"
        ],
        "schema": [
          "serde"
        ]
      }
    },
    "installs": [
      {
        "label": "cargo",
        "target": "Terminal",
        "lang": "console",
        "code": "cargo add libtmux"
      }
    ],
    "registry": {
      "name": "crates.io",
      "url": "https://crates.io/crates/libtmux",
      "icon": "crates"
    },
    "initProject": {
      "code": "cargo init",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "cargo add libtmux",
        "lang": "console"
      },
      "prerelease": {
        "code": "cargo add libtmux@{version}",
        "lang": "console"
      },
      "git": {
        "code": "cargo add libtmux --git https://github.com/libtmux/libtmux-rs --tag {tag}",
        "lang": "console"
      }
    }
  },
  {
    "slug": "go",
    "projectName": "libtmux-go",
    "logoLanguage": "go",
    "shortName": "Go",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "published",
    "name": "Go",
    "language": "Go",
    "packageName": "github.com/libtmux/libtmux-go/tmux",
    "repo": "libtmux/libtmux-go",
    "checkout": "~/work/libtmux/libtmux-go",
    "worktree": "~/work/libtmux/libtmux-go-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "packages": [
      {
        "id": "mcp",
        "name": "github.com/libtmux/libtmux-go/mcp",
        "registry": "https://pkg.go.dev/github.com/libtmux/libtmux-go/mcp",
        "reference": "https://pkg.go.dev/github.com/libtmux/libtmux-go/mcp",
        "source": {
          "path": "mcp/cmd/libtmux-mcp",
          "ref": "master"
        }
      },
      {
        "id": "workspace",
        "name": "github.com/libtmux/libtmux-go/workspace",
        "registry": "https://pkg.go.dev/github.com/libtmux/libtmux-go/workspace",
        "reference": "https://pkg.go.dev/github.com/libtmux/libtmux-go/workspace",
        "require": "github.com/libtmux/libtmux-go/workspace",
        "executable": "tmux-workspace",
        "source": {
          "path": "workspace/cmd/tmux-workspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "go install",
            "target": "Terminal",
            "lang": "console",
            "code": "go install github.com/libtmux/libtmux-go/workspace/cmd/tmux-workspace@latest",
            "note": "Needs Go 1.26 or newer. Puts tmux-workspace in $(go env GOBIN), or in $(go env GOPATH)/bin when GOBIN is unset; rerunning it upgrades."
          }
        ]
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "ecosystemHost": {
      "name": "pkg.go.dev",
      "url": "https://pkg.go.dev/github.com/libtmux/libtmux-go/tmux",
      "rationale": "Go API documentation for published module versions on pkg.go.dev."
    },
    "installs": [
      {
        "label": "go get",
        "target": "Terminal",
        "lang": "console",
        "code": "go get github.com/libtmux/libtmux-go/tmux@latest"
      }
    ],
    "registry": {
      "name": "pkg.go.dev",
      "url": "https://pkg.go.dev/github.com/libtmux/libtmux-go/tmux",
      "icon": "go"
    },
    "initProject": {
      "code": "go mod init example.com/tmuxdemo",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "go get github.com/libtmux/libtmux-go",
        "lang": "console"
      },
      "prerelease": {
        "code": "go get github.com/libtmux/libtmux-go@{version}",
        "lang": "console"
      },
      "git": {
        "code": "go get github.com/libtmux/libtmux-go@{tag}",
        "lang": "console"
      }
    }
  },
  {
    "slug": "java",
    "projectName": "libtmux-java",
    "logoLanguage": "java",
    "shortName": "Java",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "local",
    "name": "Java",
    "language": "Java",
    "packageName": "io.github.libtmux:libtmux",
    "repo": "libtmux/libtmux-java",
    "checkout": "~/work/libtmux/libtmux-java",
    "worktree": "~/work/libtmux/libtmux-java-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "packages": [
      {
        "id": "workspace",
        "name": "libtmux-workspace-cli",
        "coordinate": "io.github.libtmux:libtmux-workspace-cli",
        "registry": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux-workspace-cli",
        "executable": "tmux-workspace",
        "source": {
          "path": "libtmux-workspace-cli",
          "ref": "master"
        },
        "installs": [
          {
            "label": "Gradle",
            "target": "Terminal",
            "lang": "console",
            "code": "./gradlew \\\n    --max-workers=2 \\\n    --no-parallel \\\n    :libtmux-workspace-cli:installDist",
            "note": "Run from a libtmux-java checkout with JDK 25 or newer. The launcher is libtmux-workspace-cli/build/install/tmux-workspace/bin/tmux-workspace; keep its adjacent libraries."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "libtmux-mcp",
        "coordinate": "io.github.libtmux:libtmux-mcp",
        "registry": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux-mcp",
        "reference": "https://javadoc.io/doc/io.github.libtmux/libtmux-mcp",
        "source": {
          "path": "libtmux-mcp",
          "ref": "master"
        }
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "java"
    },
    "ecosystemHost": {
      "name": "javadoc.io",
      "url": "https://javadoc.io/doc/io.github.libtmux/libtmux",
      "rationale": "Java API documentation from the Javadoc JAR published to Maven Central."
    },
    "installs": [
      {
        "label": "Gradle",
        "target": "build.gradle.kts",
        "lang": "kotlin",
        "code": "dependencies {\n    implementation(platform(\"io.github.libtmux:libtmux-bom:{version}\"))\n\n    implementation(\"io.github.libtmux:libtmux\")\n    testImplementation(\"io.github.libtmux:libtmux-junit5\")\n}",
        "note": "The platform BOM names the version once and every other coordinate follows it, which is what stops a project mixing two releases of modules built against each other."
      },
      {
        "label": "Maven",
        "target": "pom.xml",
        "lang": "xml",
        "code": "<dependencyManagement>\n  <dependencies>\n    <dependency>\n      <groupId>io.github.libtmux</groupId>\n      <artifactId>libtmux-bom</artifactId>\n      <version>{version}</version>\n      <type>pom</type>\n      <scope>import</scope>\n    </dependency>\n  </dependencies>\n</dependencyManagement>\n\n<dependency>\n  <groupId>io.github.libtmux</groupId>\n  <artifactId>libtmux</artifactId>\n</dependency>"
      }
    ],
    "registry": {
      "name": "Maven Central",
      "url": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux",
      "icon": "maven"
    },
    "initProject": {
      "code": "gradle init --type java-application --dsl kotlin",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "implementation(\"io.github.libtmux:libtmux:{version}\")",
        "lang": "kotlin"
      },
      "prerelease": {
        "code": "implementation(\"io.github.libtmux:libtmux:{version}\")",
        "lang": "kotlin"
      },
      "git": {
        "code": "git clone --branch {tag} https://github.com/libtmux/libtmux-java && (cd libtmux-java && ./gradlew publishToMavenLocal)",
        "lang": "console"
      }
    }
  },
  {
    "slug": "clojure",
    "repo": "libtmux/libtmux-java",
    "checkout": "~/work/libtmux/libtmux-java",
    "worktree": "~/work/libtmux/libtmux-java-clojure",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "referenceKind": "model",
    "logoLanguage": "clojure",
    "shortName": "Clj",
    "name": "Clojure",
    "language": "Clojure",
    "projectName": "libtmux-clojure",
    "packageName": "io.github.libtmux:libtmux-clojure",
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "clojure"
    },
    "parentLibrary": {
      "slug": "java",
      "runtime": "JVM"
    },
    "source": {
      "path": "libtmux-clojure",
      "ref": "master"
    },
    "sourceReferenceFiles": [
      {
        "file": "docs/guide/clojure-api.md",
        "package": "io.github.libtmux:libtmux-clojure"
      },
      {
        "file": "docs/guide/clojure-core-async-api.md",
        "package": "io.github.libtmux:libtmux-clojure-core-async"
      }
    ],
    "registry": {
      "name": "Maven Central",
      "url": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux-clojure",
      "icon": "maven"
    },
    "packages": [
      {
        "id": "async",
        "name": "libtmux-clojure-core-async",
        "coordinate": "io.github.libtmux:libtmux-clojure-core-async",
        "require": "libtmux.core-async",
        "source": {
          "path": "libtmux-clojure-core-async",
          "ref": "master"
        }
      }
    ],
    "installs": [
      {
        "label": "Tools.deps",
        "target": "deps.edn",
        "lang": "clojure",
        "filename": "deps.edn",
        "code": "{:deps {io.github.libtmux/libtmux-clojure {:mvn/version \"{version}\"}}}"
      }
    ],
    "initProject": {
      "code": "mkdir clojure-tmux && cd clojure-tmux",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "{:deps {io.github.libtmux/libtmux-clojure {:mvn/version \"{version}\"}}}",
        "lang": "clojure"
      },
      "prerelease": {
        "code": "{:deps {io.github.libtmux/libtmux-clojure {:mvn/version \"{version}\"}}}",
        "lang": "clojure"
      },
      "git": {
        "code": "git clone --branch {tag} https://github.com/libtmux/libtmux-java && (cd libtmux-java && ./gradlew :libtmux:publishToMavenLocal :libtmux-clojure:publishToMavenLocal)",
        "lang": "console"
      }
    }
  },
  {
    "slug": "kotlin",
    "repo": "libtmux/libtmux-java",
    "checkout": "~/work/libtmux/libtmux-java",
    "worktree": "~/work/libtmux/libtmux-java-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "referenceKind": "model",
    "logoLanguage": "kotlin",
    "shortName": "Kt",
    "name": "Kotlin",
    "language": "Kotlin",
    "projectName": "libtmux-kotlin",
    "packageName": "io.github.libtmux:libtmux-kotlin",
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "kotlin"
    },
    "parentLibrary": {
      "slug": "java",
      "runtime": "JVM"
    },
    "source": {
      "path": "libtmux-kotlin",
      "ref": "master"
    },
    "registry": {
      "name": "Maven Central",
      "url": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux-kotlin",
      "icon": "maven"
    },
    "ecosystemHost": {
      "name": "Dokka",
      "url": "https://javadoc.io/doc/io.github.libtmux/libtmux-kotlin",
      "rationale": "Kotlin API documentation from the Dokka archive published with the package."
    },
    "installs": [
      {
        "label": "Gradle",
        "target": "build.gradle.kts",
        "lang": "kotlin",
        "code": "implementation(\"io.github.libtmux:libtmux-kotlin:{version}\")"
      },
      {
        "label": "Maven",
        "target": "pom.xml",
        "lang": "xml",
        "code": "<dependency>\n  <groupId>io.github.libtmux</groupId>\n  <artifactId>libtmux-kotlin</artifactId>\n  <version>{version}</version>\n</dependency>"
      }
    ],
    "initProject": {
      "code": "gradle init --type kotlin-application --dsl kotlin",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "implementation(\"io.github.libtmux:libtmux-kotlin:{version}\")",
        "lang": "kotlin"
      },
      "prerelease": {
        "code": "implementation(\"io.github.libtmux:libtmux-kotlin:{version}\")",
        "lang": "kotlin"
      },
      "git": {
        "code": "git clone --branch {tag} https://github.com/libtmux/libtmux-java && (cd libtmux-java && ./gradlew :libtmux:publishToMavenLocal :libtmux-kotlin:publishToMavenLocal)",
        "lang": "console"
      }
    }
  },
  {
    "slug": "scala",
    "repo": "libtmux/libtmux-java",
    "checkout": "~/work/libtmux/libtmux-java",
    "worktree": "~/work/libtmux/libtmux-java-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "referenceKind": "model",
    "logoLanguage": "scala",
    "shortName": "Sc",
    "name": "Scala",
    "language": "Scala",
    "projectName": "libtmux-scala",
    "packageName": "io.github.libtmux:libtmux-scala_3",
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "scala"
    },
    "parentLibrary": {
      "slug": "java",
      "runtime": "JVM"
    },
    "source": {
      "path": "libtmux-scala",
      "ref": "master"
    },
    "registry": {
      "name": "Maven Central",
      "url": "https://central.sonatype.com/artifact/io.github.libtmux/libtmux-scala_3",
      "icon": "maven"
    },
    "ecosystemHost": {
      "name": "Scaladoc",
      "url": "https://javadoc.io/doc/io.github.libtmux/libtmux-scala_3",
      "rationale": "Scala 3 API documentation from the Scaladoc archive published with the package."
    },
    "installs": [
      {
        "label": "sbt",
        "target": "build.sbt",
        "lang": "scala",
        "code": "libraryDependencies += \"io.github.libtmux\" %% \"libtmux-scala\" % \"{version}\""
      },
      {
        "label": "Gradle",
        "target": "build.gradle.kts",
        "lang": "kotlin",
        "code": "implementation(\"io.github.libtmux:libtmux-scala_3:{version}\")"
      },
      {
        "label": "Maven",
        "target": "pom.xml",
        "lang": "xml",
        "code": "<dependency>\n  <groupId>io.github.libtmux</groupId>\n  <artifactId>libtmux-scala_3</artifactId>\n  <version>{version}</version>\n</dependency>"
      }
    ],
    "initProject": {
      "code": "sbt new scala/scala3.g8",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "libraryDependencies += \"io.github.libtmux\" %% \"libtmux-scala\" % \"{version}\"",
        "lang": "scala"
      },
      "prerelease": {
        "code": "libraryDependencies += \"io.github.libtmux\" %% \"libtmux-scala\" % \"{version}\"",
        "lang": "scala"
      },
      "git": {
        "code": "git clone --branch {tag} https://github.com/libtmux/libtmux-java && (cd libtmux-java && ./gradlew :libtmux:publishToMavenLocal :libtmux-scala:publishToMavenLocal)",
        "lang": "console"
      }
    }
  },
  {
    "slug": "csharp",
    "projectName": "libtmux-dotnet",
    "logoLanguage": "csharp",
    "shortName": "C#",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "published",
    "name": "C#",
    "language": "C#",
    "packageName": "LibTmux",
    "repo": "libtmux/libtmux-dotnet",
    "checkout": "~/work/libtmux/libtmux-dotnet",
    "worktree": "~/work/libtmux/libtmux-dotnet-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "docfx metadata (--outputFormat markdown)",
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "csharp"
    },
    "installs": [
      {
        "label": ".NET CLI",
        "target": "Terminal",
        "lang": "console",
        "code": "dotnet package add LibTmux --version {version}",
        "note": "Run in your project directory with the .NET 10 SDK or later."
      },
      {
        "label": "PMC",
        "target": "Package Manager Console",
        "lang": "powershell",
        "code": "NuGet\\Install-Package LibTmux -Version {version}",
        "note": "Run in Visual Studio on Windows, in Tools > NuGet Package Manager > Package Manager Console. Choose the target project in that console."
      },
      {
        "label": "PackageReference",
        "target": ".csproj",
        "lang": "xml",
        "code": "<PackageReference Include=\"LibTmux\" Version=\"{version}\" />",
        "note": "Add this inside an ItemGroup in your .csproj or .fsproj, then run dotnet restore. For central version management, use the CPM tab."
      },
      {
        "label": "CPM",
        "target": "Directory.Packages.props",
        "lang": "xml",
        "filename": "Directory.Packages.props",
        "code": "<Project>\n  <PropertyGroup>\n    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>\n  </PropertyGroup>\n  <ItemGroup>\n    <PackageVersion Include=\"LibTmux\" Version=\"{version}\" />\n  </ItemGroup>\n</Project>",
        "note": "Save Directory.Packages.props at the solution root, or merge these settings into the existing file. Add the versionless reference inside the project’s ItemGroup, then run dotnet restore.",
        "additionalBlocks": [
          {
            "filename": "Project file (.csproj or .fsproj)",
            "lang": "xml",
            "code": "<PackageReference Include=\"LibTmux\" />"
          }
        ]
      },
      {
        "label": "Paket CLI",
        "target": "Terminal",
        "lang": "console",
        "code": "paket add LibTmux --version {version} --interactive",
        "note": "Requires Paket and a solution initialized with paket init. The interactive prompt selects the projects that should reference the package."
      },
      {
        "label": "Script & interactive",
        "target": "F# script",
        "lang": "fsharp",
        "code": "#r \"nuget: LibTmux, {version}\"",
        "note": "Use in an F# .fsx script, dotnet fsi, or a Polyglot Notebook with NuGet support, on .NET 10 or later. This is not a directive for an ordinary compiled project."
      },
      {
        "label": "File-based apps",
        "target": "app.cs",
        "lang": "csharp",
        "code": "#:package LibTmux@{version}",
        "note": "C# file-based apps require the .NET 10 SDK. Place this at the top of a .cs file, before code, then run dotnet run app.cs. F# scripts use the Script & interactive tab."
      },
      {
        "label": "Cake",
        "target": "build.cake",
        "lang": "csharp",
        "code": "#addin nuget:?package=LibTmux&version={version}&loaddependencies=true",
        "note": "Use Cake.Tool 6 or later for a .cake script on .NET 10 or later, with Cake’s in-process NuGet client enabled. This loads the library and its dependencies; it has no Cake task aliases or executable tool. Cake Frosting projects use PackageReference."
      }
    ],
    "registry": {
      "name": "NuGet",
      "url": "https://www.nuget.org/packages/LibTmux",
      "icon": "nuget"
    },
    "initProject": {
      "code": "dotnet new console",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "dotnet package add LibTmux --version {version}",
        "lang": "console"
      },
      "prerelease": {
        "code": "dotnet package add LibTmux --version {version}",
        "lang": "console"
      },
      "git": {
        "code": "dotnet add reference ../libtmux-dotnet/src/LibTmux/LibTmux.csproj",
        "lang": "console"
      }
    },
    "packages": [
      {
        "id": "mcp",
        "name": "LibTmux.Mcp",
        "registry": "https://www.nuget.org/packages/LibTmux.Mcp",
        "source": {
          "path": "src/LibTmux.Mcp",
          "ref": "master"
        }
      },
      {
        "id": "workspace",
        "name": "LibTmux.Workspace.Cli",
        "registry": "https://www.nuget.org/packages/LibTmux.Workspace.Cli",
        "require": "LibTmux.Workspace",
        "executable": "tmux-workspace",
        "source": {
          "path": "src/LibTmux.Workspace.Cli",
          "ref": "master"
        },
        "installs": [
          {
            "label": "dotnet tool",
            "target": "Terminal",
            "lang": "console",
            "code": "dotnet tool install --global LibTmux.Workspace.Cli",
            "note": "Add $HOME/.dotnet/tools to PATH if the shell cannot find tmux-workspace."
          },
          {
            "label": "dnx",
            "target": "Terminal",
            "lang": "console",
            "code": "dnx LibTmux.Workspace.Cli --yes -- --help",
            "note": "Runs it once from NuGet without installing anything; needs the .NET 10 SDK."
          },
          {
            "label": "Tool manifest",
            "target": "Terminal",
            "lang": "console",
            "code": "dotnet tool install LibTmux.Workspace.Cli",
            "note": "Run at a repository root: it writes dotnet-tools.json, which pins the version for everyone who clones it. Run it as dotnet tmux-workspace."
          }
        ]
      }
    ]
  },
  {
    "slug": "fsharp",
    "repo": "libtmux/libtmux-dotnet",
    "checkout": "~/work/libtmux/libtmux-dotnet",
    "worktree": "~/work/libtmux/libtmux-dotnet-docs",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "",
    "referenceKind": "model",
    "logoLanguage": "fsharp",
    "shortName": "F#",
    "name": "F#",
    "language": "F#",
    "projectName": "libtmux-fsharp",
    "sourceReferenceDirectory": "docs/fsharp-reference/reference",
    "packageName": "LibTmux.FSharp",
    "docsDispatch": {
      "workflow": "docs.yml",
      "language": "fsharp"
    },
    "parentLibrary": {
      "slug": "csharp",
      "runtime": ".NET"
    },
    "registry": {
      "name": "NuGet",
      "url": "https://www.nuget.org/packages/LibTmux.FSharp",
      "icon": "nuget"
    },
    "installs": [
      {
        "label": ".NET CLI",
        "target": "Terminal",
        "lang": "console",
        "code": "dotnet package add LibTmux.FSharp --version {version}",
        "note": "Run in your project directory with the .NET 10 SDK or later."
      },
      {
        "label": "PMC",
        "target": "Package Manager Console",
        "lang": "powershell",
        "code": "NuGet\\Install-Package LibTmux.FSharp -Version {version}",
        "note": "Run in Visual Studio on Windows, in Tools > NuGet Package Manager > Package Manager Console. Choose the target project in that console."
      },
      {
        "label": "PackageReference",
        "target": ".fsproj",
        "lang": "xml",
        "code": "<PackageReference Include=\"LibTmux.FSharp\" Version=\"{version}\" />",
        "note": "Add this inside an ItemGroup in your .csproj or .fsproj, then run dotnet restore. For central version management, use the CPM tab."
      },
      {
        "label": "CPM",
        "target": "Directory.Packages.props",
        "lang": "xml",
        "filename": "Directory.Packages.props",
        "code": "<Project>\n  <PropertyGroup>\n    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>\n  </PropertyGroup>\n  <ItemGroup>\n    <PackageVersion Include=\"LibTmux.FSharp\" Version=\"{version}\" />\n  </ItemGroup>\n</Project>",
        "note": "Save Directory.Packages.props at the solution root, or merge these settings into the existing file. Add the versionless reference inside the project’s ItemGroup, then run dotnet restore.",
        "additionalBlocks": [
          {
            "filename": "Project file (.csproj or .fsproj)",
            "lang": "xml",
            "code": "<PackageReference Include=\"LibTmux.FSharp\" />"
          }
        ]
      },
      {
        "label": "Paket CLI",
        "target": "Terminal",
        "lang": "console",
        "code": "paket add LibTmux.FSharp --version {version} --interactive",
        "note": "Requires Paket and a solution initialized with paket init. The interactive prompt selects the projects that should reference the package."
      },
      {
        "label": "Script & interactive",
        "target": "F# script",
        "lang": "fsharp",
        "code": "#r \"nuget: LibTmux.FSharp, {version}\"",
        "note": "Use in an F# .fsx script, dotnet fsi, or a Polyglot Notebook with NuGet support, on .NET 10 or later. This is not a directive for an ordinary compiled project."
      },
      {
        "label": "File-based apps",
        "target": "app.cs",
        "lang": "csharp",
        "code": "#:package LibTmux.FSharp@{version}",
        "note": "C# file-based apps require the .NET 10 SDK. Place this at the top of a .cs file, before code, then run dotnet run app.cs. F# scripts use the Script & interactive tab."
      },
      {
        "label": "Cake",
        "target": "build.cake",
        "lang": "csharp",
        "code": "#addin nuget:?package=LibTmux.FSharp&version={version}&loaddependencies=true",
        "note": "Use Cake.Tool 6 or later for a .cake script on .NET 10 or later, with Cake’s in-process NuGet client enabled. This loads the library and its dependencies; it has no Cake task aliases or executable tool. Cake Frosting projects use PackageReference."
      }
    ],
    "initProject": {
      "code": "dotnet new console --language F#",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": "dotnet package add LibTmux.FSharp --version {version}",
        "lang": "console"
      },
      "prerelease": {
        "code": "dotnet package add LibTmux.FSharp --version {version}",
        "lang": "console"
      },
      "git": {
        "code": "dotnet add reference ../libtmux-dotnet/src/LibTmux.FSharp/LibTmux.FSharp.fsproj",
        "lang": "console"
      }
    }
  },
  {
    "slug": "cxx",
    "projectName": "libtmux-cxx",
    "logoLanguage": "cpp",
    "shortName": "C++",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "local",
    "name": "C++",
    "language": "C++",
    "packageName": "libtmux-cxx",
    "repo": "libtmux/libtmux-cxx",
    "checkout": "~/work/libtmux/libtmux-cxx",
    "worktree": "~/work/libtmux/libtmux-cxx-docs",
    "tagGrammar": "semver",
    "renderer": "sphinx",
    "generator": "Doxygen XML to Breathe to Sphinx",
    "packages": [
      {
        "id": "workspace",
        "name": "tmux-workspace",
        "executable": "tmux-workspace",
        "source": {
          "path": "apps/workspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "CMake",
            "target": "Terminal",
            "lang": "console",
            "code": "cmake --preset cxx-dev -DLIBTMUX_BUILD_WORKSPACE_CLI=ON && \\\n    cmake --build --preset cxx-dev --target tmux-workspace --parallel 2",
            "note": "Run from a libtmux-cxx checkout with Clang 18.1.3, libc++ 18.1, CMake 3.25 or newer, and Ninja. The command is build/cxx-dev/apps/workspace/tmux-workspace."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "libtmux-mcp-server",
        "source": {
          "path": "apps/mcp",
          "ref": "master"
        }
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "installs": [
      {
        "label": "CMake",
        "target": "CMakeLists.txt",
        "lang": "cmake",
        "code": "include(FetchContent)\nFetchContent_Declare(\n  libtmux\n  GIT_REPOSITORY https://github.com/libtmux/libtmux-cxx.git\n  GIT_TAG        {tag}\n)\nFetchContent_MakeAvailable(libtmux)\ntarget_link_libraries(your_target PRIVATE libtmux::libtmux)",
        "note": "Name a tag or a commit, never a moving branch. Built this way the library brings nothing else: its tests, examples and MCP server all default off when it is not the top-level project."
      },
      {
        "label": "vcpkg",
        "target": "vcpkg-configuration.json",
        "lang": "json",
        "code": "{\n  \"registries\": [\n    {\n      \"kind\": \"git\",\n      \"repository\": \"https://github.com/libtmux/libtmux-cxx\",\n      \"baseline\": \"\",\n      \"packages\": [\"libtmux\"]\n    }\n  ]\n}",
        "note": "This repository is a vcpkg git registry, not a curated-registry port. Put this in vcpkg-configuration.json, add \"libtmux\" to your manifest, and run vcpkg x-update-baseline to fill the baseline."
      },
      {
        "label": "Submodule",
        "target": "Terminal",
        "lang": "console",
        "code": "git submodule add \\\n  https://github.com/libtmux/libtmux-cxx.git \\\n  third_party/libtmux",
        "note": "Then add_subdirectory(third_party/libtmux) and link libtmux::libtmux."
      }
    ],
    "initProject": {
      "code": "write a CMakeLists.txt declaring cmake_minimum_required and project(), targeting C++23.",
      "lang": "text"
    },
    "installForms": {
      "release": {
        "code": "vcpkg install libtmux-cxx",
        "lang": "console"
      },
      "prerelease": {
        "code": "vcpkg install libtmux-cxx",
        "lang": "console"
      },
      "git": {
        "code": "include(FetchContent)\nFetchContent_Declare(libtmux-cxx\n  GIT_REPOSITORY https://github.com/libtmux/libtmux-cxx\n  GIT_TAG {tag})\nFetchContent_MakeAvailable(libtmux-cxx)",
        "lang": "cmake"
      }
    }
  },
  {
    "slug": "swift",
    "projectName": "libtmux-swift",
    "logoLanguage": "swift",
    "shortName": "Sw",
    "workspaceCli": "tmux-workspace load",
    "workspaceCliAvailability": "local",
    "name": "Swift",
    "language": "Swift",
    "packageName": "libtmux-swift",
    "repo": "libtmux/libtmux-swift",
    "checkout": "~/work/libtmux/libtmux-swift",
    "worktree": "~/work/libtmux/libtmux-swift-docs",
    "tagGrammar": "semver",
    "renderer": "native-skinned",
    "generator": "DocC (swift-docc-plugin)",
    "installNote": "A target depends on the product, not the package: write .product(name: \"LibTmux\", package: \"libtmux-swift\"). The library is `LibTmux` while the package identity SwiftPM derives from the URL is `libtmux-swift`, which is neither the product name nor the `name:` in the package manifest.",
    "packages": [
      {
        "id": "workspace",
        "name": "tmux-workspace",
        "registry": "https://swiftpackageindex.com/libtmux/libtmux-swift",
        "executable": "tmux-workspace",
        "source": {
          "path": "Sources/TmuxWorkspaceCLI",
          "ref": "master"
        },
        "installs": [
          {
            "label": "SwiftPM",
            "target": "Terminal",
            "lang": "console",
            "code": "swift build \\\n    --jobs 2 \\\n    --traits YAMLWorkspaces \\\n    --force-resolved-versions \\\n    --product tmux-workspace",
            "note": "Run from a libtmux-swift checkout with Swift 6.2 or newer on Linux, or Xcode Swift 6.3 or newer on macOS. The command is .build/debug/tmux-workspace."
          }
        ]
      },
      {
        "id": "mcp",
        "name": "libtmux-mcp",
        "registry": "https://swiftpackageindex.com/libtmux/libtmux-swift",
        "source": {
          "path": "Sources/LibTmuxMCP",
          "ref": "master"
        }
      }
    ],
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "registry": {
      "name": "Swift Package Index",
      "url": "https://swiftpackageindex.com/libtmux/libtmux-swift",
      "icon": "swift"
    },
    "installs": [
      {
        "label": "Package.swift",
        "target": "Package.swift",
        "lang": "swift",
        "code": ".package(\n    url: \"https://github.com/libtmux/libtmux-swift.git\",\n    from: \"{version}\"\n)",
        "note": "A range from this release up to the next major version. Any 0.1.N release may change the API, so pin `exact:` instead to avoid a break."
      }
    ],
    "initProject": {
      "code": "swift package init --type executable",
      "lang": "console"
    },
    "installForms": {
      "release": {
        "code": ".package(url: \"https://github.com/libtmux/libtmux-swift\", from: \"{version}\")",
        "lang": "swift"
      },
      "prerelease": {
        "code": ".package(url: \"https://github.com/libtmux/libtmux-swift\", exact: \"{version}\")",
        "lang": "swift"
      },
      "git": {
        "code": ".package(url: \"https://github.com/libtmux/libtmux-swift\", exact: \"{tag}\")",
        "lang": "swift"
      }
    }
  },
  {
    "slug": "ocaml",
    "projectName": "libtmux-ocaml",
    "logoLanguage": "ocaml",
    "shortName": "ML",
    "name": "OCaml",
    "language": "OCaml",
    "packageName": "libtmux",
    "repo": "libtmux/libtmux-ocaml",
    "checkout": "~/work/libtmux/libtmux-ocaml",
    "worktree": "~/work/libtmux/libtmux-ocaml-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "OCaml typed interfaces and odoc comments",
    "referenceKind": "model",
    "workspaceCli": "tmux-workspace apply",
    "workspaceCliAvailability": "local",
    "source": {
      "path": "lib",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "productAvailability": {
      "workspace": "available",
      "mcp": "excluded"
    },
    "packages": [
      {
        "id": "workspace",
        "name": "libtmux-workspace-cli",
        "executable": "tmux-workspace",
        "source": {
          "path": "cli",
          "ref": "master"
        },
        "installs": [
          {
            "label": "opam (source)",
            "target": "Terminal",
            "lang": "console",
            "code": "git clone https://github.com/libtmux/libtmux-ocaml.git && \\\n  cd libtmux-ocaml && \\\n  opam install .",
            "note": "Build the CLI from source, then use tmux-workspace apply with a validated JSON workspace."
          }
        ]
      }
    ],
    "installs": [
      {
        "label": "opam (source)",
        "target": "Terminal",
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-ocaml.git && \\\n  cd libtmux-ocaml && \\\n  opam install .",
        "note": "Source installation; no registry release. Requires OCaml 5.5.2, Linux and tmux 3.3a through 3.8."
      }
    ],
    "initProject": {
      "lang": "console",
      "code": "dune init project my_tmux_app"
    },
    "installForms": {
      "release": {
        "lang": "console",
        "code": "opam install ."
      },
      "prerelease": {
        "lang": "console",
        "code": "opam install ."
      },
      "git": {
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-ocaml.git && \\\n  cd libtmux-ocaml && \\\n  opam install ."
      }
    }
  },
  {
    "slug": "perl",
    "projectName": "libtmux-perl",
    "logoLanguage": "perl",
    "shortName": "Pl",
    "name": "Perl",
    "language": "Perl",
    "packageName": "LibTmux",
    "repo": "libtmux/libtmux-perl",
    "checkout": "~/work/libtmux/libtmux-perl",
    "worktree": "~/work/libtmux/libtmux-perl-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "Perl PPI signatures and native POD",
    "referenceKind": "model",
    "workspaceCli": "libtmux-workspace load",
    "workspaceCliAvailability": "published",
    "installNote": "Workspace and the optional async distribution each depend on core, which the installer resolves. Keep one Perl interpreter and installation prefix for all of them.",
    "source": {
      "path": "packages/core",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "ecosystemHost": {
      "name": "MetaCPAN POD",
      "url": "https://metacpan.org/pod/LibTmux",
      "rationale": "POD for each module of the published distributions on MetaCPAN."
    },
    "productAvailability": {
      "workspace": "available",
      "mcp": "excluded"
    },
    "packages": [
      {
        "id": "core",
        "name": "LibTmux",
        "registry": "https://metacpan.org/dist/LibTmux",
        "reference": "https://metacpan.org/pod/LibTmux",
        "require": "LibTmux::Server",
        "source": {
          "path": "packages/core",
          "ref": "master"
        }
      },
      {
        "id": "async",
        "name": "LibTmux-Async",
        "registry": "https://metacpan.org/dist/LibTmux-Async",
        "reference": "https://metacpan.org/pod/LibTmux::Async",
        "require": "LibTmux::Async::Server",
        "source": {
          "path": "packages/async",
          "ref": "master"
        },
        "installs": [
          {
            "label": "cpm",
            "target": "Terminal",
            "lang": "console",
            "code": "cpm install --global LibTmux::Async",
            "note": "Adds Future and IO::Async with its required Ppoll backend. The installer resolves the core distribution it depends on."
          },
          {
            "label": "cpm (source)",
            "target": "Terminal",
            "lang": "console",
            "code": "cpm install --global ./packages/async",
            "note": "From the source checkout after core installation."
          }
        ]
      },
      {
        "id": "workspace",
        "name": "LibTmux-Workspace",
        "registry": "https://metacpan.org/dist/LibTmux-Workspace",
        "reference": "https://metacpan.org/pod/LibTmux::Workspace",
        "require": "LibTmux::Workspace",
        "executable": "libtmux-workspace",
        "source": {
          "path": "packages/workspace",
          "ref": "master"
        },
        "installs": [
          {
            "label": "cpm",
            "target": "Terminal",
            "lang": "console",
            "code": "cpm install --global LibTmux::Workspace",
            "note": "Installs the libtmux-workspace command. The installer resolves the core distribution it depends on."
          },
          {
            "label": "cpm (source)",
            "target": "Terminal",
            "lang": "console",
            "code": "cpm install --global ./packages/workspace",
            "note": "From the source checkout after core installation."
          }
        ]
      }
    ],
    "installs": [
      {
        "label": "cpm",
        "target": "Terminal",
        "lang": "console",
        "code": "cpm install --global LibTmux",
        "note": "Requires Perl 5.44.0, Linux x86_64 LP64, and tmux 3.3a or newer."
      },
      {
        "label": "cpm (source)",
        "target": "Terminal",
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-perl.git && \\\n  cd libtmux-perl && \\\n  cpm install --global ./packages/core",
        "note": "Installs the development tree from Git rather than the CPAN release."
      }
    ],
    "registry": {
      "name": "MetaCPAN",
      "url": "https://metacpan.org/dist/LibTmux",
      "icon": "cpan"
    },
    "initProject": {
      "lang": "text",
      "code": "Create a Perl program using LibTmux::Server; install LibTmux from CPAN."
    },
    "installForms": {
      "release": {
        "lang": "console",
        "code": "cpm install --global LibTmux"
      },
      "prerelease": {
        "lang": "console",
        "code": "cpm install --global LibTmux"
      },
      "git": {
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-perl.git && \\\n  cd libtmux-perl && \\\n  cpm install --global ./packages/core"
      }
    }
  },
  {
    "slug": "raku",
    "projectName": "libtmux-raku",
    "logoLanguage": "raku",
    "shortName": "Raku",
    "name": "Raku",
    "language": "Raku",
    "packageName": "LibTmux",
    "repo": "libtmux/libtmux-raku",
    "checkout": "~/work/libtmux/libtmux-raku",
    "worktree": "~/work/libtmux/libtmux-raku-docs-site",
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "Rakudo RakuAST and native RakuDoc",
    "referenceKind": "model",
    "installNote": "The API is experimental and may change between 0.x releases. CI qualifies Rakudo 2026.09 on Linux with tmux 3.3a and 3.8; other platforms and compiler versions are unverified. Workspace and MCP products are not published.",
    "source": {
      "path": "lib",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "registry": {
      "name": "Raku Land",
      "url": "https://raku.land/zef:libtmux/LibTmux",
      "icon": "raku-land"
    },
    "packages": [
      {
        "id": "core",
        "name": "LibTmux",
        "coordinate": "LibTmux:auth<zef:libtmux>",
        "require": "LibTmux",
        "source": {
          "path": "lib",
          "ref": "master"
        }
      }
    ],
    "installs": [
      {
        "label": "zef",
        "target": "Terminal",
        "lang": "console",
        "code": "zef install 'LibTmux:auth<zef:libtmux>'",
        "note": "Requires Linux, Raku 6.d and tmux 3.3a through 3.8. The authority names the Fez publisher, zef:libtmux."
      },
      {
        "label": "zef (source)",
        "target": "Terminal",
        "lang": "console",
        "code": "git clone https://github.com/libtmux/libtmux-raku.git && \\\n  cd libtmux-raku && \\\n  zef install .",
        "note": "Install a checkout instead of the published distribution."
      }
    ],
    "initProject": {
      "lang": "text",
      "code": "Add \"LibTmux:auth<zef:libtmux>\" to the depends array of META6.json."
    },
    "installForms": {
      "release": {
        "lang": "console",
        "code": "zef install 'LibTmux:auth<zef:libtmux>'"
      },
      "prerelease": {
        "lang": "console",
        "code": "zef install 'LibTmux:ver<{version}>:auth<zef:libtmux>'"
      },
      "git": {
        "lang": "console",
        "code": "git clone --branch {tag} --depth 1 https://github.com/libtmux/libtmux-raku.git && \\\n  cd libtmux-raku && \\\n  zef install ."
      }
    }
  },
  {
    "slug": "php",
    "projectName": "libtmux-php",
    "logoLanguage": "php",
    "shortName": "PHP",
    "name": "PHP",
    "language": "PHP",
    "packageName": "libtmux/libtmux-php",
    "repo": "libtmux/libtmux-php",
    "checkout": "~/work/libtmux/libtmux-php",
    "worktree": "~/work/libtmux/libtmux-php-docs-site",
    "source": {
      "path": "src",
      "ref": "master"
    },
    "docsDispatch": {
      "workflow": "docs.yml"
    },
    "tagGrammar": "semver",
    "renderer": "astro",
    "generator": "PHP reflection, tokenizer and field catalogue",
    "referenceKind": "model",
    "productAvailability": {
      "workspace": "excluded",
      "mcp": "excluded"
    },
    "registry": {
      "name": "Packagist",
      "url": "https://packagist.org/packages/libtmux/libtmux-php",
      "icon": "packagist"
    },
    "packages": [
      {
        "id": "core",
        "name": "libtmux/libtmux-php",
        "coordinate": "libtmux/libtmux-php",
        "require": "libtmux/libtmux-php",
        "source": {
          "path": "src",
          "ref": "master"
        }
      }
    ],
    "installs": [
      {
        "label": "Composer",
        "target": "Terminal",
        "lang": "console",
        "code": "composer require 'libtmux/libtmux-php:^{version}'",
        "note": "Requires 64-bit Linux, PHP 8.4 or later and tmux 3.3a or later. Composer installs a prerelease only when the constraint names one."
      },
      {
        "label": "Composer (Git)",
        "target": "Terminal",
        "lang": "console",
        "code": "composer require libtmux/libtmux-php:dev-master",
        "note": "Install the default branch instead of a tagged prerelease."
      }
    ],
    "initProject": {
      "lang": "console",
      "code": "composer init --no-interaction --name=example/app"
    },
    "installForms": {
      "release": {
        "lang": "console",
        "code": "composer require libtmux/libtmux-php"
      },
      "prerelease": {
        "lang": "console",
        "code": "composer require 'libtmux/libtmux-php:{version}'"
      },
      "git": {
        "lang": "console",
        "code": "composer require libtmux/libtmux-php:dev-master"
      }
    },
    "installNote": "The API is experimental and may change between prereleases. Watching pane output also needs revolt/event-loop and matching tmux 3.7, 3.7a or 3.8 clients and daemons. Workspace and MCP products are not published.",
    "tmuxNote": "It refuses development builds and release candidates."
  }
]
