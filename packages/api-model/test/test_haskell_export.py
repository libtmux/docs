"""Native public declarations must survive the shared-site export boundary."""

from __future__ import annotations

import importlib.util
import io
import json
import os
import re
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("haskell_export", ROOT / "scripts/export-haskell.py")
assert SPEC is not None and SPEC.loader is not None, "Cannot load the Haskell API exporter"
EXPORT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(EXPORT)
FIXTURE = ROOT / "test/fixtures/haskell-native"
REVISION = "9fb506c96772affa6ea23bee41218cd41a931d51"


def _native_inputs():
    meta = json.loads((FIXTURE / "provenance.json").read_text())
    pages = {
        name: (FIXTURE / (name.replace(".", "-") + ".html")).read_text() for name in meta["modules"]
    }
    return [
        pages,
        json.loads((FIXTURE / "installed.json").read_text()),
        meta["modules"],
        json.loads((FIXTURE / "source-anchors.json").read_text()),
        REVISION,
    ]


def _artifact():
    return EXPORT.extract_modules(*_native_inputs())


def _profile_inputs(fixture_name="haskell-observations-native"):
    fixture = ROOT / "test/fixtures" / fixture_name
    meta = json.loads((fixture / "provenance.json").read_text())
    return [
        {
            name: (fixture / (name.replace(".", "-") + ".html")).read_text()
            for name in meta["modules"]
        },
        json.loads((fixture / "installed.json").read_text()),
        meta["modules"],
        json.loads((fixture / "source-anchors.json").read_text()),
        meta["revision"],
    ]


@pytest.fixture
def creation_inputs():
    """Load fresh compiler evidence for each creation export check."""
    inputs = _profile_inputs("haskell-creations-native")
    fixture = ROOT / "test/fixtures/haskell-creations-native/src"
    inputs.append({path.stem: path.read_text() for path in fixture.glob("*.html")})
    return inputs


@pytest.mark.parametrize("module", ["LibTmux", "LibTmux.Creation"])
def test_interface_heading_text_does_not_classify_exports(creation_inputs, module):
    """Read the native heading structure without reserving its English label."""
    expected = EXPORT.extract_modules(*creation_inputs)
    before = '<div id="interface"><h1>Documentation</h1>'
    after = '<div id="interface"><h1>Public interface</h1>'
    assert creation_inputs[0][module].count(before) == 1
    creation_inputs[0][module] = creation_inputs[0][module].replace(before, after, 1)
    if module != "LibTmux":
        native_module = next(item for item in expected["modules"] if item["name"] == module)
        native_module["groups"][0]["title"] = "Public interface"
    assert EXPORT.extract_modules(*creation_inputs) == expected


def test_created_fields_keep_compiler_types_without_exporting_the_constructor(creation_inputs):
    """Keep checked field types and origins while hiding private constructors."""
    result = EXPORT.extract_modules(*creation_inputs)
    symbols = {item["id"]: item for item in result["symbols"]}
    created = "LibTmux.Creation#t:CreatedSession"
    assert symbols[created]["modifiers"] == ["opaque"]
    assert "LibTmux.Creation#v:CreatedSession" not in symbols
    for name, value in [
        ("session", "SessionRef"),
        ("window", "WindowRef"),
        ("pane", "PaneRef"),
        ("windowIndex", "WindowIndex"),
        ("serverPid", "Integer"),
    ]:
        field = symbols[f"LibTmux.Creation#v:CreatedSession.{name}"]
        assert field["parent"] == created
        assert field["signatures"][0]["raw"] == f"{name} :: {value}"
        assert field["definingModule"] == "LibTmux.Internal.Graph"
        assert field["source"]["file"] == "internal/LibTmux/Internal/Graph.hs"
        assert isinstance(field["source"]["line"], int)
    recovery = symbols["LibTmux.Server#t:CreationRecovery"]
    assert recovery["modifiers"] == ["opaque"]
    assert recovery["source"]["file"] == "internal/LibTmux/Internal/Creation.hs"
    assert "IO CreatedSession" in symbols["LibTmux.Server#v:createSession"]["signatures"][0]["raw"]
    assert not any("Internal" in item["id"] for item in result["symbols"])


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ("missing", "Native field source pages differ from the qualified source profile"),
        ("type", "Opaque field documentation differs from its native type annotation"),
        ("owner", "Expected one opaque field annotation, found 0"),
    ],
    ids=["missing", "type", "owner"],
)
def test_read_only_fields_require_matching_native_type_evidence(creation_inputs, change, message):
    """Reject missing or contradictory native field evidence."""
    source = creation_inputs[5]
    if change == "missing":
        del source["LibTmux.Internal.Graph"]
    else:
        old = "CreatedSession -&gt; PaneRef\n"
        assert source["LibTmux.Internal.Graph"].count(old) == 1
        new = (
            "CreatedSession -&gt; WindowRef\n"
            if change == "type"
            else "PaneOccurrence -&gt; PaneRef\n"
        )
        source["LibTmux.Internal.Graph"] = source["LibTmux.Internal.Graph"].replace(old, new)
    with pytest.raises(ValueError, match=rf"^{re.escape(message)}$"):
        EXPORT.extract_modules(*creation_inputs)


def test_shared_labels_reject_an_owner_without_that_public_field(creation_inputs):
    """Accept each public owner and reject an unrelated export module."""
    package = creation_inputs[1]["package_info"]
    key = f"${package}-inplace$LibTmux.Internal.Graph$session"
    assert creation_inputs[1]["link_env"][key] in ["LibTmux.Snapshot", "LibTmux.Creation"]
    for owner in ["LibTmux.Snapshot", "LibTmux.Creation"]:
        creation_inputs[1]["link_env"][key] = owner
        EXPORT.extract_modules(*creation_inputs)
    creation_inputs[1]["link_env"][key] = "LibTmux.Value"
    with pytest.raises(ValueError, match="Compiled public owner differs"):
        EXPORT.extract_modules(*creation_inputs)


def _methods(html):
    return EXPORT._Document(html).root.elements()[0]


def test_class_methods_keep_their_own_documentation():
    """Pair each native method signature with the documentation that follows it."""
    rows = EXPORT._class_methods(
        _methods(
            '<div class="subs methods"><p class="caption">Methods</p>'
            '<p class="src"><a id="v:toDomainError" class="def">toDomainError</a>'
            " :: e -&gt; DomainError</p>"
            '<div class="doc"><p>Embed one error.</p></div>'
            '<p class="src"><a id="v:render" class="def">render</a> :: e -&gt; Text</p></div>'
        )
    )
    assert [EXPORT._definition(header).attrs["id"] for header, _ in rows] == [
        "v:toDomainError",
        "v:render",
    ]
    assert [[node.tag for node in row.children] for _, row in rows] == [["p", "div"], ["p"]]


@pytest.mark.parametrize(
    "html",
    [
        '<div class="subs methods"><p class="src"><a id="v:x" class="def">x</a> :: e</p></div>',
        '<div class="subs methods"><p class="caption">Methods</p></div>',
        (
            '<div class="subs methods"><p class="caption">Methods</p>'
            '<div class="doc"><p>No signature</p></div></div>'
        ),
    ],
    ids=["caption", "empty", "orphan-doc"],
)
def test_unhandled_class_method_layouts_are_rejected(html):
    """Refuse class sections the exporter does not read instead of dropping them."""
    with pytest.raises(ValueError, match=r"^Unsupported native class method layout$"):
        EXPORT._class_methods(_methods(html))


@pytest.mark.parametrize(
    ("head", "qualified"),
    [
        ("class ToDomainError e where", True),
        ("class OptionTargetFor (scope :: k) target where", True),
        ("class Show e =&gt; Pretty e where", False),
        ("class Convert a b | a -&gt; b where", False),
        ("class Marker", False),
        ("class ToDomainError e\u00e9 where", False),
    ],
)
def test_type_class_heads_are_qualified_by_shape(head, qualified):
    """Accept plain and kind-annotated ASCII parameters; refuse contexts and dependencies."""
    text = EXPORT._compact(EXPORT._Document(head).root.text())
    assert bool(re.fullmatch(EXPORT._CLASS_HEAD, text)) is qualified


def _class_block(context="", minimal=""):
    """Return a class declaration block in the layout Haddock 2.33 writes."""
    return EXPORT._Document(
        '<div class="top"><p class="src"><span class="keyword">class</span> '
        f'{context}<a id="t:ToDomainError" class="def">ToDomainError</a> e '
        '<span class="keyword">where</span> '
        '<a href="src/LibTmux.Error.html#ToDomainError" class="link">Source</a></p>'
        f"{minimal}"
        '<div class="subs methods"><p class="caption">Methods</p>'
        '<p class="src"><a id="v:toDomainError" class="def">toDomainError</a>'
        " :: e -&gt; DomainError</p></div>"
        '<div class="subs instances"><h4 class="instances">Instances</h4></div></div>'
    ).root.elements()[0]


_MINIMAL = (
    '<div class="subs minimal"><p class="caption">Minimal complete definition</p>'
    '<p class="src"><a href="LibTmux-Error.html#v:toDomainError">toDomainError</a></p></div>'
)


def _check_class_block(block):
    head = EXPORT._compact(block.elements()[0].text())
    typeclass = bool(re.fullmatch(EXPORT._CLASS_HEAD, head))
    EXPORT._declaration_subsections(block, "LibTmux.Error", head, typeclass)


def test_qualified_class_blocks_keep_their_methods_and_instances():
    """Read a qualified class's methods and instances beside its header."""
    _check_class_block(_class_block())


@pytest.mark.parametrize(
    ("block", "message"),
    [
        (
            _class_block(minimal=_MINIMAL),
            "Unsupported native declaration subsection: LibTmux.Error: subs minimal",
        ),
        (
            _class_block(context="Show e =&gt; "),
            "Unqualified native class head: LibTmux.Error: class Show e => ToDomainError e where",
        ),
    ],
    ids=["minimal", "superclass"],
)
def test_unhandled_class_blocks_are_rejected(block, message):
    """Refuse a class's minimal definition and name a class head outside the profile."""
    with pytest.raises(ValueError, match=rf"^{re.escape(message)}$"):
        _check_class_block(block)


def _stand_in_build(modules, hidden, ghc="9.14.1", haddock="2.33.0", cabal="3.18.2.0"):
    """Run build_native on a stand-in toolchain whose library exposes these modules."""
    origins = sorted(
        {
            module
            for name, value in vars(EXPORT).items()
            if name.endswith("_ORIGINS")
            for module in value
        }
        | set(modules)
    )
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode="w") as tar:
        sources = [EXPORT._source_file(module) for module in origins]
        for name in [".tool-versions", "cabal.project", "libtmux-haskell.cabal", *sources]:
            data = f"ghc {ghc}\ncabal {cabal}\n".encode() if name == ".tool-versions" else b""
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    registration = {
        "name": "libtmux-haskell",
        "version": "0.0.1.0",
        "id": "libtmux-haskell-0.0.1.0-inplace",
        "exposed-modules": " ".join(modules),
        "hidden-modules": hidden,
    }
    versions = {
        ("ghc", "--numeric-version"): ghc,
        ("haddock", "--version"): f"Haddock version {haddock}, stand-in",
        ("cabal", "--numeric-version"): cabal,
        ("ghc-pkg", "--version"): f"GHC package manager version {ghc}",
        ("haddock", "--ghc-version"): ghc,
    }

    def command(arguments, _cwd):
        tool, rest = Path(arguments[0]).name, arguments[1:]
        if tool == "cabal" and rest[0] == "haddock":
            build = Path(
                next(item for item in rest if item.startswith("--builddir=")).split("=", 1)[1]
            )
            dist = build / "dist"
            (dist / "src").mkdir(parents=True)
            (build / "cache").mkdir()
            (dist / "libtmux-haskell.haddock").write_bytes(b"")
            (dist / "libtmux-haskell-0.0.1.0-inplace.conf").write_text("")
            for module in modules:
                (dist / (module.replace(".", "-") + ".html")).write_text("")
            for module in origins:
                (dist / "src" / (module + ".html")).write_text("")
            plan = {
                "compiler-id": f"ghc-{ghc}",
                "cabal-version": cabal,
                "arch": "x86_64",
                "os": "linux",
            }
            (build / "cache/plan.json").write_text(json.dumps(plan))
            out = ""
        elif tool == "ghc-pkg" and "field" in rest:
            out = registration[rest[rest.index("field") + 2]]
        elif tool == "haddock" and rest[0].startswith("--show-interface="):
            out = json.dumps({"package_info": "libtmux-haskell-0.0.1.0", "inst_ifaces": []})
        else:
            out = versions[tool, *rest]
        return subprocess.CompletedProcess(arguments, 0, out, "")

    def component(plan, source_root, _registration, compiler):
        assert plan["compiler-id"] == f"ghc-{compiler}"
        return {"dist-dir": str(source_root.parent / "build")}

    with (
        patch.object(EXPORT.shutil, "which", side_effect=lambda name: "/stand-in/bin/" + name),
        patch.object(EXPORT, "_git", return_value=REVISION),
        patch.object(EXPORT, "_command", side_effect=command),
        patch.object(EXPORT.subprocess, "check_output", return_value=archive.getvalue()),
        patch.object(EXPORT, "_checked_component", side_effect=component),
        patch.object(EXPORT, "_checked_source_page", return_value={}),
        patch.object(EXPORT, "extract_modules", return_value={"modules": [], "symbols": []}),
    ):
        return EXPORT.build_native(FIXTURE, REVISION)


@pytest.mark.parametrize(
    ("fixture", "hidden"),
    [
        ("haskell-observations-native", ""),
        ("haskell-query-native", ""),
        ("haskell-mutations-native", "LibTmux.Internal.Mutation"),
        ("haskell-creations-native", "LibTmux.Internal.Mutation"),
        ("haskell-programs-native", "LibTmux.Internal.Mutation"),
        ("haskell-pane-native", "LibTmux.Internal.Mutation"),
        ("haskell-environment-native", "LibTmux.Internal.Mutation"),
        ("haskell-options-native", "LibTmux.Internal.Mutation"),
        ("haskell-control-native", "LibTmux.Internal.Mutation"),
        ("haskell-fields-native", "LibTmux.Internal.Mutation"),
        ("haskell-errors-native", "LibTmux.Internal.Mutation"),
    ],
)
def test_each_module_profile_builds_the_layout_its_export_recorded(fixture, hidden):
    """Name the schema, profile and exporter version the adapter reads for each module set."""
    recorded = json.loads((ROOT / "test/fixtures" / fixture / "artifact.json").read_text())
    built = _stand_in_build(recorded["package"]["exposedModules"], hidden)

    def layout(artifact):
        return (
            artifact["schema"],
            artifact["profile"],
            artifact["nativeProvenance"]["exporter"]["version"],
        )

    assert layout(built) == layout(recorded)


@pytest.mark.parametrize(("ghc", "haddock"), [("9.14.1", "2.33.0"), ("9.14.2", "2.33.1")])
def test_each_reviewed_toolchain_names_the_tools_that_built_the_export(ghc, haddock):
    """Record the compiler and the Haddock it ships, not a fixed version."""
    built = _stand_in_build(EXPORT.SCALAR_MODULES, "", ghc, haddock)
    assert (built["compiler"], built["haddock"]) == (ghc, haddock)
    assert built["nativeProvenance"]["exporter"]["build"]["compiler"] == f"ghc-{ghc}"


@pytest.mark.parametrize(
    ("ghc", "haddock", "cabal"),
    [
        ("9.14.3", "2.33.1", "3.18.2.0"),
        ("9.14.1", "2.33.1", "3.18.2.0"),
        ("9.14.2", "2.33.0", "3.18.2.0"),
        ("9.14.2", "2.33.1.1", "3.18.2.0"),
        ("9.14.2", "2.33.1", "3.18.1.0"),
    ],
    ids=["compiler", "newer-haddock", "older-haddock", "longer-haddock", "cabal"],
)
def test_an_unreviewed_toolchain_fails_and_names_the_reviewed_ones(ghc, haddock, cabal):
    """Refuse any other pair and say which toolchains are accepted and which was found."""
    message = (
        "Native export requires GHC 9.14.1 with Haddock 2.33.0 or GHC 9.14.2 with "
        "Haddock 2.33.1, and Cabal 3.18.2.0; "
        f"found GHC {ghc}, Haddock {haddock} and Cabal {cabal}"
    )
    with pytest.raises(ValueError, match=rf"^{re.escape(message)}$"):
        _stand_in_build(EXPORT.SCALAR_MODULES, "", ghc, haddock, cabal)


@pytest.mark.parametrize(
    ("controls", "errors", "expected"),
    [
        (False, False, {"LibTmux": ["LibTmux.Program"]}),
        (
            True,
            False,
            {"LibTmux": ["LibTmux.Program"], "LibTmux.Recovery": ["LibTmux.Program"]},
        ),
        (
            True,
            True,
            {
                "LibTmux": ["LibTmux.Program", "LibTmux.Error"],
                "LibTmux.Recovery": ["LibTmux.Program"],
                "LibTmux.Error": [
                    "LibTmux.Capabilities",
                    "LibTmux.Control",
                    "LibTmux.Program",
                    "LibTmux.Server",
                ],
            },
        ),
    ],
    ids=["earlier", "control", "errors"],
)
def test_partial_reexport_sources_follow_the_profile(controls, errors, expected):
    """Give LibTmux.Error its four partial sources in the errors profile only."""
    assert EXPORT._partial_sources(controls, errors) == expected


def test_error_facade_reexports_exactly_its_partial_sources():
    """Match the selected reexports the x86_64 errors export recorded for LibTmux.Error."""
    artifact = json.loads((ROOT / "test/fixtures/haskell-errors-native/artifact.json").read_text())
    facade = next(module for module in artifact["modules"] if module["name"] == "LibTmux.Error")
    assert all(item["members"] for item in facade["reexports"])
    assert (
        sorted(item["module"] for item in facade["reexports"])
        == (EXPORT._partial_sources(controls=True, errors=True)["LibTmux.Error"])
    )


def test_errors_export_extracts_the_modules_and_symbols_it_recorded():
    """Reproduce the x86_64 errors export from its native pages and interface."""
    fixture = ROOT / "test/fixtures/haskell-errors-native"
    inputs = _profile_inputs("haskell-errors-native")
    committed = {path.stem: path.read_text() for path in (fixture / "src").glob("*.html")}
    # The profile names a source page for each origin, but extraction parses only the pages
    # that define constructor-hidden records: here LibTmux.Internal.Graph.
    inputs.append({module: committed.get(module, "") for module in EXPORT.ERRORS_ORIGINS})
    artifact = json.loads((fixture / "artifact.json").read_text())
    assert EXPORT.extract_modules(*inputs) == {
        "modules": artifact["modules"],
        "symbols": artifact["symbols"],
    }


@pytest.mark.parametrize(
    ("href", "linked", "origin"),
    [
        ("src/LibTmux.Error.html#line-69", True, "LibTmux.Error"),
        ("src/LibTmux.Id.html#line-67", True, "LibTmux.Id"),
        ("src/LibTmux.Internal.Command.html#line-12", True, "LibTmux.Id"),
        ("src/LibTmux.Error.html#line-69", False, "LibTmux.Id"),
    ],
    ids=["beside-class", "beside-type", "elsewhere", "unlinked-class"],
)
def test_instances_are_declared_beside_a_declaration_they_name(href, linked, origin):
    """Move an instance to its class's module only when its head links that class."""
    entry_origins = {
        "LibTmux.Error#t:ToDomainError": "LibTmux.Error",
        "LibTmux.Id#t:IdError": "LibTmux.Id",
        "LibTmux.Internal.Command#t:Command": "LibTmux.Internal.Command",
    }
    references = [
        {"text": "IdError", "href": "LibTmux-Id.html#t:IdError", "target": "LibTmux.Id#t:IdError"},
        {"text": "Semigroup", "href": "https://hackage.haskell.org/package/base/docs/Prelude.html"},
    ]
    if linked:
        references.insert(
            0,
            {
                "text": "ToDomainError",
                "href": "LibTmux-Error.html#t:ToDomainError",
                "target": "LibTmux.Error#t:ToDomainError",
            },
        )
    assert EXPORT._instance_origin("LibTmux.Id", href, references, entry_origins) == origin


class _MutationExportTest(unittest.TestCase):
    def test_mutations_keep_io_options_and_recovery_sources(self):
        result = EXPORT.extract_modules(*_profile_inputs("haskell-mutations-native"))
        symbols = {item["id"]: item for item in result["symbols"]}
        for name, signature in [
            ("renameSession", "renameSession :: Server -> SessionRef -> Text -> IO ()"),
            ("renameWindow", "renameWindow :: Server -> WindowRef -> TmuxText -> IO ()"),
            ("setPaneTitle", "setPaneTitle :: Server -> PaneRef -> Text -> IO ()"),
            (
                "renameSessionWith",
                "renameSessionWith :: MutationOptions -> Server -> SessionRef -> Text -> IO ()",
            ),
        ]:
            with self.subTest(name=name):
                self.assertEqual(
                    symbols[f"LibTmux.Server#v:{name}"]["signatures"][0]["raw"], signature
                )
        recovery = symbols["LibTmux.Server#t:MutationRecovery"]
        self.assertEqual(recovery["modifiers"], ["opaque"])
        self.assertEqual(recovery["source"]["file"], "internal/LibTmux/Internal/Mutation.hs")
        options = symbols["LibTmux.Server#t:MutationOptions"]
        self.assertEqual(options["modifiers"], [])
        timeout = symbols["LibTmux.Server#v:MutationOptions.timeout"]
        self.assertEqual(timeout["parent"], options["id"])
        self.assertEqual(timeout["nativeLocation"]["anchor"], "v:timeout")
        self.assertIn("LibTmux.Server#v:MutationAppliedWithErrors", symbols)
        self.assertFalse(any("Internal" in item["id"] for item in result["symbols"]))

    def test_rejects_unqualified_or_missing_defining_sources(self):
        for change in ["unknown", "missing"]:
            inputs = _profile_inputs("haskell-mutations-native")
            if change == "unknown":
                inputs[3]["LibTmux.Internal.Unqualified"] = {}
            else:
                del inputs[3]["LibTmux.Internal.Mutation"]
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "source.*profile"):
                EXPORT.extract_modules(*inputs)


class _QueryExportTest(unittest.TestCase):
    def test_query_parameters_constraints_and_defining_sources_survive(self):
        result = EXPORT.extract_modules(*_profile_inputs("haskell-query-native"))
        symbols = {item["id"]: item for item in result["symbols"]}
        self.assertEqual(len(result["modules"]), 16)
        for name, parameters in [
            ("Field", "row value"),
            ("Expr", "row"),
            ("Query", "row"),
            ("Order", "row"),
            ("ToMany", "parent child"),
            ("ToOne", "parent child"),
            ("ToOptional", "parent child"),
        ]:
            with self.subTest(name=name):
                item = symbols[f"LibTmux.Query#t:{name}"]
                self.assertEqual(item["signatures"][0]["raw"], f"data {name} {parameters}")
                self.assertEqual(item["modifiers"], ["opaque"])
                self.assertTrue(item["source"]["file"].startswith("internal/LibTmux/Internal/"))
        for name, signature in [
            ("eq", "eq :: Eq value => Field row value -> value -> Expr row"),
            ("runQuery", "runQuery :: Snapshot -> Query row -> Either QueryError [row]"),
            ("fetch", "fetch :: Server -> Query row -> IO (Either QueryError [row])"),
        ]:
            with self.subTest(name=name):
                item = symbols[f"LibTmux.Query#v:{name}"]
                self.assertEqual(item["signatures"][0]["raw"], signature)
        self.assertNotIn("line", symbols["LibTmux.Query#t:Order"]["source"])
        self.assertIn("LibTmux.Query.Pane#v:width", symbols)
        self.assertIn("LibTmux.Snapshot#v:Pane.width", symbols)
        self.assertFalse(any("Internal" in item["id"] for item in result["symbols"]))


class _ObservationExportTest(unittest.TestCase):
    def test_native_source_text_matches_committed_bytes_without_annotation_tooltips(self):
        page = (
            '<pre><span id="line-1"></span>data '
            '<span class="annot"><span class="annottext">Generated tooltip\n</span>'
            '<a id="Value"></a>Value</span>\n</pre>'
        )
        self.assertEqual(
            EXPORT._checked_source_page(page, b"data Value\n"), {"line-1": [1], "Value": [1]}
        )
        with self.assertRaisesRegex(ValueError, "source text differs"):
            EXPORT._checked_source_page(page, b"data Changed\n")

    def test_source_markers_are_qualified_by_physical_visible_line_positions(self):
        page = '<pre>\n\n\n<a id="Value"></a>data Value\n</pre>'
        self.assertEqual(EXPORT._checked_source_page(page, b"\n\n\ndata Value\n")["Value"], [4])
        for markers in ['<span id="line-999"></span>', '<span id="line-1"></span>' * 2]:
            with (
                self.subTest(markers=markers),
                self.assertRaisesRegex(ValueError, "source line marker"),
            ):
                EXPORT._checked_source_page(f"<pre>{markers}data Value\n</pre>", b"data Value\n")

    def test_explicit_missing_source_anchors_fail_instead_of_becoming_file_links(self):
        for line in [False, True]:
            with self.subTest(line=line):
                inputs = _profile_inputs()
                html = inputs[0]["LibTmux.Snapshot"]
                anchor = "src/LibTmux.Internal.Graph.html#Session"
                if line:
                    match = re.search(r"src/LibTmux.Internal.Graph.html#line-\d+", html)
                    assert match is not None, "Fixture is missing its native source line link"
                    anchor = match[0]
                replacement = "src/LibTmux.Internal.Graph.html#" + (
                    "line-999999" if line else "Absent"
                )
                self.assertIn(anchor, html)
                inputs[0]["LibTmux.Snapshot"] = html.replace(anchor, replacement, 1)
                with self.assertRaisesRegex(ValueError, "explicit native source anchor"):
                    EXPORT.extract_modules(*inputs)

    def test_fields_and_constructors_require_value_namespace_native_anchors(self):
        for inputs, module, name in [
            (_profile_inputs(), "LibTmux.Snapshot", "ref"),
            (_native_inputs(), "LibTmux.Id", "InvalidId"),
        ]:
            with self.subTest(name=name):
                marker = f'id="v:{name}"'
                self.assertIn(marker, inputs[0][module])
                inputs[0][module] = inputs[0][module].replace(marker, f'id="t:{name}"', 1)
                with self.assertRaisesRegex(ValueError, "Unsupported Haddock public anchor"):
                    EXPORT.extract_modules(*inputs)

    def test_root_reexports_keep_order_without_cloning_child_declarations(self):
        result = EXPORT.extract_modules(*_profile_inputs())
        root = result["modules"][0]
        self.assertEqual(root["name"], "LibTmux")
        self.assertEqual(root["groups"], [])
        names = ["LibTmux." + name for name in ["Server", "Snapshot", "Id", "Value", "Version"]]
        self.assertEqual(
            root["reexports"],
            [{"module": name, "href": name.replace(".", "-") + ".html"} for name in names],
        )
        self.assertEqual(len(result["symbols"]), 232)
        self.assertEqual(sum(s.get("parent") == "LibTmux" for s in result["symbols"]), 0)

    def test_duplicate_fields_keep_their_owner_docs_types_and_defining_source(self):
        result = EXPORT.extract_modules(*_profile_inputs())
        symbols = {s["id"]: s for s in result["symbols"]}
        docs = {
            "Session": "Target identity in the observation's generation.",
            "Window": "Shared identity across this snapshot's window links.",
            "Pane": "Pane identity in the observation's generation.",
        }
        for owner, summary in docs.items():
            with self.subTest(owner=owner):
                field = symbols[f"LibTmux.Snapshot#v:{owner}.ref"]
                self.assertEqual(field["name"], "ref")
                self.assertEqual(field["kind"], "property")
                self.assertEqual(field["parent"], f"LibTmux.Snapshot#t:{owner}")
                self.assertEqual(field["qualifiedName"], "LibTmux.Snapshot.ref")
                self.assertEqual(field["signatures"][0]["raw"], f"ref :: !{owner}Ref")
                self.assertEqual(field["doc"]["summary"], summary)
                self.assertEqual(
                    field["nativeLocation"], {"module": "LibTmux.Snapshot", "anchor": "v:ref"}
                )
                self.assertEqual(field["definingModule"], "LibTmux.Internal.Graph")
                self.assertEqual(field["source"]["file"], "internal/LibTmux/Internal/Graph.hs")
                self.assertNotIn("line", field["source"])
        self.assertFalse(
            any(s["kind"] == "function" and s["name"] == "ref" for s in symbols.values())
        )
        self.assertFalse(any("Internal" in s["id"] for s in symbols.values()))

    def test_compiled_origins_and_export_multiplicity_are_checked(self):
        for description, mutate in [
            (
                "wrong defining source",
                lambda inputs: inputs[0].__setitem__(
                    "LibTmux.Snapshot",
                    inputs[0]["LibTmux.Snapshot"].replace(
                        "src/LibTmux.Internal.Graph.html#Pane",
                        "src/LibTmux.Internal.Scope.html#Pane",
                        1,
                    ),
                ),
            ),
            (
                "omitted repeated field",
                lambda inputs: next(
                    item
                    for item in inputs[1]["inst_ifaces"]
                    if item["module"].endswith("$LibTmux.Snapshot")
                )["visible_exports"].remove(
                    "$libtmux-haskell-0.1.0.0-inplace$LibTmux.Internal.Graph$ref"
                ),
            ),
            (
                "wrong compiled owner",
                lambda inputs: inputs[1]["link_env"].__setitem__(
                    "$libtmux-haskell-0.1.0.0-inplace$LibTmux.Internal.Graph$ref", "LibTmux.Server"
                ),
            ),
        ]:
            with self.subTest(description=description):
                inputs = _profile_inputs()
                mutate(inputs)
                with self.assertRaisesRegex(ValueError, "visible-export|Compiled public owner"):
                    EXPORT.extract_modules(*inputs)

    def test_reexport_and_duplicate_label_ambiguity_fail_instead_of_guessing(self):
        for description, edit in [
            (
                "hidden reexport",
                lambda pages: pages.__setitem__(
                    "LibTmux",
                    pages["LibTmux"].replace(
                        'href="LibTmux-Server.html"', 'href="LibTmux-Internal-Runtime.html"'
                    ),
                ),
            ),
            (
                "missing reexport",
                lambda pages: pages.__setitem__(
                    "LibTmux",
                    pages["LibTmux"].replace(
                        'module <a href="LibTmux-Server.html">LibTmux.Server</a>',
                        'module <a href="LibTmux-Snapshot.html">LibTmux.Snapshot</a>',
                    ),
                ),
            ),
            (
                "ambiguous authored field",
                lambda pages: pages.__setitem__(
                    "LibTmux",
                    pages["LibTmux"].replace(
                        'href="LibTmux-Server.html#v:capture"',
                        'href="LibTmux-Snapshot.html#v:ref"',
                        1,
                    ),
                ),
            ),
        ]:
            with self.subTest(description=description):
                inputs = _profile_inputs()
                original = dict(inputs[0])
                edit(inputs[0])
                self.assertNotEqual(inputs[0], original)
                with self.assertRaisesRegex(ValueError, "reexport|ambiguous"):
                    EXPORT.extract_modules(*inputs)


class _NativeExportTest(unittest.TestCase):
    def test_exporter_identity_requires_the_exact_committed_bytes(self):
        with tempfile.TemporaryDirectory(prefix="libtmux-haskell-exporter-test-") as directory:
            root = Path(directory)
            script = root / "export.py"
            script.write_text("# exporter fixture\n")
            subprocess.run(["git", "init", "--quiet", str(root)], check=True)
            commit = [
                "git",
                "-C",
                str(root),
                "-c",
                "core.hooksPath=/dev/null",
                "-c",
                "commit.gpgsign=false",
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "--quiet",
                "--allow-empty",
            ]
            subprocess.run([*commit, "-m", "fixture base"], check=True)
            with patch.object(EXPORT, "__file__", str(script)):
                with self.assertRaisesRegex(ValueError, "Commit the reviewed exporter"):
                    EXPORT._exporter_identity()
                subprocess.run(["git", "-C", str(root), "add", "export.py"], check=True)
                subprocess.run([*commit, "-m", "fixture exporter"], check=True)
                identity = EXPORT._exporter_identity()
                self.assertEqual(identity["path"], "export.py")
                self.assertRegex(identity["revision"], r"^[a-f0-9]{40}$")
                self.assertRegex(identity["sha256"], r"^[a-f0-9]{64}$")
                script.write_text("# changed exporter fixture\n")
                with self.assertRaisesRegex(ValueError, "bytes differ"):
                    EXPORT._exporter_identity()

    def test_exporter_identity_names_the_commit_an_action_was_downloaded_at(self):
        # GitHub hands an action over as an archive, which has no history to ask.
        with tempfile.TemporaryDirectory(prefix="libtmux-haskell-exporter-test-") as directory:
            script = Path(directory) / "packages/api-model/scripts/export-haskell.py"
            script.parent.mkdir(parents=True)
            script.write_text("# exporter fixture\n")
            with patch.object(EXPORT, "__file__", str(script)):
                with patch.dict(os.environ, {"LIBTMUX_DOCS_ACTION_SHA": "c" * 40}):
                    identity = EXPORT._exporter_identity()
                self.assertEqual(identity["revision"], "c" * 40)
                self.assertEqual(identity["path"], "packages/api-model/scripts/export-haskell.py")
                self.assertEqual(identity["sha256"], EXPORT._sha256(script.read_bytes()))
                with (
                    patch.dict(os.environ, {"LIBTMUX_DOCS_ACTION_SHA": "v1"}),
                    self.assertRaisesRegex(ValueError, "full commit"),
                ):
                    EXPORT._exporter_identity()

    def test_unqualified_compilers_and_partial_source_refs_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "existing full commit"):
            EXPORT.build_native(FIXTURE, "master")

        def old_toolchain(arguments, _cwd):
            values = {
                "ghc": "9.12.1",
                "haddock": "Haddock version 2.33.0, fixture",
                "cabal": "3.18.2.0",
            }
            return subprocess.CompletedProcess(arguments, 0, values[Path(arguments[0]).name], "")

        with (
            patch.object(EXPORT.shutil, "which", side_effect=lambda name: "/fixture/bin/" + name),
            patch.object(EXPORT, "_git", return_value=REVISION),
            patch.object(EXPORT, "_command", side_effect=old_toolchain),
            self.assertRaisesRegex(ValueError, "requires GHC .* found GHC 9.12.1"),
        ):
            EXPORT.build_native(FIXTURE, REVISION)

    def test_unhandled_native_layouts_are_rejected_instead_of_dropped(self):
        cases = [
            (
                "argument docs",
                '<div class="top"><p class="src"><a id="v:parseSessionId"',
                (
                    '<div class="top"><div class="subs arguments"><p>argument contract</p></div>'
                    '<p class="src"><a id="v:parseSessionId"'
                ),
            ),
            (
                "section prose",
                '<div id="interface">',
                '<div id="interface"><div class="doc"><p>section contract</p></div>',
            ),
            (
                "orphan instances",
                '<div id="interface">',
                '<div id="interface"><div class="subs instances"><p>orphan contract</p></div>',
            ),
            (
                "ordered prose",
                '<div class="doc"><p>Distinct session',
                '<div class="doc"><ol><li>first</li><li>second</li></ol><p>Distinct session',
            ),
            (
                "definition prose",
                '<div class="doc"><p>Distinct session',
                '<div class="doc"><dl><dt>term</dt><dd>meaning</dd></dl><p>Distinct session',
            ),
            (
                "type equation",
                '<span class="keyword">data</span> <a id="t:SessionId"',
                '<span class="keyword">type</span> <a id="t:SessionId"',
            ),
        ]
        for description, before, after in cases:
            with self.subTest(description):
                inputs = _native_inputs()
                self.assertTrue(
                    before in inputs[0]["LibTmux.Id"],
                    "Native fixture marker changed: " + description,
                )
                inputs[0]["LibTmux.Id"] = inputs[0]["LibTmux.Id"].replace(before, after, 1)
                with self.assertRaisesRegex(ValueError, "Unsupported"):
                    EXPORT.extract_modules(*inputs)

    def test_build_identity_matches_the_registered_source_component(self):
        registration = {
            "id": "libtmux-haskell-0.1.0.0-inplace",
            "name": "libtmux-haskell",
            "version": "0.1.0.0",
        }
        component = {
            "type": "configured",
            "component-name": "lib",
            "pkg-name": "libtmux-haskell",
            "pkg-version": "0.1.0.0",
            "id": registration["id"],
            "style": "local",
            "pkg-src": {"type": "local", "path": str(FIXTURE)},
        }
        plan = {
            "compiler-id": "ghc-9.14.1",
            "cabal-version": "3.18.2.0",
            "cabal-lib-version": "3.18.2.0",
            "os": "linux",
            "arch": "x86_64",
            "install-plan": [component],
        }

        def checked(plan):
            return EXPORT._checked_component(plan, FIXTURE, registration, "9.14.1")

        self.assertEqual(checked(plan), component)
        for changed in [
            {"compiler-id": "ghc-9.12.1"},
            {"compiler-id": "ghc-9.14.2"},
            {"cabal-lib-version": "3.16.0.0"},
            {"arch": "aarch64"},
            {"install-plan": []},
        ]:
            with self.subTest(changed), self.assertRaises(ValueError):
                checked({**plan, **changed})
        for changed in [
            {"pkg-version": "9.0.0.0"},
            {"pkg-src": {"type": "local", "path": "/other-source"}},
        ]:
            with self.subTest(changed), self.assertRaises(ValueError):
                checked({**plan, "install-plan": [{**component, **changed}]})

    def test_public_surface_excludes_hidden_modules_and_instance_methods(self):
        result = _artifact()
        symbols = result["symbols"]
        self.assertEqual(len(symbols), 38)
        self.assertEqual(sum(s["kind"] == "module" for s in symbols), 3)
        self.assertFalse(
            any("Internal" in s["id"] or s["name"] in {"show", "rnf", "compare"} for s in symbols)
        )
        self.assertEqual(sum(len(s.get("instances", [])) for s in symbols), 33)

    def test_hidden_and_inconsistent_public_inputs_are_rejected(self):
        inputs = _native_inputs()
        inputs[2] = ["LibTmux.Internal.Budget"]
        inputs[0] = {"LibTmux.Internal.Budget": inputs[0]["LibTmux.Id"]}
        with self.assertRaisesRegex(ValueError, "absent or hidden"):
            EXPORT.extract_modules(*inputs)
        inputs = _native_inputs()
        inputs[1]["inst_ifaces"][0]["visible_exports"].pop()
        with self.assertRaisesRegex(ValueError, "visible-export sets disagree"):
            EXPORT.extract_modules(*inputs)

    def test_authored_links_cannot_target_private_or_absent_declarations(self):
        inputs = _native_inputs()
        inputs[0]["LibTmux.Id"] = inputs[0]["LibTmux.Id"].replace(
            'href="LibTmux-Id.html#v:parsePaneId"',
            'href="LibTmux-Internal-Process.html#v:submit"',
            1,
        )
        with self.assertRaisesRegex(ValueError, "no public target"):
            EXPORT.extract_modules(*inputs)

    def test_duplicate_native_id_is_not_silently_merged(self):
        inputs = _native_inputs()
        inputs[0]["LibTmux.Id"] = inputs[0]["LibTmux.Id"].replace(
            'id="v:input"', 'id="v:expectedPrefix"'
        )
        with self.assertRaisesRegex(ValueError, "Duplicate namespace-aware"):
            EXPORT.extract_modules(*inputs)

    def test_native_source_locations_follow_markers_and_preserve_duplicates(self):
        source = '<span id="line-7"></span><a id="Value"></a><a id="Value"></a>'
        source += '<span id="line-11"></span><a id="Other"></a><a id="Value"></a>'
        self.assertEqual(
            EXPORT._SourceLocations(source).locations, {"Value": [7, 7, 11], "Other": [11]}
        )

    def test_ambiguous_native_source_anchors_keep_a_file_level_link(self):
        inputs = _native_inputs()
        inputs[3]["LibTmux.Id"]["parsePaneId"] = [79, 80]
        result = EXPORT.extract_modules(*inputs)
        parser = next(s for s in result["symbols"] if s["id"] == "LibTmux.Id#v:parsePaneId")
        self.assertNotIn("line", parser["source"])
        self.assertEqual(parser["source"]["file"], "src/LibTmux/Id.hs")

    def test_instance_heads_keep_native_class_links_and_source(self):
        symbols = {s["id"]: s for s in _artifact()["symbols"]}
        instances = symbols["LibTmux.Id#t:PaneId"]["instances"]
        self.assertEqual(
            {item["raw"] for item in instances},
            {
                "instance Eq PaneId",
                "instance Ord PaneId",
                "instance Show PaneId",
                "instance NFData PaneId",
            },
        )
        strict = next(item for item in instances if item["raw"] == "instance NFData PaneId")
        self.assertEqual([ref["text"] for ref in strict["references"]], ["NFData", "PaneId"])
        self.assertTrue(
            strict["references"][0]["href"].startswith(
                "https://hackage.haskell.org/package/deepseq-"
            )
        )
        self.assertEqual(strict["references"][1]["target"], "LibTmux.Id#t:PaneId")
        self.assertEqual(strict["source"]["revision"], REVISION)
        self.assertGreater(strict["source"]["line"], 0)

    def test_native_signature_links_and_constructor_roles_survive(self):
        symbols = {s["id"]: s for s in _artifact()["symbols"]}
        parser = symbols["LibTmux.Id#v:parsePaneId"]["signatures"][0]
        self.assertIn("nativeSpans", parser)
        spans = parser["nativeSpans"]
        self.assertEqual("".join(span["text"] for span in spans), parser["raw"])
        self.assertEqual(
            [(span["text"], span["target"]) for span in spans if "target" in span],
            [("IdError", "LibTmux.Id#t:IdError"), ("PaneId", "LibTmux.Id#t:PaneId")],
        )
        external = {
            span["text"]: span["href"] for span in spans if "href" in span and "target" not in span
        }
        self.assertRegex(external["Text"], r"^https://hackage[.]haskell[.]org/package/text-")
        self.assertRegex(external["Either"], r"^https://hackage[.]haskell[.]org/package/base-")
        self.assertTrue(
            next(span for span in spans if span["text"] == "parsePaneId")["declaration"]
        )
        constructors = [
            signature
            for symbol in symbols.values()
            if symbol["kind"] == "function" and symbol["parent"] != symbol["namespace"]
            for signature in symbol["signatures"]
        ]
        self.assertEqual(len(constructors), 5)
        self.assertTrue(all(signature["methodKind"] == "constructor" for signature in constructors))
        for symbol in symbols.values():
            for signature in symbol["signatures"]:
                self.assertEqual(
                    "".join(span["text"] for span in signature["nativeSpans"]), signature["raw"]
                )

    def test_signature_links_reject_nonpublic_or_unsafe_destinations(self):
        for href in ["LibTmux-Internal-Process.html#v:submit", "#t:Missing", "javascript:alert(1)"]:
            with self.subTest(href=href):
                inputs = _native_inputs()
                marker = '<a id="v:parsePaneId"'
                before, tail = inputs[0]["LibTmux.Id"].split(marker, 1)
                header, after = tail.split("</p>", 1)
                original = 'href="LibTmux-Id.html#t:IdError"'
                self.assertIn(original, header)
                inputs[0]["LibTmux.Id"] = (
                    before + marker + header.replace(original, f'href="{href}"', 1) + "</p>" + after
                )
                with self.assertRaisesRegex(
                    ValueError, "no public target|Unsupported documentation link scheme"
                ):
                    EXPORT.extract_modules(*inputs)

    def test_opaque_ids_do_not_reveal_their_newtype_constructor(self):
        symbols = {s["id"]: s for s in _artifact()["symbols"]}
        self.assertIn("LibTmux.Id#t:PaneId", symbols)
        pane = symbols["LibTmux.Id#t:PaneId"]
        self.assertEqual(pane["signatures"][0]["raw"], "data PaneId")
        self.assertIn("opaque", pane["modifiers"])
        self.assertNotIn("LibTmux.Id#v:PaneId", symbols)
        self.assertNotIn("Word32", pane["signatures"][0]["raw"])

    def test_fields_keep_strict_types_without_inventing_selectors(self):
        symbols = {s["id"]: s for s in _artifact()["symbols"]}
        self.assertIn("LibTmux.Id#v:expectedPrefix", symbols)
        field = symbols["LibTmux.Id#v:expectedPrefix"]
        self.assertEqual(field["kind"], "property")
        self.assertEqual(field["parent"], "LibTmux.Id#t:IdError")
        self.assertEqual(field["signatures"][0]["raw"], "expectedPrefix :: !Char")
        self.assertEqual(field["source"]["line"], 64)
        self.assertIn("LibTmux.Id#v:InvalidId", symbols)

    def test_native_module_prose_groups_links_and_repl_examples_survive(self):
        result = _artifact()
        symbols = {s["id"]: s for s in result["symbols"]}
        self.assertIn("LibTmux.Id", symbols)
        module = symbols["LibTmux.Id"]
        self.assertIn("Parsing and rendering are pure", module["doc"]["body"])
        self.assertIn("LibTmux.Id#v:parsePaneId", module["doc"]["body"])
        self.assertIn(">>> fmap renderWindowId", module["doc"]["body"])
        self.assertIn(
            "Parse external values", [group["title"] for group in result["modules"][0]["groups"]]
        )
        parser = symbols["LibTmux.Id#v:parsePaneId"]
        self.assertEqual(
            parser["signatures"][0]["raw"], "parsePaneId :: Text -> Either IdError PaneId"
        )
        self.assertEqual(parser["source"]["revision"], REVISION)


if __name__ == "__main__":
    unittest.main()
