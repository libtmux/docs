import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { builtinHref, TYPESCRIPT_UTILITY_TYPES } from '../src/builtins.ts'
import { SymbolIndex } from '../src/link.ts'
import type { ApiModel, ApiSymbol } from '../src/model.ts'

describe('C++ standard references', () => {
  const model = JSON.parse(readFileSync(new URL('../../../site/src/data/api/cxx.json', import.meta.url), 'utf8')) as ApiModel

  it('resolves every std:: token present in public declaration and member types', () => {
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'cxx')
    const annotations = model.symbols.flatMap((symbol) => [symbol.type, ...(symbol.extends ?? []),
      ...symbol.signatures.flatMap((signature) => [signature.raw, signature.returns, ...(signature.typeParams ?? []),
        ...signature.params.flatMap((param) => [param.type, param.default])])]).filter((text): text is string => Boolean(text))
    const names = new Set(annotations.flatMap((text) => [...text.matchAll(/std::[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*/g)].map((match) => match[0])))
    expect(names.size).toBeGreaterThanOrEqual(50)
    for (const name of names) {
      expect(index.linkType(name)[0]?.link, name).toMatchObject({ external: true, href: expect.stringContaining('https://en.cppreference.com/cpp/') })
    }
  })

  it.each([
    ['std::size_t', 'types/size_t'],
    ['std::chrono::milliseconds', 'chrono/duration'],
    ['std::filesystem::path', 'filesystem/path'],
  ])('links %s inside the native ExecutionPolicy field type', (name, page) => {
    const symbol = model.symbols.find((symbol) => symbol.parent === 'libtmux::ExecutionPolicy' && symbol.type?.includes(name))!
    expect(symbol).toBeDefined()
    const spans = new SymbolIndex(model.symbols, () => '#', 'cxx').linkType(symbol.type!, symbol)
    expect(spans.find((span) => span.text === name)?.link).toMatchObject({ href: `https://en.cppreference.com/cpp/${page}`, external: true })
  })

  it.each([
    String.raw`"\"[[nodiscard]]"`,
    String.raw`R"x("[[nodiscard]])x"`,
    String.raw`"escaped \" std::size_t [[nodiscard]] \\ tail"`,
    String.raw`u8"\"[[nodiscard]] std::string"`,
    String.raw`u"\"[[nodiscard]]"`,
    String.raw`U"\"[[nodiscard]]"`,
    String.raw`L"\"[[nodiscard]]"`,
    String.raw`R"("[[nodiscard]] std::size_t)"`,
    String.raw`u8R"tag("[[nodiscard]] std::filesystem::path)tag"`,
    String.raw`uR"tag("[[nodiscard]])tag"`,
    String.raw`UR"tag("[[nodiscard]])tag"`,
    String.raw`LR"tag("[[nodiscard]])tag"`,
    String.raw`R"a-b("[[nodiscard]] )wrong" std::size_t)a-b"`,
    String.raw`"\"[[nodiscard]]"_label`,
    String.raw`u8R"tag("[[nodiscard]])tag"sv`,
    String.raw`'\''`,
    String.raw`L'\''`,
    String.raw`u8'\''`,
    String.raw`u'\''`,
    String.raw`U'\''`,
  ])('keeps C++ literal contents opaque to attribute and type linking: %s', (literal) => {
    const index = new SymbolIndex([], () => '#', 'cxx')
    expect(index.linkType(literal)).toEqual([{ text: literal }])
    const annotation = `const auto value = ${literal}; [[nodiscard]] int read();`
    const spans = index.linkType(annotation)
    expect(spans.map((span) => span.text).join('')).toBe(annotation)
    const help = spans.filter((span) => span.help)
    expect(help).toHaveLength(1)
    expect(help[0]).toMatchObject({ text: 'nodiscard', keyword: true,
      help: { href: 'https://eel.is/c++draft/dcl.attr.nodiscard' } })
    expect(help[0].link).toBeUndefined()
    expect(spans.some((span) => span.link?.href.startsWith('https://en.cppreference.com/cpp/') && span.text !== 'int')).toBe(false)
  })

  it('keeps numeric digit separators separate from character literals and later type names', () => {
    const index = new SymbolIndex([], () => '#', 'cxx')
    const annotation = "void f(int count = 1'000, std::size_t limit = 2'000, char quote = '\\'');"
    const spans = index.linkType(annotation)
    expect(spans.map((span) => span.text).join('')).toBe(annotation)
    expect(spans.find((span) => span.text === 'std::size_t')?.link).toEqual({
      href: 'https://en.cppreference.com/cpp/types/size_t', external: true,
    })
  })

  it('offers native nodiscard help without claiming identifiers or other ports', () => {
    const index = new SymbolIndex(model.symbols, () => '#', 'cxx')
    for (const member of ['sessions', 'buffers']) {
      const symbol = model.symbols.find((symbol) => symbol.id === `libtmux::Server::${member}`)!
      const signature = symbol.signatures[0]
      const spans = index.linkType(signature.raw!, symbol, signature)
      expect(spans.map((span) => span.text).join('')).toBe(signature.raw)
      expect(spans.find((span) => span.text === 'nodiscard')?.help?.href).toBe('https://eel.is/c++draft/dcl.attr.nodiscard')
    }
    expect(index.linkType('[[nodiscard("keep  < text > ")]] int read();').find((span) => span.text === 'nodiscard')?.help).toBeDefined()
    expect(index.linkType('int nodiscard;').find((span) => span.text === 'nodiscard')?.help).toBeUndefined()
    expect(new SymbolIndex([], () => '#', 'ts').linkType('nodiscard')[0].help).toBeUndefined()
    for (const name of ['std::invented', 'std::chrono::invented', 'std::filesystem::invented']) expect(index.resolve(name)).toBeUndefined()
  })

  it('reads the parameter names a std::function type spells as names, and still links the types beside them', () => {
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'cxx')
    for (const [member, names] of [
      ['sent', ['pane_id']], ['input_pending', ['pane_id']], ['observe_control_client', ['pid']], ['on_progress', ['elapsed', 'path']],
    ] as const) {
      const symbol = model.symbols.find((symbol) => symbol.id === `libtmux::WaitHooks::${member}`)!
      const spans = index.linkType(symbol.type!, symbol)
      expect(spans.map((span) => span.text).join('')).toBe(symbol.type)
      expect(spans.filter((span) => span.declaration).map((span) => span.text), member).toEqual(names)
      for (const name of names) expect(spans.find((span) => span.text === name), `${member} ${name}`).toEqual({ text: name, declaration: true })
    }
    const progress = index.linkType('std::function<void(std::chrono::milliseconds elapsed, WaitPath path)>')
    expect(progress.find((span) => span.text === 'WaitPath')?.link?.href).toBe('#libtmux::WaitPath')
    expect(progress.find((span) => span.text === 'std::chrono::milliseconds')?.link?.href).toBe('https://en.cppreference.com/cpp/chrono/duration')
    // An unnamed parameter's last word is its type, whatever precedes it.
    for (const annotation of ['std::function<void(unsigned char)>', 'std::function<bool(const Entity &)>',
      'std::function<bool(std::string_view)>', 'std::function<void(const WaitPath)>', 'std::function<void(struct Pane)>',
      'std::function<void(Pane const)>', 'std::function<Signature>']) {
      expect(index.linkType(annotation).some((span) => span.declaration), annotation).toBe(false)
    }
    // A name after a keyword type is still a name, so a member it shares a spelling with is not linked.
    const pane = model.symbols.find((symbol) => symbol.id === 'libtmux::Pane')!
    for (const [annotation, name] of [
      ['std::function<void(int count)>', 'count'], ['std::function<void(int id)>', 'id'], ['std::function<void(bool options)>', 'options'],
      ['std::function<void(unsigned long count)>', 'count'], ['std::function<void(Pane const pane)>', 'pane'],
    ] as const) {
      const spans = index.linkType(annotation, pane)
      expect(spans.filter((span) => span.declaration), annotation).toEqual([{ text: name, declaration: true }])
    }
    const sent = model.symbols.find((symbol) => symbol.id === 'libtmux::WaitHooks::sent')!
    expect(index.linkType('std::function<void(int buffers)>', sent).find((span) => span.text === 'buffers')).toEqual({ text: 'buffers', declaration: true })
    // A callback a callback is given is named too, and the types inside it still link.
    const nested = index.linkType('std::function<void(std::function<void(Pane pane)> callback)>', sent)
    expect(nested.filter((span) => span.declaration).map((span) => span.text)).toEqual(['pane', 'callback'])
    expect(nested.find((span) => span.text === 'Pane')?.link?.href).toBe('#libtmux::Pane')
  })
})

describe('standard types in product signatures', () => {
  it('links the Haskell query bound and unit action type', () => {
    const index = new SymbolIndex([], () => '#', 'haskell')
    expect(index.resolve('Natural')).toMatchObject({
      href: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Numeric-Natural.html#t:Natural', external: true,
    })
    expect(index.resolve('IO ()')).toMatchObject({
      href: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/System-IO.html#t:IO', external: true,
    })
    expect(builtinHref('haskell', 'IO ()')).toBe(builtinHref('haskell', 'IO'))
    expect(index.resolve('Missing ()')).toBeUndefined()
    expect(builtinHref('ts', 'Natural')).toBeUndefined()
  })

  it('links the standard types the refreshed TypeScript, Python and F# signatures name', () => {
    const cases = [
      ['py', 'Never', 'https://docs.python.org/3/library/typing.html#typing.Never'],
      ['ts', 'AsyncGenerator', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AsyncGenerator'],
      ['ts', 'AggregateError', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AggregateError'],
      ['ts', 'IteratorResult', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols#the_iterator_protocol'],
      ['ts', 'Buffer', 'https://nodejs.org/api/buffer.html'],
      ['fsharp', 'unit', 'https://fsharp.github.io/fsharp-core-docs/reference/fsharp-core-unit-0.html'],
      ['fsharp', 'exn', 'https://fsharp.github.io/fsharp-core-docs/reference/fsharp-core-exn.html'],
      ['fsharp', 'Map', 'https://fsharp.github.io/fsharp-core-docs/reference/fsharp-collections-fsharpmap-2.html'],
      ['fsharp', 'TimeSpan', 'https://learn.microsoft.com/dotnet/api/system.timespan'],
    ] as const
    for (const [lang, name, href] of cases) {
      expect(builtinHref(lang, name), `${lang} ${name}`).toBe(href)
      expect(new SymbolIndex([], () => '#', lang).resolve(name), `${lang} ${name}`).toMatchObject({ href, external: true })
    }
    // Each name is the language's own: TypeScript's `Buffer` is not a Python builtin.
    expect(builtinHref('py', 'Buffer')).toBeUndefined()
    expect(builtinHref('ts', 'TimeSpan')).toBeUndefined()
  })

  it('links the JSpecify annotation on libtmux-java signatures and the exception its Kotlin KDoc documents', () => {
    const nullable = 'https://javadoc.io/static/org.jspecify/jspecify/1.0.1/org/jspecify/annotations/Nullable.html'
    expect(builtinHref('java', 'Nullable')).toBe(nullable)
    expect(new SymbolIndex([], () => '#', 'java').resolve('Nullable')).toMatchObject({ href: nullable, external: true })
    const cancellation = 'https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines/-cancellation-exception/'
    const kotlin = new SymbolIndex([], () => '#', 'kotlin')
    for (const name of ['CancellationException', 'kotlinx.coroutines.CancellationException']) {
      expect(builtinHref('kotlin', name), name).toBe(cancellation)
      expect(kotlin.resolve(name), name).toMatchObject({ href: cancellation, external: true })
    }
    // Neither name is another language's.
    expect(builtinHref('csharp', 'Nullable')).toBeUndefined()
    expect(builtinHref('java', 'CancellationException')).toBeUndefined()
  })

  it('links the spec namespace and the datafy var that the libtmux-clojure guides name', () => {
    const spec = 'https://clojure.github.io/spec.alpha/clojure.spec.alpha-api.html'
    const datafy = 'https://clojure.github.io/clojure/clojure.datafy-api.html#clojure.datafy/datafy'
    const index = new SymbolIndex([], () => '#', 'clojure')
    for (const [name, href] of [['clojure.spec.alpha', spec], ['clojure.datafy/datafy', datafy]]) {
      expect(builtinHref('clojure', name), name).toBe(href)
      expect(index.resolve(name), name).toMatchObject({ href, external: true })
      // Neither name is Java's.
      expect(builtinHref('java', name), name).toBeUndefined()
    }
  })

  it('links the FSharp.Core member the refreshed F# guides name', () => {
    const href = 'https://fsharp.github.io/fsharp-core-docs/reference/fsharp-control-fsharpasync.html#CancellationToken'
    const index = new SymbolIndex([], () => '#', 'fsharp')
    expect(builtinHref('fsharp', 'Async.CancellationToken')).toBe(href)
    expect(index.resolve('Async.CancellationToken')).toMatchObject({ href, external: true })
    // A C# request method named in an F# guide is not FSharp.Core's.
    expect(builtinHref('fsharp', 'ToCommand')).toBeUndefined()
  })

  it('links the OCaml modules and sequence function used in native guides', () => {
    const index = new SymbolIndex([], () => '#', 'ocaml')
    for (const [name, page] of [['List', 'List.html'], ['Unix', 'Unix.html'], ['Seq.filter', 'Seq.html#VALfilter']]) {
      expect(builtinHref('ocaml', name), name).toBe(`https://ocaml.org/manual/5.5/api/${page}`)
      expect(index.resolve(name), name).toMatchObject({ href: `https://ocaml.org/manual/5.5/api/${page}`, external: true })
      expect(builtinHref('ts', name), name).toBeUndefined()
    }
    expect(index.resolve('Seq.invented')).toBeUndefined()
  })

  it('links Scala Using.resource without losing the callee owner or expression', () => {
    const model = JSON.parse(readFileSync(new URL('../../../site/src/data/api/scala.json', import.meta.url), 'utf8')) as ApiModel
    const context = model.symbols.find((symbol) => symbol.id === 'io.github.libtmux.scaladsl.Server')!
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'scala')
    const target = 'https://www.scala-lang.org/api/3.9.0/scala/util/Using$.html#resource-fffffb81'
    for (const callee of ['Using.resource', 'scala.util.Using.resource']) {
      const expression = `${callee}(server) { ... }`
      const spans = index.linkType(expression, context)
      expect(spans.map((span) => span.text).join('')).toBe(expression)
      expect(spans.filter((span) => span.link).map((span) => [span.text, span.link!.href])).toEqual([[callee, target]])
    }
    expect(index.resolve('ResourceOwner.resource', 'any', { ...context, imports: { ResourceOwner: 'scala.util.Using' } })?.href).toBe(target)
    expect(index.resolve('resource', 'any', context)).toBeUndefined()
    expect(index.resolve('Using.missing', 'any', context)).toBeUndefined()
    for (const expression of ['"Using.resource(server)"', '/* Using.resource(server) */', '// Using.resource(server)']) {
      expect(index.linkType(expression, context).some((span) => span.link)).toBe(false)
    }
    expect(new SymbolIndex([], () => '#', 'java').resolve('Using.resource')).toBeUndefined()
  })

  it('keeps local and imported Scala Using bindings ahead of the prose fallback', () => {
    const owner: ApiSymbol = { id: 'example.Using', name: 'Using', kind: 'module', modifiers: [], signatures: [], source: { file: 'Example.scala' } }
    const member: ApiSymbol = { ...owner, id: 'example.Using.resource', name: 'resource', kind: 'method', parent: owner.id }
    const index = new SymbolIndex([owner, member], (symbol) => `#${symbol.id}`, 'scala')
    expect(index.resolve('Using.resource')).toMatchObject({ href: '#example.Using.resource', external: false })
    expect(index.resolve('Using.resource', 'any', { ...owner, imports: { Using: 'unrelated.Using' } })).toBeUndefined()
    expect(new SymbolIndex([owner], (symbol) => `#${symbol.id}`, 'scala').resolve('Using.resource')).toBeUndefined()
    const ambiguous = new SymbolIndex([owner, member, { ...member, id: 'other.Using.resource' }], (symbol) => `#${symbol.id}`, 'scala')
    expect(ambiguous.resolve('Using.resource')).toBeUndefined()
    expect(new SymbolIndex([], () => '#', 'scala').resolve('Using.resource', 'any', {
      ...owner, id: 'example.operation', name: 'operation', signatures: [{ params: [{ name: 'Using', type: 'CustomOwner' }] }],
    })).toBeUndefined()
  })

  it('links standard PowerShell commands without claiming LibTmux members or other ports', () => {
    const commands = {
      'Get-Member': 'microsoft.powershell.utility',
      'Where-Object': 'microsoft.powershell.core',
      'Invoke-WebRequest': 'microsoft.powershell.utility',
      'Start-ThreadJob': 'threadjob',
      'Receive-Job': 'microsoft.powershell.core',
      'Set-Content': 'microsoft.powershell.management',
    }
    for (const [name, module] of Object.entries(commands)) {
      expect(builtinHref('powershell', name)).toBe(`https://learn.microsoft.com/powershell/module/${module}/${name.toLowerCase()}?view=powershell-7.4`)
      expect(builtinHref('csharp', name)).toBeUndefined()
    }
    for (const name of ['Get-InventedCommand', 'Stop', 'Boolean', 'Name', 'CaptureResult']) {
      expect(builtinHref('powershell', name)).toBeUndefined()
    }
    expect(builtinHref('powershell', 'FileInfo')).toBe('https://learn.microsoft.com/dotnet/api/system.io.fileinfo')
    expect(builtinHref('powershell', 'ApplicationInfo')).toBe('https://learn.microsoft.com/dotnet/api/system.management.automation.applicationinfo?view=powershellsdk-7.4.0')
  })

  it('links PSResourceGet and the argument exception that PowerShell guides name', () => {
    expect(builtinHref('powershell', 'Install-PSResource'))
      .toBe('https://learn.microsoft.com/powershell/module/microsoft.powershell.psresourceget/install-psresource?view=powershellget-3.x')
    expect(builtinHref('powershell', 'System.ArgumentException')).toBe('https://learn.microsoft.com/dotnet/api/system.argumentexception')
    for (const name of ['ArgumentException', 'System.InvalidOperationException', 'Install-Module']) {
      expect(builtinHref('powershell', name), name).toBeUndefined()
    }
    expect(builtinHref('csharp', 'Install-PSResource')).toBeUndefined()
  })

  it('links the exception property and error category that PowerShell guides name', () => {
    expect(builtinHref('powershell', 'InnerException')).toBe('https://learn.microsoft.com/dotnet/api/system.exception.innerexception')
    expect(builtinHref('powershell', 'NotImplemented'))
      .toBe('https://learn.microsoft.com/dotnet/api/system.management.automation.errorcategory?view=powershellsdk-7.4.0#system-management-automation-errorcategory-notimplemented')
    for (const port of ['csharp', 'go']) expect(builtinHref(port, 'NotImplemented'), port).toBeUndefined()
    expect(builtinHref('powershell', 'Message')).toBeUndefined()
  })

  it('resolves compiler utility types without claiming local declarations', () => {
    const utilities = new SymbolIndex([], () => '#', 'ts')
    for (const [name, target] of Object.entries(TYPESCRIPT_UTILITY_TYPES)) {
      expect(utilities.resolve(name)).toMatchObject({ href: target, external: true })
      expect(new URL(target).pathname).toBe('/docs/handbook/utility-types.html')
      expect(new URL(target).hash).not.toBe('')
      expect(builtinHref('go', name)).toBeUndefined()
    }
    const local: ApiSymbol = {
      id: 'example.Record', name: 'Record', kind: 'typealias', modifiers: [],
      signatures: [], source: { file: 'example.ts' },
    }
    const index = new SymbolIndex([local], () => '/reference/example-record/', 'ts')
    expect(index.resolve('Record')).toMatchObject({ href: '/reference/example-record/', external: false })
  })

  it.each([
    ['kotlin', 'suspend', 'https://kotlinlang.org/docs/coroutines-basics.html#suspending-functions'],
    ['scala', 'def', 'https://docs.scala-lang.org/tour/basics.html#methods'],
    ['scala', 'extension', 'https://docs.scala-lang.org/scala3/reference/contextual/extension-methods.html'],
    ['fsharp', 'val', 'https://learn.microsoft.com/en-us/dotnet/fsharp/language-reference/signature-files'],
  ])('offers %s %s language help without making it an API link', (port, word, href) => {
    const span = new SymbolIndex([], () => '#', port).linkType(word)[0]
    expect(span).toMatchObject({ text: word, keyword: true, help: { href } })
    expect(span.link).toBeUndefined()
    expect(new SymbolIndex([], () => '#', 'java').linkType(word)[0].help).toBeUndefined()
  })

  it('does not inherit object properties as keyword help', () => {
    expect(new SymbolIndex([], () => '#', 'kotlin').linkType('constructor')[0])
      .toEqual({ text: 'constructor', keyword: true })
  })

  it.each([
    ['static_cast', 'std::array<int, static_cast<std::size_t>(FieldEnum::count_)>'],
    ['const_cast', 'decltype(const_cast<Entry&>(entry))'],
    ['dynamic_cast', 'decltype(dynamic_cast<const Pane*>(target))'],
    ['reinterpret_cast', 'decltype(reinterpret_cast<const char*>(bytes))'],
    ['sizeof', 'std::array<char, sizeof(Header)>'],
    ['true', 'std::optional<bool> echo = true'],
    ['false', 'std::optional<bool> echo = false'],
    ['nullptr', 'const char* label = nullptr'],
  ])('marks the C++ keyword %s as a keyword, not a name to link', (word, annotation) => {
    const span = new SymbolIndex([], () => '#', 'cxx').linkType(annotation).find((candidate) => candidate.text === word)
    expect(span).toMatchObject({ text: word, keyword: true })
    expect(span!.link).toBeUndefined()
  })

  it('offers C++ nodiscard help only for the attribute', () => {
    const index = new SymbolIndex([], () => '#', 'cxx')
    for (const declaration of ['[[nodiscard]] bool valid();', '[[nodiscard("check the result")]] bool valid();', '[[nodiscard, maybe_unused]] bool valid();']) {
      const spans = index.linkType(declaration)
      expect(spans.map((span) => span.text).join('')).toBe(declaration)
      expect(spans.find((span) => span.text === 'nodiscard')).toMatchObject({
        keyword: true, help: { href: 'https://eel.is/c++draft/dcl.attr.nodiscard' },
      })
    }
    for (const declaration of [
      'nodiscard', 'void nodiscard();', '/* [[nodiscard]] */', '"[[nodiscard]]"',
      `void f(const char* value = "don't [[nodiscard]]");`,
      String.raw`void f(const char* value = "say \"[[nodiscard]]\"");`,
      'void f(const char* value = R"tag(say "[[nodiscard]]")tag");',
      'void f(const char* value = u8R"("[[nodiscard]]")");',
    ]) {
      const spans = index.linkType(declaration)
      expect(spans.some((span) => span.help)).toBe(false)
      expect(spans.map((span) => span.text).join('')).toBe(declaration)
    }
    expect(new SymbolIndex([], () => '#', 'java').linkType('[[nodiscard]]').some((span) => span.help)).toBe(false)
  })

  it.each([
    ['kotlin', 'List<String>', 'List', 'https://kotlinlang.org/api/core/kotlin-stdlib/kotlin.collections/-list/'],
    ['scala', 'Option[String]', 'Option', 'https://www.scala-lang.org/api/3.x/scala/Option.html'],
    ['fsharp', "Result<'T, 'Error>", 'Result', 'https://fsharp.github.io/fsharp-core-docs/reference/fsharp-core-fsharpresult-2.html'],
    ['rs', 'Option<OsString>', 'OsString', 'https://doc.rust-lang.org/std/ffi/struct.OsString.html'],
    ['csharp', 'IProgress<T>?', 'IProgress', 'https://learn.microsoft.com/dotnet/api/system.iprogress-1'],
    ['csharp', 'ReadOnlyMemory<byte>', 'ReadOnlyMemory', 'https://learn.microsoft.com/dotnet/api/system.readonlymemory-1'],
    ['csharp', 'IEnumerator<T>', 'IEnumerator', 'https://learn.microsoft.com/dotnet/api/system.collections.generic.ienumerator-1'],
    ['csharp', 'IReadOnlyCollection<Pane>', 'IReadOnlyCollection', 'https://learn.microsoft.com/dotnet/api/system.collections.generic.ireadonlycollection-1'],
    ['cxx', 'std::function<void(double)>', 'double', 'https://en.cppreference.com/cpp/keyword/double'],
    ['cxx', 'std::function<void(unsigned char)>', 'unsigned', 'https://en.cppreference.com/cpp/keyword/unsigned'],
    ['cxx', 'std::function<void(signed char)>', 'signed', 'https://en.cppreference.com/cpp/keyword/signed'],
    ['swift', 'Data', 'Data', 'https://developer.apple.com/documentation/foundation/data'],
    ['swift', 'AsyncStream<String>', 'AsyncStream', 'https://developer.apple.com/documentation/swift/asyncstream'],
    ['py', 'Unpack[Config]', 'Unpack', 'https://docs.python.org/3/library/typing.html#typing.Unpack'],
  ])('links %s %s to its language documentation', (port, annotation, name, href) => {
    const index = new SymbolIndex([], () => '#', port)
    const linked = index.linkType(annotation).find((span) => span.text === name)?.link
    expect(linked).toMatchObject({ href, external: true })
  })

  it('links the core classes and modules in Ruby annotations', () => {
    const index = new SymbolIndex([], () => '#', 'ruby')
    for (const name of [
      'ArgumentError', 'Array', 'Enumerable', 'Enumerator', 'Exception', 'Float', 'Hash',
      'IO', 'Integer', 'Numeric', 'Range', 'String', 'Symbol',
    ]) {
      expect(index.linkType(name)[0]?.link, name).toMatchObject({
        external: true, href: `https://docs.ruby-lang.org/en/3.4/${name}.html`,
      })
    }
    for (const name of ['string', 'Other::String']) {
      expect(index.linkType(name).some((span) => span.link), name).toBe(false)
    }
  })

  it('does not classify placeholders, return labels, or dependency types as builtins', () => {
    for (const port of ['py', 'ruby', 'lua', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']) {
      if (port !== 'ruby') expect(builtinHref(port, 'Integer'), port).toBeUndefined()
      for (const name of ['T', 'Self', 'tools', 'err', 'ILogger', 'IServiceCollection', 'McpServer']) {
        expect(builtinHref(port, name), `${port}:${name}`).toBeUndefined()
      }
    }
    expect(builtinHref('go', 'OsString')).toBeUndefined()
    expect(builtinHref('rs', 'Data')).toBeUndefined()
  })

  it('links fully qualified Rust I/O errors without claiming local Error', () => {
    const model = JSON.parse(readFileSync(new URL('../../../site/src/data/api/rs.json', import.meta.url), 'utf8')) as ApiModel
    const field = model.symbols.find((symbol) => symbol.id === 'tmux_workspace.config.ConfigError.Read.source')!
    expect(field.type).toBe('std::io::Error')
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'rs')
    const spans = index.linkType(field.type!, field)
    expect(spans.map((span) => span.text).join('')).toBe(field.type)
    expect(spans.filter((span) => span.link)).toMatchObject([{
      text: 'std::io::Error',
      link: { href: 'https://doc.rust-lang.org/std/io/struct.Error.html', external: true },
    }])
    const local: ApiSymbol = {
      id: 'example.Error', name: 'Error', kind: 'class', modifiers: [],
      signatures: [], source: { file: 'example.rs' },
    }
    const localIndex = new SymbolIndex([local], (symbol) => `#${symbol.id}`, 'rs')
    expect(localIndex.resolve('Error')).toMatchObject({ href: '#example.Error', external: false })
    for (const name of ['Error', 'io::Error', 'other::io::Error']) {
      expect(builtinHref('rs', name)).toBeUndefined()
    }
    expect(builtinHref('cxx', 'std::io::Error')).toBeUndefined()
  })

  it('links a Rust signature\'s names to the items its module imports, and the standard library\'s to std', () => {
    const model = JSON.parse(readFileSync(new URL('../../../site/src/data/api/rs.json', import.meta.url), 'utf8')) as ApiModel
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.publicId ?? symbol.id}`, 'rs')
    const links = (publicId: string) => {
      const symbol = model.symbols.find((candidate) => candidate.publicId === publicId)!
      const signature = symbol.signatures[0]!
      return Object.fromEntries(index.linkType(signature.raw, symbol, signature).filter((span) => span.link).map((span) => [span.text, span.link!.href]))
    }
    const std = (page: string) => `https://doc.rust-lang.org/std/${page}`
    // `use crate::blocking::{ObjectError as Error}`: the model holds two `Error` enums, and the module names one.
    expect(links('libtmux.blocking.Client.attached_pane')).toMatchObject({ Error: '#libtmux_core.driver.Error' })
    // `NewWindowOptions` is `libtmux_core::NewWindow` re-exported under a new name; `Window` is the client's own.
    expect(links('libtmux.blocking.Session.new_window')).toMatchObject({
      NewWindowOptions: '#libtmux_core.NewWindow', Window: '#libtmux.blocking.Window', Error: '#libtmux_core.driver.Error',
    })
    expect(links('libtmux.blocking.Window.panes')).toMatchObject({ Pane: '#libtmux.blocking.Pane' })
    expect(links('libtmux.tokio.Window.panes')).toMatchObject({ Pane: '#libtmux.tokio.Pane' })
    // Inside the driver module its own `Error` is meant, and `Box` is std's.
    expect(links('libtmux_core.driver.Error.OperationCleanupPending')).toMatchObject({ Box: std('boxed/struct.Box.html'), Error: '#libtmux_core.driver.Error' })
    expect(links('libtmux.tokio.Server.scoped')).toMatchObject({ AsyncFnOnce: std('ops/trait.AsyncFnOnce.html') })
    expect(links('libtmux.blocking.Server.scoped')).toMatchObject({ FnOnce: std('ops/trait.FnOnce.html') })
    expect(links('libtmux.blocking.Client.created')).toMatchObject({ SystemTime: std('time/struct.SystemTime.html') })
    // Where the model holds a client's own item, that client's reference never sends a reader to the other client's.
    const held = new Set(model.symbols.map((symbol) => symbol.publicId))
    const crossed = model.symbols.flatMap((symbol) => {
      const client = /^libtmux\.(blocking|tokio)\./.exec(symbol.publicId ?? '')?.[1]
      if (!client) return []
      const other = client === 'blocking' ? 'tokio' : 'blocking'
      return symbol.signatures.flatMap((signature) => index.linkType(signature.raw, symbol, signature))
        .filter((span) => span.link?.href.startsWith(`#libtmux.${other}.`) && held.has(span.link.href.slice(1).replace(other, client)))
        .map((span) => `${symbol.publicId}: ${span.text}`)
    })
    expect(crossed).toEqual([])
    // `crate::` is the symbol's own crate: in `libtmux_core` that is the crate's `Error`, not the driver module's.
    expect(links('libtmux_core.driver.Error.operation_error')).toMatchObject({ 'crate::Error': '#libtmux_core.Error' })
  })

  it.each([
    ['impl AsRef<str>', ['impl']],
    ['&mut str', ['mut']],
    ['*const str', ['const']],
    ['Box<dyn Send>', ['dyn']],
    ['unsafe extern "C" fn() -> bool', ['unsafe', 'extern', 'fn']],
    ["for<'a> fn()", ['for', 'fn']],
    ['<T as Iterator>::Item', ['as']],
  ] as const)('classifies Rust type syntax in %s without changing its text', (annotation, keywords) => {
    const index = new SymbolIndex([], () => '#', 'rs')
    const spans = index.linkType(annotation)
    expect(spans.map((span) => span.text).join('')).toBe(annotation)
    expect(spans.filter((span) => span.keyword).map((span) => span.text)).toEqual(keywords)
  })

  it('keeps Rust unknown types, raw identifiers, and weak keywords eligible for links', () => {
    const rust = new SymbolIndex([], () => '#', 'rs')
    const spans = rust.linkType('impl MissingTrait<Item = r#impl>')
    for (const name of ['MissingTrait', 'Item', 'r#impl']) {
      expect(spans.find((span) => span.text === name)).toEqual({ text: name, link: undefined })
    }
    for (const name of ['union', 'raw', 'safe', 'macro_rules']) {
      expect(rust.linkType(name)[0]).toEqual({ text: name, link: undefined })
    }
    const names = ['Item', 'union', 'raw', 'safe', 'macro_rules', 'r#impl', 'r#type']
    const symbols: ApiSymbol[] = names.map((name) => ({
      id: `example.${name}`, name, kind: 'struct', modifiers: [], signatures: [], source: { file: 'example.rs' },
    }))
    const declared = new SymbolIndex(symbols, (symbol) => `#${symbol.id}`, 'rs')
    for (const name of names) {
      expect(declared.linkType(name)[0].link?.href).toBe(`#example.${name}`)
      expect(declared.linkType(`crate::${name}`)[0].link?.href).toBe(`#example.${name}`)
    }
    expect(rust.linkType('"impl mut"')).toEqual([{ text: '"impl mut"' }])
    expect(rust.linkType('/* impl mut */')).toEqual([{ text: '/* impl mut */' }])
    for (const port of ['py', 'go', 'ts']) {
      expect(new SymbolIndex([], () => '#', port).linkType('impl')[0]).toEqual({ text: 'impl', link: undefined })
    }
  })

  it('links a Rust type written from one of the model\'s crates, as rustdoc prints a re-export', () => {
    const symbol = (id: string, name: string, kind: ApiSymbol['kind'], extra: Partial<ApiSymbol> = {}): ApiSymbol =>
      ({ id, name, kind, modifiers: [], signatures: [], source: { file: 'crates/app-core/src/query.rs' }, ...extra })
    const field = symbol('app_core.query.fields.IntegerField', 'IntegerField', 'struct', { publicId: 'app_core.query.IntegerField' })
    const owner = symbol('app_core.Snapshot', 'Snapshot', 'struct')
    const since = symbol('app_core.Capability.since', 'since', 'method', { parent: 'app_core.Capability' })
    const index = new SymbolIndex([field, owner, since, symbol('app_core.Capability', 'Capability', 'struct')], (s) => `#${s.id}`, 'rs')
    const spans = index.linkType('app_core::query::IntegerField<u32>', owner)
    expect(spans.map((span) => span.text).join('')).toBe('app_core::query::IntegerField<u32>')
    expect(spans[0]).toEqual({ text: 'app_core::query::IntegerField', link: { href: '#app_core.query.fields.IntegerField', external: false, symbol: field } })
    // A crate the model does not hold stays plain, and so does a module path that names a member only by its name.
    expect(index.linkType('other_crate::query::IntegerField', owner)[0]).toEqual({ text: 'other_crate::query::IntegerField', link: undefined })
    expect(index.linkType('app_core::since', owner)[0]).toEqual({ text: 'app_core::since', link: undefined })
  })

  it('keeps Swift existential any as syntax while resolving the error protocol', () => {
    const swift = new SymbolIndex([], () => '#', 'swift')
    const spans = swift.linkType('any Error')
    expect(spans.map((span) => span.text).join('')).toBe('any Error')
    expect(spans.find((span) => span.text === 'any')).toEqual({ text: 'any', keyword: true })
    expect(spans.find((span) => span.text === 'Error')?.link).toMatchObject({
      href: 'https://developer.apple.com/documentation/swift/error', external: true,
    })
    expect(swift.linkType('any MissingError').find((span) => span.text === 'MissingError')).toEqual({
      text: 'MissingError', link: undefined,
    })
    expect(builtinHref('swift', 'any')).toBeUndefined()
    expect(new SymbolIndex([], () => '#', 'go').linkType('any')[0].link?.href).toBe('https://pkg.go.dev/builtin#any')
  })

  it('links the standard library and Cats Effect names that Scala guides write bare or qualified', () => {
    const scala = 'https://www.scala-lang.org/api/3.x/scala/'
    for (const [name, href] of [
      ['Regex', `${scala}util/matching/Regex.html`], ['scala.util.matching.Regex', `${scala}util/matching/Regex.html`],
      ['Any', `${scala}Any.html`], ['Seq', `${scala}collection/immutable/Seq.html`], ['targetName', `${scala}annotation/targetName.html`],
      ['Hash', 'https://typelevel.org/cats/api/cats/kernel/Hash.html'], ['cats.Show', 'https://typelevel.org/cats/api/cats/Show.html'],
      ['Map', `${scala}collection/immutable/Map.html`], ['Byte', `${scala}Byte.html`],
      ['Stream', 'https://javadoc.io/static/co.fs2/fs2-core_3/3.13.0/fs2/Stream.html'],
      ['scala.collection.immutable.VectorMap', `${scala}collection/immutable/VectorMap.html`],
      ['FiniteDuration', `${scala}concurrent/duration/FiniteDuration.html`], ['None', `${scala}None$.html`],
      ['Some', `${scala}Some.html`], ['CanEqual', `${scala}CanEqual.html`],
      ['Outcome.Canceled', 'https://typelevel.org/cats-effect/api/3.x/cats/effect/kernel/Outcome$$Canceled.html'],
      ['F.delay', 'https://typelevel.org/cats-effect/api/3.x/cats/effect/kernel/Sync.html#delay%5BA%5D(thunk:=%3EA):F%5BA%5D'],
      ['ox.flow.Flow', 'https://ox.softwaremill.com/latest/streaming/flows.html'],
    ] as const) expect(builtinHref('scala', name), name).toBe(href)
  })

  it('reads the placeholder of a Scala type constructor and the type of a value as syntax', () => {
    const symbol = (id: string, name: string, kind: 'class' | 'typealias'): ApiSymbol => ({
      id, name, kind, modifiers: [], signatures: [], imports: { direct: 'io.example' }, source: { file: 'Layout.scala' },
    })
    const layout = symbol('io.example.Layout', 'Layout', 'class')
    const alias = symbol('io.example.effect.Layout', 'Layout', 'typealias')
    const index = new SymbolIndex([layout, alias], (entry) => `/${entry.id}/`, 'scala')
    expect(index.linkType('direct.Layout.type', alias)).toEqual([
      { text: 'direct.Layout', link: expect.objectContaining({ href: '/io.example.Layout/' }) },
      { text: '.' }, { text: 'type', keyword: true },
    ])
    expect(index.linkType('final class Batch[F[_]] extends Any').filter((span) => span.text === '_')).toEqual([{ text: '_', nonReference: true }])
    expect(index.linkType('def f(b: Boolean = false)').filter((span) => span.keyword).map((span) => span.text)).toEqual(['def', 'false'])
  })

  it('does not send the name of a Scala receiver to another site', () => {
    const symbol: ApiSymbol = {
      id: 'io.example.decode', name: 'decode', kind: 'function', modifiers: [], source: { file: 'Decode.scala' },
      signatures: [{ raw: 'extension (steps: Iterator[Int]) def decode: Int', params: [], receiver: { name: 'steps', type: 'Iterator[Int]' } }],
    }
    const index = new SymbolIndex([symbol], (entry) => `/${entry.id}/`, 'scala')
    expect(index.resolve('Iterator', 'class', symbol)?.external).toBe(true)
    expect(index.resolve('steps', 'any', symbol)).toBeUndefined()
  })

  it('keeps inherited object properties out of documentation URLs', () => {
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(builtinHref('scala', name)).toBeUndefined()
      expect(builtinHref(name, 'toString')).toBeUndefined()
    }
    const index = new SymbolIndex([], () => '#', 'scala')
    const signature = index.linkType('override def toString: String')
    expect(signature.find((span) => span.text === 'toString')?.link).toBeUndefined()
    expect(signature.find((span) => span.text === 'String')?.link?.href).toMatch(/^https:\/\//)
  })

  it('uses Scala collections before bare aliases from the JDK inventory', () => {
    const index = new SymbolIndex([], () => '#', 'scala')
    index.addInventory('https://docs.oracle.com/', ['Vector', 'java.util.Vector'].map((name) => ({
      name, type: 'class', priority: 1, uri: 'java/util/Vector.html', dispname: '-',
    })), ['scala'], 'Java SE')
    expect(index.resolve('Vector')?.href).toBe('https://www.scala-lang.org/api/3.x/scala/collection/immutable/Vector.html')
    expect(index.resolve('java.util.Vector')?.href).toBe('https://docs.oracle.com/java/util/Vector.html')
    expect(index.resolve('def')).toBeUndefined()
    expect(index.resolve('extension')).toBeUndefined()
  })
})

describe('Rust prelude variants', () => {
  const VARIANTS = [
    ['None', 'option/enum.Option.html#variant.None'], ['Some', 'option/enum.Option.html#variant.Some'],
    ['Ok', 'result/enum.Result.html#variant.Ok'], ['Err', 'result/enum.Result.html#variant.Err'],
  ] as const
  const std = (page: string) => `https://doc.rust-lang.org/std/${page}`
  const index = new SymbolIndex([], () => '#', 'rs')

  it.each(VARIANTS)('links %s to its variant of the enum that declares it', (name, page) => {
    expect(builtinHref('rs', name)).toBe(std(page))
    expect(index.resolve(name)).toMatchObject({ href: std(page), external: true })
  })

  it('links a variant named in prose, in a literal and as a call, with its arguments left as written', () => {
    const spans = index.docSpans('Returns `None` when absent, `Some(value)` otherwise, and `Ok(())` or `Err(error)` for a result.')
    const refs = spans.filter((span) => span.kind === 'ref')
    expect(refs.map((span) => [span.label, 'link' in span ? span.link?.href : undefined])).toEqual([
      ['None', std('option/enum.Option.html#variant.None')],
      ['Some(value)', undefined], ['Ok(())', undefined], ['Err(error)', undefined],
    ])
    // A call is an expression: the callee links and the arguments are the caller's own.
    const calls = refs.slice(1).map((span) => 'parts' in span ? span.parts?.filter((part) => part.link).map((part) => [part.text, part.link!.href]) : undefined)
    expect(calls).toEqual([
      [['Some', std('option/enum.Option.html#variant.Some')]],
      [['Ok', std('result/enum.Result.html#variant.Ok')]],
      [['Err', std('result/enum.Result.html#variant.Err')]],
    ])
  })

  it('leaves a name that merely contains one plain, and keeps the enums themselves linked', () => {
    for (const text of ['NoneType', 'Something', 'Okay', 'Errors', 'none', 'ok', 'err']) expect(builtinHref('rs', text), text).toBeUndefined()
    expect(builtinHref('rs', 'Option')).toBe(std('option/enum.Option.html'))
    expect(builtinHref('rs', 'Result')).toBe(std('result/enum.Result.html'))
  })

  it('belongs to Rust: another port\'s None, Some, Ok and Err keep the documentation they have', () => {
    for (const port of ['go', 'java', 'csharp', 'cxx', 'swift', 'ruby', 'lua', 'ts']) {
      for (const [name] of VARIANTS) expect(builtinHref(port, name), `${port}:${name}`).toBeUndefined()
    }
  })

  it('yields to a variant the crate declares itself only inside that enum', () => {
    const symbol = (id: string, name: string, kind: ApiSymbol['kind'], parent?: string): ApiSymbol =>
      ({ id, name, kind, parent, modifiers: [], signatures: [], source: { file: 'plan.rs' } })
    const mode = symbol('plan.Mode', 'Mode', 'enum')
    const describe = symbol('plan.Mode.describe', 'describe', 'method', 'plan.Mode')
    const elsewhere = symbol('plan.Plan.find', 'find', 'method', 'plan.Plan')
    const local = new SymbolIndex([mode, symbol('plan.Mode.None', 'None', 'constant', 'plan.Mode'), describe, elsewhere],
      (s) => `#${s.id}`, 'rs')
    for (const context of [mode, describe]) {
      expect(local.resolve('None', undefined, context), context.id).toMatchObject({ href: '#plan.Mode.None', external: false })
    }
    // Anywhere else a bare `None` is the prelude's: the crate's variant is `Mode::None` there.
    for (const context of [elsewhere, undefined]) {
      expect(local.resolve('None', undefined, context)).toMatchObject({ href: std('option/enum.Option.html#variant.None'), external: true })
    }
    expect(local.resolve('Mode.None', undefined, elsewhere)).toMatchObject({ href: '#plan.Mode.None', external: false })
  })
})

describe('.NET exception references in F# and C#', () => {
  const exceptions = [
    ['System.Exception', 'system.exception'],
    ['System.AggregateException', 'system.aggregateexception'],
    ['System.ArgumentException', 'system.argumentexception'],
    ['System.ArgumentNullException', 'system.argumentnullexception'],
    ['System.ArgumentOutOfRangeException', 'system.argumentoutofrangeexception'],
    ['System.InvalidOperationException', 'system.invalidoperationexception'],
    ['System.NotSupportedException', 'system.notsupportedexception'],
    ['System.ObjectDisposedException', 'system.objectdisposedexception'],
    ['System.TimeoutException', 'system.timeoutexception'],
    ['System.FormatException', 'system.formatexception'],
    ['System.OperationCanceledException', 'system.operationcanceledexception'],
    ['System.IO.InvalidDataException', 'system.io.invaliddataexception'],
    ['System.IO.IOException', 'system.io.ioexception'],
    ['System.Text.RegularExpressions.RegexMatchTimeoutException', 'system.text.regularexpressions.regexmatchtimeoutexception'],
    ['System.Text.Json.JsonException', 'system.text.json.jsonexception'],
    ['System.Threading.Tasks.TaskCanceledException', 'system.threading.tasks.taskcanceledexception'],
  ] as const

  // The F# port's files open System and System.Threading.Tasks (the model's `namespaceImports`), so only those exceptions are
  // written bare there; an exception of a namespace no file opens is linked by its full name.
  const fsharpOpened = new Set(['System', 'System.Threading.Tasks'])

  it.each(['fsharp', 'csharp'])('links verified qualified and imported exception names in %s', (port) => {
    const index = new SymbolIndex([], () => '#', port)
    for (const [qualified, page] of exceptions) {
      const bare = port === 'csharp' || fsharpOpened.has(qualified.slice(0, qualified.lastIndexOf('.')))
      for (const name of bare ? [qualified, qualified.split('.').at(-1)!] : [qualified]) {
        const href = `https://learn.microsoft.com/dotnet/api/${page}`
        expect(builtinHref(port, name), `${port}:${name}`).toBe(href)
        expect(index.linkType(name)).toEqual([{ text: name, link: { href, external: true } }])
      }
      if (!bare) expect(builtinHref(port, qualified.split('.').at(-1)!), `${port}:${qualified} bare`).toBeUndefined()
    }
  })

  it('links the real F# tryFindClient Raises type without changing its spelling', () => {
    const model = JSON.parse(readFileSync(new URL('../../../site/src/data/api/fsharp.json', import.meta.url), 'utf8')) as ApiModel
    const symbol = model.symbols.find((entry) => entry.id === 'LibTmux.FSharp.Server.tryFindClient')!
    expect(symbol.signatures[0].raises).toEqual([
      { type: 'System.ArgumentException', doc: 'The client name is null, empty or whitespace.' },
    ])
    const index = new SymbolIndex(model.symbols, (entry) => `#${entry.id}`, model.port)
    expect(index.linkType(symbol.signatures[0].raises![0].type, symbol)).toEqual([
      { text: 'System.ArgumentException', link: {
        href: 'https://learn.microsoft.com/dotnet/api/system.argumentexception', external: true,
      } },
    ])
  })

  it('leaves unknown namespaces and exceptions plain without borrowing another language', () => {
    for (const port of ['fsharp', 'csharp']) {
      const index = new SymbolIndex([], () => '#', port)
      for (const name of ['System.MissingException', 'System.IO.ArgumentException',
        'Other.ArgumentException', 'System.Text.Json.OtherException', 'System.Exceptionish',
        'Newtonsoft.Json.JsonException']) {
        expect(builtinHref(port, name)).toBeUndefined()
        expect(index.linkType(name)).toEqual([{ text: name, link: undefined }])
      }
    }
    for (const port of ['java', 'py', 'kotlin', 'scala']) {
      expect(builtinHref(port, 'System.ArgumentException')).toBeUndefined()
    }
  })

  it.each(['fsharp', 'csharp'])('retains a local exception definition before a short builtin in %s', (port) => {
    const symbol = { id: 'LibTmux.ArgumentException', name: 'ArgumentException', kind: 'class',
      modifiers: [], signatures: [], source: { file: 'example' }, slug: 'argument-exception' } satisfies ApiSymbol
    const index = new SymbolIndex([symbol], () => '/reference/argument-exception/', port)
    expect(index.resolve('ArgumentException')).toMatchObject({
      href: '/reference/argument-exception/', external: false, symbol,
    })
    expect(index.resolve('System.ArgumentException')).toMatchObject({
      href: 'https://learn.microsoft.com/dotnet/api/system.argumentexception', external: true,
    })
  })
})
