import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { API_HOSTS, PAGE_EXCEPTIONS, addressSegments, apiHostOf, arityOf, claimedName, linksIn, qualified, terminalSymbol, urlsIn } from '../../scripts/lib/api-destinations.mjs'
import { addressOf, mismatch } from '../../scripts/lib/api-addresses.mjs'
import { judge, judgeLabel, pageIdentity, sourceIdentity } from '../../scripts/lib/api-identities.mjs'
import { PORT_LANGUAGES, languageOfUrl, languageProblem, loadReviewedLinks, doccHeading } from '../../scripts/lib/api-links.mjs'
import { BARE_OWNERS, DEFAULT_NAMES, bareOwners, hintOwners } from '../../scripts/lib/api-sources.mjs'
import { pageHeading } from '../../scripts/lib/api-html.mjs'
import { dataLinks, markdownLinks, normalizeAddress, occurrencesIn } from '../../scripts/lib/api-markdown-links.mjs'
import {
  INVENTORY_SOURCES, MAX_UNVERIFIABLE_SHARE, UNVERIFIABLE_REASONS, checkApiEvidence, expectationsOf, expectedSymbols, inventoryDigest, mentions, needsCheck, readPage, recordProblems, sameAddress, sectionAt, slugSymbol,
} from '../../scripts/lib/api-destination-verification.mjs'
import evidence from '../src/data/api-destination-evidence.json'
import { API_MODEL_PORTS } from '../src/lib/ports'

const root = new URL('../../', import.meta.url).pathname

describe('what the verifier reads from a page', () => {
  it('matches a symbol as a whole word, never inside another', () => {
    expect(mentions('SetAlgebra Protocol', 'Set')).toBe(false)
    expect(mentions('Set (Java SE 21 & JDK 21)', 'Set')).toBe(true)
    // An underscore joins words into one name: `map` is not in `unordered_map` or `map_or`.
    expect(mentions('the_iterable_protocol', 'iterable')).toBe(false)
    expect(mentions('std::unordered_map', 'map')).toBe(false)
    expect(mentions('std::map', 'map')).toBe(true)
    expect(mentions('std-fixture-tmp_path', 'tmp_path')).toBe(true)
    expect(mentions('Vector in std::vector - Rust', 'Vec')).toBe(false)
    expect(mentions('Base.sort!', 'sort')).toBe(false)
    expect(mentions('map_or', 'map')).toBe(false)
  })

  it('opens the text after a heading when the anchor wraps the heading', () => {
    const html = '<html><head><title>Annotations</title></head><body>'
      + '<div id="documenting-types"><a href="#documenting-types">link</a><h2>Documenting Types</h2></div>'
      + '<p>Recognized types: <code>nil</code>, <code>any</code>.</p><h2 id="next">Next</h2></body></html>'
    const page = readPage(html)
    expect(page.anchors.map((anchor) => anchor.id)).toEqual(['documenting-types', 'next'])
    expect(page.headings.map((heading) => heading.text)).toEqual(['Documenting Types', 'Next'])
  })

  it('joins the words a page breaks with <wbr>, as Microsoft Learn does', () => {
    expect(readPage('<h1>File<wbr>Info Class</h1>').headings[0]?.text).toBe('FileInfo Class')
  })

  it('treats a locale, a view and a trailing slash as the same address, and a moved page as another', () => {
    expect(sameAddress('https://learn.microsoft.com/dotnet/api/system.string', 'https://learn.microsoft.com/en-us/dotnet/api/system.string?view=net-10.0')).toBe(true)
    expect(sameAddress('https://example.org/a/b/', 'https://example.org/a/b')).toBe(true)
    expect(sameAddress('https://en.cppreference.com/w/cpp/container/vector', 'https://en.cppreference.com/cpp/container/vector')).toBe(false)
    expect(sameAddress('https://hexdocs.pm/elixir/Enum.html', 'https://elixir.hexdocs.pm/Enum.html')).toBe(false)
    expect(sameAddress('https://docs.junit.org/current/api/x.html', 'https://docs.junit.org/6.1.3/api/x.html')).toBe(false)
    // A path's case is part of its name: MDN answers /map with a redirect to /Map.
    expect(sameAddress('https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/map', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map')).toBe(false)
  })

  it('reads the symbol a name asks for, and the one an address names', () => {
    expect(terminalSymbol('java', 'Optional.of')).toBe('of')
    expect(terminalSymbol('java', 'java.util.concurrent.Flow.Publisher')).toBe('Publisher')
    expect(terminalSymbol('csharp', 'int')).toBe('Int32')
    expect(terminalSymbol('elixir', 'Enum.member?/2')).toBe('member?')
    expect(terminalSymbol('clojure', 'clojure.datafy/datafy')).toBe('datafy')
    expect(terminalSymbol('ts', 'ReadonlyMap')).toBe('Map')
    expect(terminalSymbol('powershell', 'Get-Member')).toBe('Get-Member')
    expect(slugSymbol('https://doc.rust-lang.org/std/vec/struct.Vec.html')).toBe('Vec')
    expect(slugSymbol('https://learn.microsoft.com/dotnet/api/system.threading.tasks.task.whenall')).toBe('whenall')
    expect(slugSymbol('https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Optional.html#of(T)')).toBe('Optional')
    expect(slugSymbol('https://kotlinlang.org/api/core/kotlin-stdlib/kotlin.time/to-kotlin-duration.html')).toBe('to-kotlin-duration')
    expect(slugSymbol('https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_commonparameters?view=powershell-7.4')).toBe('commonparameters')
  })

  it('ends a fragment\'s section at the next entry, not at the next heading', () => {
    const entries = '<h1>Built-in Functions</h1><dl><dt id="abs">abs(x)</dt><dd>Return the absolute value of an int.</dd><dt id="int">int(x)</dt><dd>Return an integer.</dd></dl><h2 id="later">Later</h2>'
    const page = readPage(`<html><head><title>Built-in Functions</title></head><body>${entries}</body></html>`)
    expect(sectionAt(page, 'abs')).toContain('absolute value of an int')
    expect(sectionAt(page, 'abs')).not.toContain('Return an integer')
    expect(sectionAt(page, 'int')).toBe('int(x) Return an integer.')
  })

  it('opens the text after a heading when the anchor is inside it, as the JLS writes it', () => {
    const page = readPage('<html><body><h3 class="title"><a name="jls-4.2.1"></a>4.2.1. Integral Types</h3><p><a name="jls-4.2.1-100"></a>The values of byte, short and int.</p><h3><a name="jls-4.2.2"></a>4.2.2. Operations</h3></body></html>')
    expect(sectionAt(page, 'jls-4.2.1')).toBe('The values of byte, short and int.')
  })

  it('reads the path an address spells, to the member its fragment names', () => {
    const path = (url: string) => addressOf(url)?.path
    expect(path('https://doc.rust-lang.org/std/io/struct.Error.html')).toEqual(['std', 'io', 'Error'])
    expect(path('https://doc.rust-lang.org/std/iter/trait.Iterator.html#method.next')).toEqual(['std', 'iter', 'Iterator', 'next'])
    expect(path('https://pkg.go.dev/errors#Join')).toEqual(['errors', 'Join'])
    expect(path('https://pkg.go.dev/github.com/modelcontextprotocol/go-sdk@v1.6.1/mcp#Transport')).toEqual(['github.com', 'modelcontextprotocol', 'go-sdk', 'mcp', 'Transport'])
    expect(path('https://docs.python.org/3/library/warnings.html#warnings.warn')).toEqual(['warnings', 'warn'])
    expect(path('https://docs.julialang.org/en/v1/base/base/#Core.String-Tuple%7BAbstractString%7D')).toEqual(['Core', 'String'])
    expect(path('https://elixir.hexdocs.pm/Enum.html#member?/2')).toEqual(['Enum', 'member?'])
    expect(path('https://gofastmcp.com/docs/python-sdk/fastmcp-server-server#fastmcp')).toEqual(['fastmcp', 'server', 'server', 'fastmcp'])
    expect(addressOf('https://elixir.hexdocs.pm/Enum.html#member?/2')?.arity).toBe('2')
    expect(path('https://clojure.github.io/clojure/clojure.datafy-api.html#clojure.datafy/datafy')).toEqual(['clojure', 'datafy', 'datafy'])
    expect(path('https://clojure.github.io/spec.alpha/clojure.spec.alpha-api.html')).toEqual(['clojure', 'spec', 'alpha'])
    expect(path('https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Flow.Subscription.html#request(long)')?.slice(-8)).toEqual(['java', 'base', 'java', 'util', 'concurrent', 'Flow', 'Subscription', 'request'])
    expect(path('https://www.scala-lang.org/api/3.x/scala/util/Using$.html#resource-fffffb81')).toEqual(['api', '3', 'x', 'scala', 'util', 'Using', 'resource'])
    expect(path('https://learn.microsoft.com/dotnet/api/system.collections.generic.ienumerable-1')).toEqual(['system', 'collections', 'generic', 'ienumerable'])
    expect(path('https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_commonparameters?view=powershell-7.4')).toEqual(['microsoft', 'powershell', 'core', 'about', 'commonparameters'])
    // A fragment that is a heading names no entry, and a host with no symbol address has none to read.
    expect(addressOf('https://docs.python.org/3/glossary.html#term-generator')?.fragment).toBe('heading')
    expect(addressOf('https://elixir.hexdocs.pm/typespecs.html#basic-types')?.fragment).toBe('heading')
    expect(addressOf('https://clojure.github.io/clojure/clojure.datafy-api.html#overview')?.fragment).toBe('heading')
    expect(addressOf('https://en.cppreference.com/cpp/container/vector')).toBeUndefined()
    expect(addressOf('https://www.lua.org/manual/5.4/manual.html#2.1')).toBeUndefined()
  })

  it('ends a name at the address, whole: the symbol, then each package, module or type before it', () => {
    const rust = addressOf('https://doc.rust-lang.org/std/io/struct.Error.html')!
    expect(mismatch(['Error'], rust)).toBeUndefined()
    expect(mismatch(['io', 'Error'], rust)).toBeUndefined()
    expect(mismatch(['std', 'io', 'Error'], rust)).toBeUndefined()
    expect(mismatch(['std', 'fmt', 'Error'], rust)).toBe('owner')
    expect(mismatch(['Errors'], rust)).toBe('symbol')
    // An identifier is compared whole: `sort` is not `sort!`, nor `warn` the `warn_explicit` beside it.
    expect(mismatch(['Base', 'sort'], addressOf('https://docs.julialang.org/en/v1/base/sort/#Base.sort!')!)).toBe('symbol')
    expect(mismatch(['warnings', 'warn'], addressOf('https://docs.python.org/3/library/warnings.html#warnings.warn_explicit')!)).toBe('symbol')
    expect(mismatch(['os', 'path', 'join'], addressOf('https://docs.python.org/3/builtins/stdtypes.html#str.join')!)).toBe('owner')
    expect(mismatch(['System', 'Threading', 'Timer'], addressOf('https://learn.microsoft.com/dotnet/api/system.timers.timer')!)).toBe('owner')
    expect(mismatch(['System', 'Threading', 'Timer'], addressOf('https://learn.microsoft.com/dotnet/api/system.threading.timer')!)).toBeUndefined()
    expect(mismatch(['errors', 'Join'], addressOf('https://pkg.go.dev/strings#Join')!)).toBe('owner')
    // A Clojure var is written after its namespace and a slash, as autodoc anchors it.
    const datafy = addressOf('https://clojure.github.io/clojure/clojure.datafy-api.html#clojure.datafy/datafy')!
    expect(mismatch(addressSegments('clojure', 'clojure.datafy/datafy'), datafy)).toBeUndefined()
    expect(mismatch(addressSegments('clojure', 'clojure.datafy/nav'), datafy)).toBe('symbol')
    expect(mismatch(addressSegments('clojure', 'clojure.core.protocols/datafy'), datafy)).toBe('owner')
  })

  it('writes a name as its address would: aliases applied, the root marker and an operand count off', () => {
    expect(addressSegments('go', 'sdk.Transport')).toEqual(['sdk', 'Transport'])
    expect(addressSegments('scala', 'cats.effect.Async')).toEqual(['cats', 'effect', 'kernel', 'Async'])
    expect(addressSegments('scala', '_root_.cats.effect.IO')).toEqual(['cats', 'effect', 'IO'])
    expect(arityOf('Enum.map/2')).toBe('2')
    expect(arityOf('HTTP/2')).toBe('2')
    expect(arityOf('Enum.map')).toBeUndefined()
    expect(qualified({ imports: { t: 'typing' } } as never, 't.Generic')).toBe('typing.Generic')
    expect(qualified({} as never, 't.Generic')).toBe('t.Generic')
  })

  it('attaches a reviewed exception to one name at one exact address, and to no other', () => {
    const uses = (port: string, name: string) => [{ port, name, source: 'builtin' }]
    const at = (url: string, port: string, name: string) => expectationsOf({ url, uses: uses(port, name) })[0]?.exception
    expect(at('https://en.cppreference.com/cpp/chrono/duration', 'cxx', 'std::chrono::milliseconds')?.tier).toBe('listed')
    expect(at('https://en.cppreference.com/cpp/chrono/steady_clock', 'cxx', 'std::chrono::milliseconds')).toBeUndefined()
    expect(at('https://en.cppreference.com/cpp/chrono/duration', 'cxx', 'std::chrono::hours')).toBeUndefined()
    expect(at('https://en.cppreference.com/cpp/container/vector', 'cxx', 'bool')).toBeUndefined()
    expect(at('https://www.lua.org/manual/5.4/manual.html#2.1', 'lua', 'nil')?.tier).toBe('section')
    expect(at('https://www.lua.org/manual/5.4/manual.html#2.2', 'lua', 'nil')).toBeUndefined()
    expect(at('https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.2.5', 'java', 'boolean')?.tier).toBe('section')
    expect(at('https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.9', 'java', 'boolean')).toBeUndefined()
    expect(at('https://elixir.hexdocs.pm/typespecs.html#basic-types', 'elixir', 'atom')?.tier).toBe('section')
    expect(at('https://elixir.hexdocs.pm/typespecs.html#literals', 'elixir', 'atom')).toBeUndefined()
    expect(at('https://docs.python.org/3/builtins/functions.html#abs', 'py', 'int')).toBeUndefined()
    // Every exception names an address with a fragment or a page of its own, a reason, and at least one name.
    for (const entry of PAGE_EXCEPTIONS as unknown as { tier: string; url: string; names: string[]; reason: string }[]) {
      expect(['listed', 'section'], entry.url).toContain(entry.tier)
      expect(entry.reason.length, entry.url).toBeGreaterThan(20)
      expect(entry.names.length, entry.url).toBeGreaterThan(0)
      expect(entry.url, 'an address, not a prefix').not.toMatch(/#$/)
      expect(new URL(entry.url).pathname, 'an address, not a host').not.toBe('/')
    }
  })

  it('names the contradictions in a record, and what the evidence may leave open', () => {
    const passing = { url: 'https://docs.python.org/3/builtins/functions.html#int', host: 'docs.python.org', ok: true, status: 200, via: 'html', terminal: [{ symbol: 'int', at: 'fragment' }] }
    expect(recordProblems(passing)).toEqual([])
    expect(recordProblems({ ...passing, status: 404 })[0]).toMatch(/passing with the status 404/)
    expect(recordProblems({ ...passing, failure: 'fragment' })[0]).toMatch(/passing yet carries failure/)
    expect(recordProblems({ ...passing, finalUrl: 'https://example.org/' })[0]).toMatch(/passing yet carries finalUrl/)
    expect(recordProblems({ ...passing, host: 'example.org' })[0]).toMatch(/recorded under the host/)
    expect(recordProblems({ ...passing, via: undefined })[0]).toMatch(/without saying how the host was read/)
    expect(recordProblems({ ...passing, terminal: [{ symbol: 'int', at: 'heading' }] })[0]).toMatch(/never reports/)
    expect(recordProblems({ ...passing, terminal: [{ symbol: 'int', at: 'identity' }] })[0]).toMatch(/found by identity without the identity/)
    expect(recordProblems({ ...passing, ok: false })[0]).toMatch(/neither passes nor says why/)
    expect(recordProblems({ ...passing, ok: false, unverifiable: 'blocked' })[0]).toMatch(/no reason the verifier gives/)
    expect(recordProblems({ ...passing, ok: false, unverifiable: 'n/a' })[0]).toMatch(/no reason the verifier gives/)
    for (const reason of ['the request failed (EAI_AGAIN)', 'the host rate-limited the request (429)', 'the host blocks the request (403)', 'the page is rendered in the browser and serves no readable content']) {
      expect(recordProblems({ ...passing, ok: false, unverifiable: reason, status: 0, terminal: undefined })).toEqual([])
    }
    expect(MAX_UNVERIFIABLE_SHARE).toBeGreaterThan(0)
    expect(MAX_UNVERIFIABLE_SHARE).toBeLessThan(0.5)
  })

  it('asks a name once per symbol and ignores names that stand for a concept', () => {
    const destination = {
      url: 'https://example.org/x', host: 'example.org',
      uses: [
        { port: 'java', name: 'Optional', source: 'type' }, { port: 'java', name: 'java.util.Optional', source: 'prose' },
        { port: 'java', name: 'finally', source: 'keyword' }, { port: '', name: 'site/src/lib/api-glossary.ts', source: 'authored' },
      ],
    }
    expect(expectedSymbols(destination)).toEqual(['Optional'])
  })

  it('finds the links a text names without the punctuation around them', () => {
    expect(urlsIn('See [x](https://docs.python.org/3/library/re.html#re.sub), or https://go.dev/ref/spec#Constants.')).toEqual([
      'https://docs.python.org/3/library/re.html#re.sub', 'https://go.dev/ref/spec#Constants',
    ])
    expect(urlsIn('https://doc.rust-lang.org/std/${page}')).toEqual([])
  })

  it('knows which hosts document a language or an SDK', () => {
    expect(apiHostOf('https://ocaml.org/manual/5.5/api/Iarray.html#TYPEt')).toBe('ocaml.org')
    expect(languageOfUrl('https://ocaml.org/manual/5.5/api/Iarray.html#TYPEt')).toBe('ocaml')
    expect(languageProblem('ocaml', 'https://ocaml.org/manual/5.5/api/Iarray.html#TYPEt')).toBeUndefined()
    const url = 'https://ocaml.org/manual/5.5/api/Iarray.html#TYPEt'
    const html = '<title>OCaml library : Iarray</title><h1>Module <a>Iarray</a></h1><pre><span id="TYPEt"><span>type</span> <code>\'a</code> t</span> = <code>\'a iarray</code></pre>'
    const identity = pageIdentity(url, readPage(html))
    expect(identity).toMatchObject({ kind: 'type', path: ['Iarray', 't'] })
    expect(judge(sourceIdentity({ port: 'ocaml', name: 'Iarray.t', source: 'type' }), identity)).toBeUndefined()
    expect(judge(sourceIdentity({ port: 'ocaml', name: 'Seq.t', source: 'type' }), identity)).toMatchObject({ failure: 'owner' })
    expect(pageIdentity(url, readPage(html.replace('<span>type</span>', '<span>val</span>')))).toMatchObject({ kind: 'other' })
    expect(apiHostOf('https://pkg.go.dev/time#Duration')).toBe('pkg.go.dev')
    expect(apiHostOf('https://elixir.hexdocs.pm/Enum.html')).toBe('elixir.hexdocs.pm')
    expect(apiHostOf('https://github.com/libtmux/libtmux')).toBeUndefined()
    expect(API_HOSTS.has('docs.oracle.com')).toBe(true)
  })

  it('checks OCaml value anchors against their declaration and owning module', () => {
    const url = 'https://ocaml.org/manual/5.5/api/Seq.html#VALfilter'
    const html = '<title>OCaml library : Seq</title><h1>Module <a>Seq</a></h1><pre><span id="VALfilter"><span>val</span> filter</span> : (\'a -&gt; bool) -&gt; \'a t -&gt; \'a t</pre>'
    expect(addressOf(url)).toMatchObject({ path: ['Seq', 'filter'], exact: true, fragment: 'member' })
    const identity = pageIdentity(url, readPage(html))
    expect(identity).toMatchObject({ kind: 'member', path: ['Seq', 'filter'] })
    expect(judge(sourceIdentity({ port: 'ocaml', name: 'Seq.filter', source: 'builtin' }), identity)).toBeUndefined()
    expect(judge(sourceIdentity({ port: 'ocaml', name: 'List.filter', source: 'builtin' }), identity)).toMatchObject({ failure: 'owner' })
    for (const forged of [html.replace('<span>val</span>', '<span>type</span>'), html.replace('> filter</span>', '> invented</span>')]) {
      expect(pageIdentity(url, readPage(forged))).toMatchObject({ kind: 'other' })
    }
    for (const name of ['List', 'Unix']) {
      const module = pageIdentity(`https://ocaml.org/manual/5.5/api/${name}.html`, readPage(`<title>OCaml library : ${name}</title><h1>Module <a>${name}</a></h1>`))
      expect(judge(sourceIdentity({ port: 'ocaml', name, source: 'builtin' }), module), name).toBeUndefined()
    }
  })

  it('checks OCaml variant constructors against their type and declared name', () => {
    const html = '<title>OCaml library : Option</title><h1>Module <a>Option</a></h1>'
      + '<pre><span id="TYPEt">type \'a t</span> = \'a option = </pre><table class="typetable">'
      + '<tr><td><code><span id="TYPEELTt.None"><span class="constructor">None</span></span></code></td></tr>'
      + '<tr><td><code><span id="TYPEELTt.Some"><span class="constructor">Some</span></span> of \'a</code></td></tr></table>'
    for (const name of ['None', 'Some']) {
      const url = `https://ocaml.org/manual/5.5/api/Option.html#TYPEELTt.${name}`
      expect(addressOf(url)).toMatchObject({ path: ['Option', name], exact: true, fragment: 'member' })
      const identity = pageIdentity(url, readPage(html))
      expect(identity).toMatchObject({ via: 'ocamldoc', declared: 'constructor', kind: 'member', path: ['Option', name] })
      expect(judge(sourceIdentity({ port: 'ocaml', name: `Option.${name}`, source: 'builtin' }), identity)).toBeUndefined()
      expect(judge(sourceIdentity({ port: 'ocaml', name: `Other.${name}`, source: 'builtin' }), identity)).toMatchObject({ failure: 'owner' })
      for (const forged of [html.replace('type \'a t', 'type \'a other'),
        html.replace(`class="constructor">${name}`, 'class="constructor">Invented'),
        html.replace(`class="constructor">${name}`, `class="type">${name}`),
        html.replace(`class="constructor">${name}`, `data-class="constructor">${name}`),
        html.replace(`class="constructor">${name}`, `data-note.text=" class='constructor' ">${name}`),
        html.replace(`class="constructor">${name}`, `title=" class='constructor'">${name}`),
        html.replace(`class="constructor">${name}`, `title="<span class='constructor' ">${name}`),
        html.replace(`<span class="constructor">${name}</span>`, `<b title="<span class='constructor' ">${name}</b>`),
        html.replace(`class="constructor">${name}`, `><!-- <span class='constructor' -->${name}`)]) {
        expect(pageIdentity(url, readPage(forged))).toMatchObject({ kind: 'other' })
      }
    }
  })

  it('matches complete OCaml identifiers including apostrophes in value and type declarations', () => {
    const actual = []
    const expected = []
    for (const [prefix, keyword, base, kind] of [['VAL', 'val', 'filter', 'member'], ['TYPE', 'type', 't', 'type']]) {
      for (const name of [base, `${base}'`, `${base}''`, `${base}'item`]) {
        for (const declared of [name, `${name}'`, `${name}''`, `${name}_other`, `${name}2`]) {
          const url = `https://ocaml.org/manual/5.5/api/Seq.html#${prefix}${name}`
          const html = `<title>OCaml library : Seq</title><h1>Module <a>Seq</a></h1><pre><span id="${prefix}${name}">${keyword} ${keyword === 'type' ? "'a " : ''}${declared}</span>${keyword === 'type' ? ' = unit' : ' : unit'}</pre>`
          const identity = pageIdentity(url, readPage(html))
          if (!identity) throw new Error(`Missing OCaml page identity for ${prefix}${name}`)
          actual.push([prefix, name, declared, identity.kind, identity.kind === 'other' ? [] : identity.path])
          expected.push([prefix, name, declared, name === declared ? kind : 'other', name === declared ? ['Seq', name] : []])
        }
      }
    }
    expect(actual).toEqual(expected)
  })
})

describe('what a name says it is', () => {
  const identity = (port: string, name: string, extra: object = {}) => sourceIdentity({ port, name, source: 'builtin', ...extra })

  it('keeps the whole path after generics, calls and subscripts', () => {
    expect(identity('rs', 'Option<T>::map').segments).toEqual(['Option', 'map'])
    expect(identity('rs', 'Vec<u8>::push').segments).toEqual(['Vec', 'push'])
    expect(identity('cxx', 'std::vector<int>::push_back').segments).toEqual(['std', 'vector', 'push_back'])
    expect(identity('java', 'List<String>.add').segments).toEqual(['List', 'add'])
    expect(identity('rs', 'HashMap<K, V>::get').symbol).toBe('get')
  })

  it('reads the kind, the operand count and the parameters a name writes', () => {
    expect(identity('elixir', 't:Supervisor.child_spec/0')).toMatchObject({ kind: 'type', arity: 0, symbol: 'child_spec' })
    expect(identity('elixir', 'Application.start/2')).toMatchObject({ kind: 'member', arity: 2 })
    expect(identity('elixir', 'c:Application.start/2')).toMatchObject({ kind: 'callback' })
    expect(identity('csharp', 'ILogger<TCategoryName>')).toMatchObject({ arity: 1, kind: 'type' })
    expect(identity('csharp', 'IEnumerable').arity).toBe(1)
    expect(identity('java', 'Process.waitFor(long, TimeUnit)').params).toEqual(['long', 'TimeUnit'])
    expect(identity('java', 'System.getenv()').params).toEqual([])
    expect(identity('java', 'System.getenv').params).toBeUndefined()
    expect(identity('kotlin', 'Dispatchers').kind).toBe('object')
    expect(identity('kotlin', 'kotlinx.coroutines.Dispatchers.IO').kind).toBe('member')
    expect(identity('fsharp', 'Seq').kind).toBe('module')
    expect(identity('scala', 'Using').kind).toBe('object')
    expect(identity('ts', 'string')).toMatchObject({ symbol: 'String', aliased: true })
  })

  it('names the call a code span makes, without the values or the block it passes', () => {
    expect(claimedName('Optional.of(false)')).toBe('Optional.of')
    expect(claimedName('Process.waitFor(long, TimeUnit)')).toBe('Process.waitFor(long, TimeUnit)')
    // A block after the arguments is the call's last argument, as Scala and Kotlin write it.
    const resource = claimedName('Using.resource(Server.start()) { server => ... }')
    expect(resource).toBe('Using.resource(Server.start())')
    expect(identity('scala', resource)).toMatchObject({ segments: ['Using', 'resource'], symbol: 'resource' })
  })

  it('ties a Go qualifier to the import path it stands for', () => {
    const mcp = { path: ['github.com/modelcontextprotocol/go-sdk/mcp', 'Transport'], kind: 'type', declared: 'type' }
    expect(judge(identity('go', 'sdk.Transport'), mcp)).toBeUndefined()
    expect(judge(identity('go', 'mcp.Transport'), mcp)).toBeUndefined()
    expect(judge(identity('go', 'errors.Is'), { path: ['errors', 'Is'], kind: 'member', declared: 'function' })).toBeUndefined()
    expect(judge(identity('go', 'errors.Is'), { path: ['github.com/pkg/errors', 'Is'], kind: 'member', declared: 'function' })).toMatchObject({ failure: 'owner' })
    expect(judge(identity('go', 'template.New'), { path: ['html/template', 'New'], kind: 'member', declared: 'function' })).toMatchObject({ failure: 'owner' })
    expect(judge(identity('go', 'template.New'), { path: ['text/template', 'New'], kind: 'member', declared: 'function' })).toBeUndefined()
  })

  it('refuses a bare name no table gives an owner', () => {
    expect(judge(identity('java', 'Widget'), { path: ['com', 'example', 'Widget'], kind: 'type', declared: 'class' })).toMatchObject({ failure: 'owner' })
    expect(judge(identity('java', 'Duration'), { path: ['javax', 'xml', 'datatype', 'Duration'], kind: 'type', declared: 'class' })).toMatchObject({ failure: 'owner' })
    expect(judge(identity('java', 'Duration'), { path: ['java', 'time', 'Duration'], kind: 'type', declared: 'class' })).toBeUndefined()
    expect(judge(identity('java', 'IllegalArgumentException'), { path: ['java', 'lang', 'IllegalArgumentException'], kind: 'type', declared: 'class' })).toBeUndefined()
    expect(judge(identity('py', 'run'), { path: ['subprocess', 'run'], kind: 'member', declared: 'function' })).toMatchObject({ failure: 'owner' })
    expect(judge(identity('py', 'open'), { path: ['open'], kind: 'member', declared: 'function' })).toBeUndefined()
  })

  it('accepts a bare member written in the docs of a type that extends its owner, and no other', () => {
    const close = { path: ['java', 'lang', 'AutoCloseable', 'close'], kind: 'member', declared: 'method' }
    expect(judge(identity('scala', 'close()'), close)).toMatchObject({ failure: 'owner' })
    expect(judge(identity('scala', 'close()', { owners: ['AutoCloseable'] }), close)).toBeUndefined()
    expect(judge(identity('scala', 'close()', { owners: ['Comparable'] }), close)).toMatchObject({ failure: 'owner' })
  })

  it('tells a kind from a kind, and a page of the manual from a symbol', () => {
    expect(judge(identity('elixir', 'Application.start/2'), { path: ['Application', 'start'], kind: 'callback', declared: 'callback', arity: 2 })).toMatchObject({ failure: 'kind' })
    expect(judge(identity('scala', 'IO'), { path: ['cats', 'effect', 'IO'], kind: 'object', declared: 'object' })).toMatchObject({ failure: 'kind' })
    expect(judge(identity('py', 'default'), { path: ['default'], kind: 'other', declared: 'fragment' })).toMatchObject({ failure: 'kind' })
    expect(judge(identity('py', 'search'), { path: [], kind: 'other', declared: 'page' })).toMatchObject({ failure: 'kind' })
    expect(judge(identity('cxx', 'bool'), { path: ['bool'], kind: 'keyword', declared: 'keyword' })).toBeUndefined()
  })

  it('compares operand counts and parameter lists where the name writes them', () => {
    expect(judge(identity('csharp', 'ILogger'), { path: ['Microsoft', 'Extensions', 'Logging', 'ILogger'], kind: 'type', declared: 'interface', arity: 1, via: 'learn' })).toMatchObject({ failure: 'arity' })
    expect(judge(identity('elixir', 'Enum.reduce/2'), { path: ['Enum', 'reduce'], kind: 'member', declared: 'function', arity: 3, via: 'exdoc' })).toMatchObject({ failure: 'arity' })
    expect(judge(identity('java', 'System.getenv()'), { path: ['java', 'lang', 'System', 'getenv'], kind: 'member', declared: 'method', params: ['String'] })).toMatchObject({ failure: 'params' })
    expect(judge(identity('java', 'System.getenv'), { path: ['java', 'lang', 'System', 'getenv'], kind: 'member', declared: 'method', params: ['String'] })).toBeUndefined()
  })

  it('compares words on a link with the symbol the page documents', () => {
    const strip = { path: ['Base', 'strip'], kind: 'member', declared: 'function' }
    expect(judgeLabel('strip', strip)).toBeUndefined()
    expect(judgeLabel('`Base.strip`', strip)).toBeUndefined()
    expect(judgeLabel('lstrip', strip)).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`tokio::select!`', { path: ['tokio', 'select'], kind: 'member', declared: 'macro' })).toBeUndefined()
  })

  it('finds the words of each link a text writes, in every form a Markdown link takes', () => {
    const url = 'https://x.org/a'
    const pair = (text: string) => markdownLinks(text).pairs
    expect(pair(`See [\`a\`](${url}) and [the b][b] or [c][missing].\n\n[b]: https://x.org/b`)).toEqual([{ label: '`a`', url }, { label: 'the b', url: 'https://x.org/b' }])
    expect(pair(`[a](${url} "title")`)).toEqual([{ label: 'a', url }])
    expect(pair(`[a](<${url}>)`)).toEqual([{ label: 'a', url }])
    expect(pair(`<${url}>`)).toEqual([{ label: url, url }])
    expect(pair(`[a][]\n\n[a]: ${url}`)).toEqual([{ label: 'a', url }])
    expect(pair(`[a]\n\n[a]: ${url} 'title'`)).toEqual([{ label: 'a', url }])
    expect(pair(`[a][o]\n\n[o]: <${url}>`)).toEqual([{ label: 'a', url }])
    expect(pair(`<a href="${url}">a</a>`)).toEqual([{ label: 'a', url }])
    expect(pair(`See <a class="x" href='${url}'>a <b>b</b></a> here`)).toEqual([{ label: 'a b', url }])
    expect(pair(`[\`a[0]\`](${url})`)).toEqual([{ label: '`a[0]`', url }])
    expect(pair('[a](https://x.org/f_(b))')).toEqual([{ label: 'a', url: 'https://x.org/f_(b)' }])
    expect(markdownLinks(`[a](${url}) and <${url}> and [b](https://x.org/b "t")`).loose).toEqual([])
  })

  it('reports an address written outside a link as loose, so that a form the parser does not know cannot pass by being missed', () => {
    const url = 'https://x.org/a'
    expect(markdownLinks(`See ${url} here.`).loose).toEqual([url])
    expect(markdownLinks(`Run \`curl ${url}\` here.`).loose).toEqual([url])
    expect(markdownLinks(`\`\`\`sh\ncurl ${url}\n\`\`\``).loose).toEqual([url])
    expect(markdownLinks(`![diagram](${url})`).loose).toEqual([url])
    expect(markdownLinks(`See nothing.\n\n[o]: ${url}`).loose).toEqual([url])
    expect(markdownLinks(`[a](${url}) and again ${url}`).loose).toEqual([url])
    expect(markdownLinks(`[](${url})`).loose).toEqual([url])
    const front = `---\nsource: ${url}\n---\n`
    expect(markdownLinks(`${front}See [a](https://x.org/b).`, { front: front.length })).toEqual({ pairs: [{ label: 'a', url: 'https://x.org/b' }], loose: [url] })
    // The address in front matter is loose even when the body links to the same page: front matter is not prose.
    expect(markdownLinks(`${front}[a](${url})`, { front: front.length }).loose).toEqual([url])
  })

  it('reads the entities a reader sees through: in an anchor\'s address and words, and in text that decodes into an address', () => {
    expect(markdownLinks('<a href="https&#58;//x.org/a?b=1&amp;c=2">Rust&nbsp;structs &amp; enums</a>')).toEqual({ pairs: [{ label: 'Rust structs & enums', url: 'https://x.org/a?b=1&c=2' }], loose: [] })
    expect(markdownLinks('See https:&#47;&#47;docs.python.org/3/library/os.html here').loose).toEqual(['https://docs.python.org/3/library/os.html'])
    expect(markdownLinks('See [a](https://x.org/a) and https:&#47;&#47;y.org/b').loose).toEqual(['https://y.org/b'])
  })

  it('does not take an image in the words of a link for a link', () => {
    const address = 'https://docs.python.org/3/library/os.html#os.environ'
    expect(markdownLinks(`See [![alt](${address})](https://example.org) here`).loose).toEqual([address])
    expect(markdownLinks(`See [![alt][i]](https://example.org) here\n\n[i]: ${address}`).loose).toEqual([address])
    expect(markdownLinks(`See [a](${address}) here`).loose).toEqual([])
  })

  it('reads an address the way a browser does, however it is written', () => {
    expect(normalizeAddress('HTTPS://Docs.Python.org/3/library/os.html#X')).toBe('https://docs.python.org/3/library/os.html#X')
    expect(normalizeAddress('//docs.python.org/3/library/sys.html')).toBe('https://docs.python.org/3/library/sys.html')
    expect(normalizeAddress('https://docs.python.org./3/library/os.html')).toBe('https://docs.python.org/3/library/os.html')
    expect(normalizeAddress('www.lua.org/manual/5.4/')).toBe('http://www.lua.org/manual/5.4/')
    expect(normalizeAddress('http://docs.python.org/3/')).toBe('http://docs.python.org/3/')
    expect(normalizeAddress('/en/python/latest/')).toBe('/en/python/latest/')
    for (const written of ['HTTPS://DOCS.PYTHON.ORG/3/', '//docs.python.org/3/', 'https://docs.python.org./3/', 'http://docs.python.org/3/', 'www.lua.org/manual/']) {
      expect(apiHostOf(written), written).toBeDefined()
    }
    expect(apiHostOf('//example.org/a')).toBeUndefined()
  })

  it('finds an address in every form a renderer links, and not a comment', () => {
    const text = 'a HTTPS://X.org/a b http://y.org/b c //docs.python.org/3/sys.html d www.lua.org/manual e // a comment f https://z.org/q. g ftp://x.org/a h wwwx.org'
    expect(occurrencesIn(text).map((found) => found.url)).toEqual(['HTTPS://X.org/a', 'http://y.org/b', '//docs.python.org/3/sys.html', 'www.lua.org/manual', 'https://z.org/q'])
    expect(markdownLinks('See //docs.python.org/3/sys.html and www.lua.org/manual/ and HTTPS://X.org/a.').loose).toEqual(['//docs.python.org/3/sys.html', 'www.lua.org/manual/', 'HTTPS://X.org/a'])
    expect(markdownLinks('[os.environ](//docs.python.org/3/library/sys.html)')).toEqual({ pairs: [{ label: 'os.environ', url: '//docs.python.org/3/library/sys.html' }], loose: [] })
  })

  it('reads the pairs a data file writes, and the addresses it writes any other way', () => {
    const text = `{ title: 'Python classes', url: 'https://docs.python.org/3/tutorial/classes.html' }, { title: "Go types", url: "https://go.dev/ref/spec#Types" }\nconst HELP = 'https://x.org/help'`
    expect(dataLinks(text)).toEqual({
      pairs: [{ label: 'Python classes', url: 'https://docs.python.org/3/tutorial/classes.html' }, { label: 'Go types', url: 'https://go.dev/ref/spec#Types' }],
      loose: ['https://x.org/help'],
    })
    expect([...linksIn(`See [a](https://x.org/a) and ${text}`)].map(([url, words]) => [url, [...words]])).toEqual([
      ['https://x.org/a', ['a']], ['https://docs.python.org/3/tutorial/classes.html', ['Python classes']], ['https://go.dev/ref/spec#Types', ['Go types']],
    ])
  })
})

describe('what a page says it is', () => {
  const read = (url: string, html: string) => pageIdentity(url, readPage(`<html><head><title>${/<title>([^<]*)/.exec(html)?.[1] ?? ''}</title></head><body>${html}</body></html>`))

  it('reads rustdoc\'s title and heading', () => {
    const page = readPage('<html><head><title>Error in std::io - Rust</title></head><body><h1>Struct <span>Error</span></h1><section id="method.kind"></section></body></html>')
    expect(pageIdentity('https://doc.rust-lang.org/std/io/struct.Error.html', page)).toMatchObject({ kind: 'type', path: ['std', 'io', 'Error'] })
    expect(pageIdentity('https://doc.rust-lang.org/std/io/struct.Error.html#method.kind', page)).toMatchObject({ kind: 'member', path: ['std', 'io', 'Error', 'kind'] })
  })

  it('reads Erlang module names, type and callback roles, and arities from OTP ExDoc', () => {
    const url = 'https://www.erlang.org/doc/apps/erts/erlang.html#t:map/0'
    const html = '<h1><span translate="no">erlang</span><small>(erts v17.1.1)</small></h1><section class="detail" id="t:map/0"><a aria-label="Link to this type"></a></section>'
    const page = read(url, html)
    expect(page).toMatchObject({ via: 'erlang', kind: 'type', path: ['erlang', 'map'], arity: 0 })
    expect(addressOf(url)).toMatchObject({ path: ['erlang', 'map'], fragment: 'member', arity: '0' })
    expect(addressSegments('erlang', 't:erlang:map/0')).toEqual(['erlang', 'map'])
    expect(terminalSymbol('erlang', 't:erlang:map/0')).toBe('map')
    const source = (name: string, extra = {}) => sourceIdentity({ port: 'erlang', name, source: 'type', ...extra })
    expect(judge(source('t:erlang:map/0'), page)).toBeUndefined()
    expect(judge(source('erlang:map'), page)).toBeUndefined()
    expect(judge(source('map'), page)).toBeUndefined()
    expect(judge(source('map()'), page)).toBeUndefined()
    expect(judge(source('erlang:map()'), { ...page, arity: 1 })).toMatchObject({ failure: 'arity' })
    expect(judge(source('t:erlang:map(Type)'), page)).toMatchObject({ failure: 'arity' })
    expect(judge(source('t:other:map/0'), page)).toMatchObject({ failure: 'owner' })
    expect(judge(source('c:erlang:map/0'), page)).toMatchObject({ failure: 'kind' })
    expect(judge(source('t:erlang:map/1'), page)).toMatchObject({ failure: 'arity' })
    expect(judgeLabel('`erlang:map()`', page)).toBeUndefined()
    expect(judgeLabel('`other:map()`', page)).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`map()`', { ...page, path: ['other', 'map'] })).toMatchObject({ failure: 'label' })
    for (const name of ['erlang', 'binary']) {
      const module = read(`https://www.erlang.org/doc/apps/erts/${name}.html`, `<h1><span translate="no">${name}</span></h1>`)
      const use = { port: 'erlang', source: 'doc', role: 'mod' }
      expect(judge(sourceIdentity({ ...use, name: `m:${name}` }), module)).toBeUndefined()
      expect(judge(sourceIdentity({ ...use, name }), module)).toBeUndefined()
      expect(judge(sourceIdentity({ ...use, name: `other:${name}` }), module)).toMatchObject({ failure: 'owner' })
      expect(judgeLabel(name, module)).toBeUndefined()
      expect(judgeLabel(name, { ...module, path: ['other', name] })).toMatchObject({ failure: 'label' })
    }
  })

  it('reads javadoc\'s package line and the parameters a member\'s anchor spells', () => {
    const page = readPage('<html><head><title>Process</title></head><body><div class="sub-title"><span class="package-label-in-type">Package</span>&nbsp;<a href="x">java.lang</a></div><h1>Class Process</h1><section id="method-detail"><section class="detail" id="waitFor(long,java.util.concurrent.TimeUnit)"></section></section></body></html>')
    const url = 'https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Process.html'
    expect(pageIdentity(url, page)).toMatchObject({ kind: 'type', path: ['java', 'lang', 'Process'] })
    expect(pageIdentity(`${url}#waitFor(long,java.util.concurrent.TimeUnit)`, page)).toMatchObject({ kind: 'member', path: ['java', 'lang', 'Process', 'waitFor'], params: ['long', 'TimeUnit'] })
  })

  it('reads the package from the breadcrumb of newer javadoc, after a module', () => {
    const header = '<h1 title="Annotation Interface Nullable" class="title">Annotation Interface Nullable</h1>'
    const crumbs = (items: string) => `<html><head><title>Nullable</title></head><body><nav><div class="sub-nav"><ol class="sub-nav-list">${items}</ol></div></nav><main>${header}</main></body></html>`
    const url = 'https://javadoc.io/static/org.jspecify/jspecify/1.0.1/org/jspecify/annotations/Nullable.html'
    const plain = readPage(crumbs('<li><a href="package-summary.html">org.jspecify.annotations</a></li><li><a href="Nullable.html" class="current-selection">Nullable</a></li>'))
    expect(pageIdentity(url, plain)).toMatchObject({ via: 'javadoc', declared: 'annotation interface', kind: 'type', path: ['org', 'jspecify', 'annotations', 'Nullable'] })
    const modular = readPage(crumbs('<li><a href="../../module-summary.html">org.jspecify</a></li><li><a href="package-summary.html">org.jspecify.annotations</a></li>'))
    expect(pageIdentity(url, modular)).toMatchObject({ path: ['org', 'jspecify', 'annotations', 'Nullable'] })
    // A breadcrumb with no package link names no package, and the page declares nothing.
    expect(pageIdentity(url, readPage(crumbs('<li><a href="Nullable.html">Nullable</a></li>')))).toMatchObject({ kind: 'other', declared: 'page' })
  })

  it('reads a page of a host it knows, that declares nothing, as no symbol', () => {
    expect(read('https://docs.python.org/3/search.html', '<h1>Search</h1>')).toMatchObject({ kind: 'other', declared: 'page' })
    expect(read('https://www.typescriptlang.org/docs/handbook/utility-types.html', '<h1>Utility Types</h1>')).toBeUndefined()
  })

  it('reads MDN\'s title for a member and for an object', () => {
    const member = readPage('<html><head><title>AbortSignal: timeout() static method - Web APIs | MDN</title></head><body></body></html>')
    expect(pageIdentity('https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static', member)).toMatchObject({ path: ['AbortSignal', 'timeout'], kind: 'member' })
    const object = readPage('<html><head><title>Map - JavaScript | MDN</title></head><body></body></html>')
    expect(pageIdentity('https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map', object)).toMatchObject({ path: ['Map'], kind: 'type' })
  })
})

describe('what a link\'s words say', () => {
  const symbol = (path: string[], declared = 'function', via = 'documenter', extra: object = {}) => ({ path, kind: 'member', declared, via, ...extra })

  it('holds a name written whole to the owner and the member, and a bare Rust type to the module Rust gives it', () => {
    const optionMap = symbol(['std', 'option', 'Option', 'map'], 'method', 'rustdoc')
    const resultMap = symbol(['std', 'result', 'Result', 'map'], 'method', 'rustdoc')
    expect(judgeLabel('`Option::map`', optionMap)).toBeUndefined()
    expect(judgeLabel('`Option::map`', resultMap)).toMatchObject({ failure: 'label' })
    expect(judgeLabel('Option<T>::map', optionMap)).toBeUndefined()
    expect(judgeLabel('`Result`', { path: ['std', 'result', 'Result'], kind: 'type', declared: 'enum', via: 'rustdoc' })).toBeUndefined()
    expect(judgeLabel('`Result`', { path: ['std', 'fmt', 'Result'], kind: 'type', declared: 'type alias', via: 'rustdoc' })).toMatchObject({ failure: 'label' })
  })

  it('reads a call as its callee, and a mark that ends a name as part of it', () => {
    const map = symbol(['Base', 'map'])
    expect(judgeLabel('`map(f)`', map)).toBeUndefined()
    expect(judgeLabel('`map!(f)`', map)).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`Ok(item)`', symbol(['std', 'result', 'Result', 'Ok'], 'variant', 'rustdoc'))).toBeUndefined()
    expect(judgeLabel('`Ok(None)`', symbol(['std', 'option', 'Option', 'None'], 'variant', 'rustdoc'))).toMatchObject({ failure: 'label' })
  })

  it('is the name and nothing else: no plural, stem or synonym stands for it', () => {
    const type = (name: string, ...owner: string[]) => ({ path: [...owner, name], kind: 'type', declared: 'class', via: 'javadoc' })
    expect(judgeLabel('`Files`', type('Files', 'java', 'nio', 'file'))).toBeUndefined()
    expect(judgeLabel('`Files`', type('File', 'java', 'io'))).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`Paths`', type('Path', 'java', 'nio', 'file'))).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`Objects`', type('Object', 'java', 'lang'))).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`Collections`', type('Collection', 'java', 'util'))).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`Collection`', type('Collection', 'java', 'util'))).toBeUndefined()
    expect(judgeLabel('`Where-Object`', type('Object', 'System'))).toMatchObject({ failure: 'label' })
  })

  it('does not take words that describe a page for a name: those are rows of the reviewed link table', () => {
    const commonParameters = { path: ['microsoft', 'powershell', 'core', 'CommonParameters'], kind: 'keyword', declared: 'about topic', via: 'learn' }
    expect(judgeLabel('PowerShell common parameters', commonParameters)).toMatchObject({ failure: 'label', detail: expect.stringContaining('reviewed link table') })
    expect(judgeLabel('Kotlin coroutines', { path: ['kotlinx', 'coroutines', 'CoroutineScope'], kind: 'type', declared: 'interface', via: 'dokka' })).toMatchObject({ failure: 'label' })
    expect(judgeLabel('`CommonParameters`', commonParameters)).toBeUndefined()
  })
})

describe('the reviewed link table', () => {
  const { rows, byPair } = loadReviewedLinks(root)

  it('has one row for each text and address, each with a heading, sorted so a review reads as the rows that changed', () => {
    expect(rows.length).toBeGreaterThan(0)
    expect(byPair.size).toBe(rows.length)
    for (const row of rows) {
      expect(row.label.trim(), row.url).toBe(row.label)
      expect(row.url, row.label).toMatch(/^https:\/\//)
      expect(row.heading.length, row.label).toBeGreaterThan(0)
      expect(row.heading, `${row.label} is a heading, one line`).toBe(row.heading.replace(/\s+/g, ' ').trim())
    }
    const keys = rows.map((row) => `${row.url}\u0000${row.label}`)
    expect(keys).toEqual([...keys].sort((a, b) => a.split('\u0000')[0].localeCompare(b.split('\u0000')[0]) || a.localeCompare(b)))
  })

  it('names a page by the heading its fragment opens, a section label, its address, or its title', () => {
    const opens = readPage('<html><head><title>Classes - Docs</title></head><body><h1>Docs</h1><h1>Classes</h1><h3 id="inheritance">9.5. Inheritance <a>\u00b6</a></h3><p>x</p><dt id="entry">entry</dt></body></html>')
    expect(pageHeading(opens, 'inheritance')).toBe('9.5. Inheritance')
    expect(pageHeading(opens, 'entry')).toBe('#entry')
    expect(pageHeading(opens, '', 'https://example.org/docs/classes.html')).toBe('Classes')
    const section = readPage('<html><head><title>[class.mem]</title></head><body><h1>11 Classes [class]</h1><h2>11.4 Class members [class.mem]</h2></body></html>')
    expect(pageHeading(section, '', 'https://eel.is/c++draft/class.mem')).toBe('11.4 Class members [class.mem]')
    // A page that ends in a sidebar heading, and a book whose title heads every page.
    const book = readPage('<html><head><title>Overload Resolution | Docs</title></head><body><h1>Overload Resolution</h1><h1>Contributors to this page</h1></body></html>')
    expect(pageHeading(book, '', 'https://example.org/reference/overload-resolution.html')).toBe('Overload Resolution')
    const rust = readPage('<html><head><title>Structs - The Rust Reference</title></head><body><h1>The Rust Reference</h1><h1>Structs</h1></body></html>')
    expect(pageHeading(rust, '', 'https://example.org/items/structs.html')).toBe('Structs')
    // A page whose title and heading differ, under a title bar that is the book's name.
    const loops = readPage('<html><head><title>Loop expressions - The Rust Reference</title></head><body><h1 class="menu-title">The Rust Reference</h1><h1>Loops and other breakable expressions</h1></body></html>')
    expect(pageHeading(loops, '', 'https://example.org/expressions/loop-expr.html')).toBe('Loops and other breakable expressions')
  })

  it('reads a DocC heading by its anchor, and a page by its title', () => {
    const data = { metadata: { title: 'Declarations' }, primaryContentSections: [{ content: [{ type: 'heading', anchor: 'Type-Alias-Declaration', text: 'Type Alias Declaration' }] }] }
    expect(doccHeading(data, 'Type-Alias-Declaration')).toBe('Type Alias Declaration')
    expect(doccHeading(data, '')).toBe('Declarations')
    expect(doccHeading(data, 'missing')).toBe('#missing')
  })

  it('checks a Verso signature even when its anchor names a constructor', () => {
    const url = 'https://lean-lang.org/doc/reference/4.37.0/Basic-Types/Arrays/#Array___mk'
    const entry = '<div class="namedocs" id="Array___mk"><span class="label">structure</span>' +
      '<pre class="signature hl lean block"><a href="Basic-Types/Arrays/#Array___mk" title="Documentation for Array">' +
      '<span>Array.{u}</span></a></pre></div>'
    expect(pageIdentity(url, readPage(entry))).toMatchObject({ via: 'verso', kind: 'type', path: ['Array'] })
    for (const wrong of [
      entry.replace('Array.{u}', 'List'), entry.replace('for Array', 'for List'),
      entry.replace('Arrays/#', 'Lists/#'), entry.replace('<pre ', '<p '),
      '<div class="namedocs" id="Array___mk">Array</div>' + entry.replaceAll('Array___mk', 'List___nil'),
    ]) expect(pageIdentity(url, readPage(wrong))).toMatchObject({ kind: 'other' })
  })

  it('reads a Lean function that the manual shows as opaque, and no entry under another label', () => {
    const url = 'https://lean-lang.org/doc/reference/4.37.0/IO/Timing/#IO___sleep'
    const entry = (label: string) => `<div class="namedocs" id="IO___sleep"><span class="label">${label}</span>` +
      '<pre class="signature hl lean block"><a href="IO/Timing/#IO___sleep" title="Documentation for IO.sleep">' +
      '<span>IO.sleep</span></a></pre></div>'
    expect(pageIdentity(url, readPage(entry('opaque')))).toMatchObject({ via: 'verso', declared: 'opaque', kind: 'member', path: ['IO', 'sleep'] })
    expect(pageIdentity(url, readPage(entry('tactic')))).toMatchObject({ kind: 'other' })
  })

  it('reads a Lean type that the manual shows as an inductive proposition', () => {
    const url = 'https://lean-lang.org/doc/reference/4.37.0/Basic-Propositions/Truth/#False'
    const entry = '<div class="namedocs" id="False"><span class="label">inductive proposition</span>' +
      '<pre class="signature hl lean block"><a href="Basic-Propositions/Truth/#False" title="Documentation for False">' +
      '<span>False</span></a></pre></div>'
    expect(pageIdentity(url, readPage(entry))).toMatchObject({ via: 'verso', declared: 'inductive proposition', kind: 'type', path: ['False'] })
  })

  it('reads the language of an address from its host and path, and holds a port to the languages it goes to', () => {
    const lake = 'https://lean-lang.org/doc/reference/4.37.0/Build-Tools-and-Distribution/Lake/'
    expect(languageOfUrl(lake)).toBe('lean')
    expect(languageProblem('lean', lake)).toBeUndefined()
    expect(languageProblem('lean', 'https://go.dev/ref/spec')).toMatchObject({ failure: 'language' })
    expect(languageOfUrl('https://eel.is/c++draft/class.mem')).toBe('cpp')
    expect(languageOfUrl('https://go.dev/ref/spec#Constants')).toBe('go')
    expect(languageOfUrl('https://doc.rust-lang.org/reference/items.html')).toBe('rust')
    expect(languageOfUrl('https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html')).toBe('java')
    expect(languageOfUrl('https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/static')).toBe('csharp')
    expect(languageOfUrl('https://learn.microsoft.com/en-us/powershell/module/x/about/about_functions')).toBe('powershell')
    expect(languageOfUrl('https://learn.microsoft.com/dotnet/api/system.string')).toBe('dotnet')
    expect(languageProblem('rs', 'https://go.dev/ref/spec#Constants')).toMatchObject({ failure: 'language' })
    expect(languageProblem('go', 'https://go.dev/ref/spec#Constants')).toBeUndefined()
    // A JVM port goes to the JLS and the JDK; PowerShell, F# and C# share the .NET API.
    expect(languageProblem('kotlin', 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html')).toBeUndefined()
    expect(languageProblem('scala', 'https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html')).toBeUndefined()
    expect(languageProblem('powershell', 'https://learn.microsoft.com/dotnet/api/system.string')).toBeUndefined()
    expect(languageProblem('fsharp', 'https://learn.microsoft.com/dotnet/api/system.string')).toBeUndefined()
    expect(languageProblem('erlang', 'https://www.erlang.org/doc/apps/erts/erlang.html#t:map/0')).toBeUndefined()
    expect(languageProblem('erlang', 'https://go.dev/ref/spec#Constants')).toMatchObject({ failure: 'language' })
    // The Erlang port's own HexDocs documents Erlang; another package's HexDocs is Elixir.
    expect(languageProblem('erlang', 'https://libtmux-erlang.hexdocs.pm/tmux_program.html#run/3')).toBeUndefined()
    expect(languageProblem('erlang', 'https://libtmux.hexdocs.pm/LibTmux.Server.html')).toMatchObject({ failure: 'language' })
    expect(languageProblem('py', 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html')).toMatchObject({ failure: 'language' })
    expect(languageProblem('fsharp', 'https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/static')).toMatchObject({ failure: 'language' })
    expect(Object.keys(PORT_LANGUAGES).sort()).toEqual(API_MODEL_PORTS.map((port) => port.slug).sort())
  })

  it('holds Haskell language, compiler and package guides to their own language', () => {
    for (const url of [
      'https://www.haskell.org/onlinereport/haskell2010/haskellch4.html#x10-680004.2',
      'https://downloads.haskell.org/ghc/9.14.1/docs/users_guide/exts/field_selectors.html',
      'https://cabal.readthedocs.io/en/3.18/cabal-package-description-file.html',
    ]) {
      expect(apiHostOf(url)).toBe(new URL(url).hostname)
      expect(languageOfUrl(url)).toBe('haskell')
      expect(languageProblem('haskell', url)).toBeUndefined()
      expect(languageProblem('java', url)).toMatchObject({ failure: 'language' })
    }
    expect(languageProblem('haskell', 'https://go.dev/ref/spec')).toMatchObject({ failure: 'language' })
  })

  it('gives each Microsoft Learn product its own language, and the platform only its API, runtime, standard library and NuGet pages', () => {
    const learn = (path: string) => languageOfUrl(`https://learn.microsoft.com/en-us/${path}`)
    expect(learn('dotnet/api/system.string')).toBe('dotnet')
    expect(learn('dotnet/core/tools/dotnet-tool-install')).toBe('dotnet')
    expect(learn('dotnet/standard/design-guidelines/member-overloading')).toBe('dotnet')
    expect(learn('nuget/what-is-nuget')).toBe('dotnet')
    expect(learn('dotnet/csharp/fundamentals/types/classes')).toBe('csharp')
    expect(learn('dotnet/fsharp/language-reference/classes')).toBe('fsharp')
    expect(learn('dotnet/visual-basic/programming-guide/language-features/objects-and-classes/')).toBe('visual-basic')
    expect(learn('cpp/cpp/classes-and-structs-cpp')).toBe('cpp')
    expect(learn('azure/storage/blobs/storage-blobs-introduction')).not.toBe('dotnet')
    expect(learn('dotnet/maui/what-is-maui')).not.toBe('dotnet')
    expect(languageOfUrl('https://learn.microsoft.com/powershell/module/x/about/about_functions')).toBe('powershell')
    expect(languageProblem('csharp', 'https://learn.microsoft.com/en-us/cpp/cpp/classes-and-structs-cpp')).toMatchObject({ failure: 'language' })
    expect(languageProblem('csharp', 'https://learn.microsoft.com/en-us/dotnet/visual-basic/programming-guide/language-features/objects-and-classes/')).toMatchObject({ failure: 'language' })
    expect(languageProblem('fsharp', 'https://learn.microsoft.com/en-us/azure/storage/blobs/storage-blobs-introduction')).toMatchObject({ failure: 'language' })
    expect(languageProblem('csharp', 'https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-tool-install')).toBeUndefined()
    expect(languageProblem('cxx', 'https://learn.microsoft.com/en-us/cpp/cpp/classes-and-structs-cpp')).toBeUndefined()
  })

  it('holds every port a pair was written for, and refuses a port or an address it cannot place', () => {
    const rust = 'https://doc.rust-lang.org/reference/items/structs.html'
    expect(languageProblem(['rs', 'py'], rust)).toMatchObject({ failure: 'language' })
    expect(languageProblem(['py', 'rs'], rust)).toMatchObject({ failure: 'language' })
    expect(languageProblem(['rs', 'rs'], rust)).toBeUndefined()
    expect(languageProblem(undefined, rust)).toBeUndefined()
    expect(languageProblem('zig', rust)).toMatchObject({ failure: 'language', detail: expect.stringContaining('zig is not a port') })
    expect(languageProblem('rs', 'https://example.org/page')).toMatchObject({ failure: 'language', detail: expect.stringContaining('no language is known') })
    // Every host the verifier reads has a language, so no API address escapes the check by being unplaced.
    for (const host of API_HOSTS) expect(languageOfUrl(`https://${host}/`), host).toBeDefined()
  })

  it('derives the words of a keyword link from its help title when the use carries none', () => {
    const keyword = (name: string) => expectationsOf({ url: 'https://eel.is/c++draft/dcl.attr.nodiscard', uses: [{ port: 'cxx', name, source: 'keyword' }] })[0]
    expect(keyword('nodiscard')).toMatchObject({ label: 'C++ nodiscard attribute', key: 'keyword:C++ nodiscard attribute', ports: ['cxx'] })
  })

  it('keeps the package a link reaches, so the port and the words are held to it', () => {
    const use = { port: '', name: 'a.md', source: 'authored', label: 'crate API', from: 'go', package: { identity: 'tmux-mcp', ports: ['rs'] } }
    const [expectation] = expectationsOf({ url: 'https://docs.rs/tmux-mcp', uses: [use] })
    expect(expectation).toMatchObject({ label: 'crate API', ports: ['go'], package: { identity: 'tmux-mcp', ports: ['rs'] } })
  })

  it('keeps every port that wrote the same words at the same address, so the last one cannot hide the others', () => {
    const use = (from: string, name: string) => ({ port: '', name, source: 'authored', label: 'Rust structs', from })
    const [expectation] = expectationsOf({ url: 'https://doc.rust-lang.org/reference/items/structs.html', uses: [use('rs', 'a.md'), use('py', 'b.md'), use('rs', 'c.md')] })
    expect(expectation).toMatchObject({ label: 'Rust structs', ports: ['py', 'rs'] })
    const [other] = expectationsOf({ url: 'https://doc.rust-lang.org/reference/items/structs.html', uses: [use('py', 'b.md'), use('rs', 'a.md')] })
    expect(other.ports).toEqual(['py', 'rs'])
  })

  it('holds an address written outside a link as a use that has no words to review', () => {
    const [expectation] = expectationsOf({ url: 'https://x.org/a', uses: [{ port: '', name: 'site/src/content/docs/a.md', source: 'authored', unmatched: true }] })
    expect(expectation).toMatchObject({ unmatched: true })
    expect(expectedSymbols({ url: 'https://x.org/a', uses: [{ port: '', name: 'site/src/content/docs/a.md', source: 'authored', unmatched: true }] })).toEqual([])
  })
})

describe('what a bare name means', () => {
  it('scopes a PowerShell command to the module its page is documented under', () => {
    expect(bareOwners('powershell', 'Install-PSResource')).toEqual(['microsoft.powershell.psresourceget'])
    expect(bareOwners('powershell', 'Where-Object')).toEqual(['microsoft.powershell.core'])
  })

  it('puts Julia\'s keywords at the top level, where the manual lists them, and no function there', () => {
    expect(bareOwners('julia', 'import')).toEqual([''])
    expect(bareOwners('julia', 'for')).toEqual([''])
    expect(bareOwners('julia', 'map')).toEqual(['Base', 'Core'])
  })

  it('binds Scala\'s collections per name, as Predef and the package object do', () => {
    expect(bareOwners('scala', 'Map')).toEqual(['scala.collection.immutable'])
    expect(bareOwners('scala', 'Set')).toEqual(['scala.collection.immutable'])
    expect(bareOwners('scala', 'Seq')).toEqual(['scala.collection.immutable'])
    expect(bareOwners('scala', 'Iterator')).toEqual(['scala.collection'])
    expect(bareOwners('scala', 'Iterable')).toEqual(['scala.collection'])
    expect(bareOwners('scala', 'IterableOnce')).toEqual(['scala.collection'])
    expect(DEFAULT_NAMES.scala).not.toHaveProperty('Using')
    expect(bareOwners('scala', 'Using')).toEqual(['scala.util'])
    expect(bareOwners('scala', 'Widget')).toEqual(['scala', 'scala.Predef', 'java.lang'])
  })

  it('holds the F# owners to what the F# model\'s files open, and F# itself opens nothing from System', () => {
    const model = JSON.parse(readFileSync(new URL('../src/data/api/fsharp.json', import.meta.url), 'utf8')) as { symbols: { namespaceImports?: string[] }[] }
    const opened = new Set(model.symbols.flatMap((symbol) => symbol.namespaceImports ?? []))
    for (const owner of new Set(Object.values(BARE_OWNERS.fsharp))) expect(opened.has(owner), `the port's files open ${owner}`).toBe(true)
    expect(bareOwners('fsharp', 'Widget').some((scope: string) => scope.startsWith('System'))).toBe(false)
  })

  it('resolves a type named in extends exactly, and not by the end of someone else\'s name', () => {
    expect(hintOwners('rs', 'Error')).toEqual(['std.error.Error'])
    expect(hintOwners('scala', 'AutoCloseable')).toContain('java.lang.AutoCloseable')
    expect(hintOwners('scala', 'cats.Show')).toEqual(['cats.Show'])
    const source = sourceIdentity({ port: 'rs', name: 'source', source: 'doc', owners: ['Error'] })
    const member = (path: string[]) => ({ path, kind: 'member', declared: 'method', via: 'rustdoc' })
    expect(judge(source, member(['std', 'error', 'Error', 'source']))).toBeUndefined()
    expect(judge(source, member(['std', 'io', 'Error', 'source']))).toMatchObject({ failure: 'owner' })
  })

  it('reads a name as qualified when the port\'s files open the namespace', () => {
    const barrier = { path: ['System', 'Threading', 'Barrier'], kind: 'type', declared: 'class', via: 'learn', arity: 0 }
    expect(judge(sourceIdentity({ port: 'fsharp', name: 'Barrier', source: 'type', opens: ['System.Threading'] }), barrier)).toBeUndefined()
    expect(judge(sourceIdentity({ port: 'fsharp', name: 'Barrier', source: 'type', opens: ['System.IO'] }), barrier)).toMatchObject({ failure: 'owner' })
    expect(sourceIdentity({ port: 'fsharp', name: 'string' }).segments).toEqual(['System', 'String'])
  })

  it('reads a Dokka declaration by its leading keywords: a fun interface is an interface', () => {
    const page = (keywords: string[]) => readPage(`<html><head><title>X</title></head><body><div class="breadcrumbs"><a>core</a><span class="delimiter">/</span><a>kotlinx.coroutines.flow</a><span class="delimiter">/</span><span class="current">FlowCollector</span></div><div class="symbol monospace"><div class="block"><div class="block"><span class="token annotation builtin">@</span></div></div>${keywords.map((word) => `<span class="token keyword">${word} </span>`).join('')}<a href="x">FlowCollector</a>(<span class="token keyword">in</span> x)</div></body></html>`)
    const url = 'https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/-flow-collector/'
    expect(pageIdentity(url, page(['fun', 'interface']))).toMatchObject({ declared: 'interface', kind: 'type' })
    expect(pageIdentity(url, page(['suspend', 'fun']))).toMatchObject({ declared: 'function', kind: 'member' })
    expect(pageIdentity(url, page(['value', 'class']))).toMatchObject({ declared: 'class', kind: 'type' })
  })
})
