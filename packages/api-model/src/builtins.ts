/**
 * Where a language's own types are documented.
 *
 * A type annotation names two kinds of thing: symbols from this estate, which
 * the model resolves, and the language's own — `bool`, `Task`, `Result`,
 * `string`. The second kind is the majority of what renders unlinked, because
 * nothing here defines them and no inventory covers them: Python, the JDK and
 * the DOM ship as intersphinx inventories, and .NET, Rust, Go, C++ and Swift
 * have no equivalent to fetch.
 *
 * So they are curated. A table of the names these ports actually use, each
 * pointing at that language's own documentation. Curated rather than
 * generated because there is no machine-readable source for most of them, and
 * because a wrong entry here sends a reader to the wrong language's docs —
 * which is worse than the plain text it replaces.
 *
 * Names absent from this table stay plain, deliberately. Generic parameters
 * (`T`, `R`, `V`, `Self`) are absent on purpose: they are placeholders, not
 * types, and linking them would point at whatever happened to share the
 * letter.
 */

const dotnet = (page: string) => `https://learn.microsoft.com/dotnet/api/${page}`
const phpType = (page: string) => `https://www.php.net/manual/en/language.types.${page}.php`
const phpClass = (name: string) => [name, `https://www.php.net/manual/en/class.${name.toLowerCase()}.php`]
const rust = (page: string) => `https://doc.rust-lang.org/std/${page}`
const go = (page: string) => `https://pkg.go.dev/${page}`
// The manual's Verso.Genre.Manual.doc index assigns the same anchor to
// a type and its constructors. Follow that index for the pinned toolchain.
const lean = (page: string) => `https://lean-lang.org/doc/reference/4.37.0/${page}`
const cpp = (page: string) => `https://en.cppreference.com/cpp/${page}`
const swift = (page: string) => `https://developer.apple.com/documentation/swift/${page}`
const mdn = (page: string) =>
  `https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/${page}`
const iteration = 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols'
const ts = (page: string) => `https://www.typescriptlang.org/docs/handbook/2/${page}`

/** Compiler-only utilities have no JavaScript global or DOM reference on MDN. */
export const TYPESCRIPT_UTILITY_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries({
    Awaited: 'awaitedtype',
    Partial: 'partialtype',
    Required: 'requiredtype',
    Readonly: 'readonlytype',
    Record: 'recordkeys-type',
    Pick: 'picktype-keys',
    Omit: 'omittype-keys',
    Exclude: 'excludeuniontype-excludedmembers',
    Extract: 'extracttype-union',
    NonNullable: 'nonnullabletype',
    Parameters: 'parameterstype',
    ConstructorParameters: 'constructorparameterstype',
    ReturnType: 'returntypetype',
    InstanceType: 'instancetypetype',
    NoInfer: 'noinfertype',
    ThisParameterType: 'thisparametertypetype',
    OmitThisParameter: 'omitthisparametertype',
    ThisType: 'thistypetype',
    Uppercase: 'uppercasestringtype',
    Lowercase: 'lowercasestringtype',
    Capitalize: 'capitalizestringtype',
    Uncapitalize: 'uncapitalizestringtype',
  }).map(([name, fragment]) => [name, `https://www.typescriptlang.org/docs/handbook/utility-types.html#${fragment}`]),
)
const kotlin = (page: string) => `https://kotlinlang.org/api/core/kotlin-stdlib/${page}/`
const scala = (page: string) => `https://www.scala-lang.org/api/3.x/${page}.html`
const scalaUsing = 'https://www.scala-lang.org/api/3.9.0/scala/util/Using$.html'
const fsharp = (page: string) => `https://fsharp.github.io/fsharp-core-docs/reference/${page}.html`
const coroutines = (page: string) => `https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/${page}`
const catsEffect = (name: string) => `https://typelevel.org/cats-effect/api/3.x/cats/effect/kernel/${name}.html`

/** Imports and unqualified references share the same verified destination. */
const qualifiedKotlin = Object.fromEntries([
  ['kotlin.time.Duration', kotlin('kotlin.time/-duration')],
  ['kotlin.time.toKotlinDuration', kotlin('kotlin.time').replace(/\/$/, '/to-kotlin-duration.html')],
  ['kotlin.time.toJavaDuration', kotlin('kotlin.time').replace(/\/$/, '/to-java-duration.html')],
  ['kotlinx.coroutines.CancellationException', coroutines('kotlinx.coroutines/-cancellation-exception/')],
  ['kotlinx.coroutines.CoroutineScope', coroutines('kotlinx.coroutines/-coroutine-scope/')],
  ['kotlinx.coroutines.CoroutineDispatcher', coroutines('kotlinx.coroutines/-coroutine-dispatcher/')],
  ['kotlinx.coroutines.Dispatchers', coroutines('kotlinx.coroutines/-dispatchers/')],
  ['kotlinx.coroutines.Dispatchers.IO', coroutines('kotlinx.coroutines/-dispatchers/-i-o.html')],
  ['kotlinx.coroutines.Dispatchers.Default', coroutines('kotlinx.coroutines/-dispatchers/-default.html')],
  ['kotlinx.coroutines.NonCancellable', coroutines('kotlinx.coroutines/-non-cancellable/')],
  ['kotlinx.coroutines.launch', coroutines('kotlinx.coroutines/launch.html')],
  ['kotlinx.coroutines.coroutineScope', coroutines('kotlinx.coroutines/coroutine-scope.html')],
  ['kotlinx.coroutines.withContext', coroutines('kotlinx.coroutines/with-context.html')],
  ['kotlinx.coroutines.runInterruptible', coroutines('kotlinx.coroutines/run-interruptible.html')],
  ['kotlinx.coroutines.flow.Flow', coroutines('kotlinx.coroutines.flow/-flow/')],
  ['kotlinx.coroutines.flow.StateFlow', coroutines('kotlinx.coroutines.flow/-state-flow/')],
  ['kotlinx.coroutines.flow.MutableStateFlow', coroutines('kotlinx.coroutines.flow/-mutable-state-flow/')],
].flatMap(([name, href]) => [[name!, href!], [name!.replace(/^kotlin(?:x\.coroutines(?:\.flow)?|\.time)\./, ''), href!]]))
const qualifiedScala = Object.fromEntries([
  ...['Async', 'Sync', 'Deferred', 'Outcome', 'Resource', 'Fiber', 'Ref'].flatMap((name) =>
    [name, `cats.effect.${name}`, `cats.effect.kernel.${name}`].map((alias) => [alias, catsEffect(name)])),
  ...['Signal', 'SignallingRef'].flatMap((name) =>
    [name, `fs2.concurrent.${name}`].map((alias) => [alias, `https://javadoc.io/static/co.fs2/fs2-core_3/3.13.0/fs2/concurrent/${name}.html`])),
  ...[
    ['scala.Any', scala('scala/Any')],
    ['scala.CanEqual', scala('scala/CanEqual')],
    ['scala.Some', scala('scala/Some')],
    ['scala.None', scala('scala/None$')],
    ['scala.annotation.targetName', scala('scala/annotation/targetName')],
    ['scala.collection.immutable.Map', scala('scala/collection/immutable/Map')],
    ['scala.collection.immutable.Seq', scala('scala/collection/immutable/Seq')],
    ['scala.collection.immutable.VectorMap', scala('scala/collection/immutable/VectorMap')],
    ['scala.concurrent.duration.FiniteDuration', scala('scala/concurrent/duration/FiniteDuration')],
    ['scala.util.matching.Regex', scala('scala/util/matching/Regex')],
    ...['kernel.Eq', 'kernel.Hash', 'kernel.Order', 'Show'].map((path) => {
      const name = path.split('.').at(-1)!
      return [`cats.${name}`, `https://typelevel.org/cats/api/cats/${path.replace('.', '/')}.html`]
    }),
    // In Scala prose a `Stream` is FS2's, not the JDK's.
    ['fs2.Stream', 'https://javadoc.io/static/co.fs2/fs2-core_3/3.13.0/fs2/Stream.html'],
    // An Ox `Flow` is not `java.util.concurrent.Flow`. javadoc.io gives Ox's Scaladoc no page of its own to link, so
    // this is the guide.
    ['ox.flow.Flow', 'https://ox.softwaremill.com/latest/streaming/flows.html'],
  ].flatMap(([name, href]) => [[name!, href!], [name!.split('.').at(-1)!, href!]]),
])

const DOTNET_EXCEPTIONS = [
  'System.Exception',
  'System.AggregateException',
  'System.ArgumentException',
  'System.ArgumentNullException',
  'System.ArgumentOutOfRangeException',
  'System.InvalidOperationException',
  'System.NotSupportedException',
  'System.ObjectDisposedException',
  'System.TimeoutException',
  'System.FormatException',
  'System.OperationCanceledException',
  'System.IO.InvalidDataException',
  'System.IO.IOException',
  'System.Text.RegularExpressions.RegexMatchTimeoutException',
  'System.Text.Json.JsonException',
  'System.Threading.Tasks.TaskCanceledException',
]

/** Each exception by its full name, and by its bare one where `bare` says the language's files have its namespace in scope. */
const dotnetExceptions = (bare: (namespace: string) => boolean = () => true) => Object.fromEntries(
  DOTNET_EXCEPTIONS.flatMap((name) => [name, ...(bare(name.slice(0, name.lastIndexOf('.'))) ? [name.split('.').at(-1)!] : [])].map((alias) => [alias, dotnet(name.toLowerCase())])),
)

/** What the F# port's files open (the extracted model's `namespaceImports`): F# opens nothing from `System` itself. */
const FSHARP_OPENED = new Set(['System', 'System.Threading.Tasks'])

const elixirDocs = (page: string) => `https://elixir.hexdocs.pm/${page}`

/** Modules of the Elixir standard library whose members this reference links to by name. */
export const ELIXIR_STDLIB_MODULES: ReadonlySet<string> = new Set([
  'Access', 'Agent', 'Application', 'Atom', 'Base', 'Bitwise', 'Code', 'Collectable', 'Date', 'DateTime', 'DynamicSupervisor',
  'Enum', 'Exception', 'File', 'Float', 'Function', 'GenServer', 'IO', 'Inspect', 'Integer', 'Kernel', 'Keyword', 'List', 'Macro',
  'Map', 'MapSet', 'Module', 'NaiveDateTime', 'Node', 'OptionParser', 'Path', 'Port', 'Process', 'Protocol', 'Range', 'Record',
  'Regex', 'Registry', 'Stream', 'String', 'StringIO', 'Supervisor', 'System', 'Task', 'Time', 'Tuple', 'URI', 'Version',
])

/** A standard-library page, function or type; `kind` `t` anchors a type as ExDoc does. */
export function elixirStdlibHref(path: string, name?: string, arity?: number, kind?: 't' | 'c'): string {
  const anchor = name === undefined ? '' : arity === undefined ? '' : `#${kind ? `${kind}:` : ''}${name}/${arity}`
  return elixirDocs(`${path}.html${anchor}`)
}

/**
 * Standard-library functions that prose names with an arity. A function is
 * listed once its anchor is on the module's HexDocs page, so a misspelled or
 * removed name stays unlinked instead of pointing at a page without it.
 */
const ELIXIR_STDLIB_FUNCTIONS: readonly (readonly [module: string, name: string, arity: number])[] = [
  ['Enum', 'map', 2], ['Enum', 'member?', 2], ['Enum', 'to_list', 1], ['GenServer', 'call', 2],
  ['JSON', 'encode!', 1], ['Supervisor', 'start_child', 2], ['Supervisor', 'restart_child', 2],
]

/** The typespec grammar names these without a module. */
const ELIXIR_BASIC_TYPES = [
  'any', 'none', 'atom', 'map', 'pid', 'port', 'reference', 'tuple', 'float', 'integer', 'neg_integer',
  'non_neg_integer', 'pos_integer', 'list', 'nonempty_list', 'maybe_improper_list', 'nonempty_improper_list',
  'nonempty_maybe_improper_list',
]
const ELIXIR_BUILTIN_TYPES = [
  'term', 'arity', 'as_boolean', 'binary', 'bitstring', 'boolean', 'byte', 'char', 'charlist', 'nonempty_charlist', 'fun',
  'function', 'identifier', 'iodata', 'iolist', 'keyword', 'mfa', 'module', 'no_return', 'node', 'number', 'struct', 'timeout',
]

export const BUILTINS: Record<string, Record<string, string>> = {
  php: {
    string: phpType('string'),
    int: phpType('integer'),
    array: phpType('array'),
    callable: phpType('callable'),
    bool: phpType('boolean'),
    void: phpType('void'),
    float: phpType('float'),
    object: phpType('object'),
    iterable: phpType('iterable'),
    null: phpType('null'),
    mixed: phpType('mixed'),
    self: phpType('relative-class-types'),
    static: phpType('relative-class-types'),
    ...Object.fromEntries([
      'BackedEnum', 'Closure', 'Countable', 'InvalidArgumentException', 'IteratorAggregate', 'LengthException', 'LogicException', 'RuntimeException',
      'Stringable', 'Throwable', 'Traversable', 'UnexpectedValueException', 'UnitEnum',
    ].map(phpClass)),
  },
  erlang: {
    'erl_error:format_exception/3': 'https://www.erlang.org/doc/apps/stdlib/erl_error.html#format_exception/3',
  },
  lean: {
    Applicative: lean('Functors___-Monads-and--do--Notation/#Applicative___mk'),
    Array: lean('Basic-Types/Arrays/#Array___mk'),
    BaseIO: lean('IO/Logical-Model/#BaseIO'),
    Bool: lean('Basic-Types/Booleans/#Bool___false'),
    ByteArray: lean('Basic-Types/Byte-Arrays/#ByteArray___mk'),
    Char: lean('Basic-Types/Characters/#Char___mk'),
    Decidable: lean('Type-Classes/Basic-Classes/#Decidable___intro'),
    EIO: lean('IO/Logical-Model/#EIO'),
    Except: lean('Functors___-Monads-and--do--Notation/Varieties-of-Monads/#Except___error'),
    False: lean('Basic-Propositions/Truth/#False'),
    "ForIn'": lean('Functors___-Monads-and--do--Notation/Syntax/#ForIn______mk'),
    Functor: lean('Functors___-Monads-and--do--Notation/#Functor___mk'),
    GetElem: lean('Type-Classes/Basic-Classes/#GetElem___mk'),
    IO: lean('IO/Logical-Model/#IO'),
    'IO.Ref': lean('IO/Mutable-References/#IO___Ref'),
    'IO.println': lean('IO/Console-Output/#IO___println'),
    'IO.sleep': lean('IO/Timing/#IO___sleep'),
    Id: lean('Functors___-Monads-and--do--Notation/Varieties-of-Monads/#Id'),
    Int: lean('Basic-Types/Integers/#Int___ofNat'),
    List: lean('Basic-Types/Linked-Lists/#List___nil'),
    Monad: lean('Functors___-Monads-and--do--Notation/#Monad___mk'),
    MonadLift: lean('Functors___-Monads-and--do--Notation/Lifting-Monads/#MonadLift___mk'),
    Nat: lean('Basic-Types/Natural-Numbers/#Nat___zero'),
    Option: lean('Basic-Types/Optional-Values/#Option___none'),
    Prop: lean('The-Type-System/Universes/'),
    Pure: lean('Functors___-Monads-and--do--Notation/#Pure___mk'),
    Repr: lean('Interacting-with-Lean/#Repr___mk'),
    Seq: lean('Functors___-Monads-and--do--Notation/#Seq___mk'),
    'Std.Condvar': lean('IO/Tasks-and-Threads/#Std___Condvar'),
    'Std.Iter': lean('Iterators/Iterator-Definitions/#Std___Iter___mk'),
    String: lean('Basic-Types/Strings/#String___ofByteArray'),
    'System.FilePath': lean('IO/Files___-File-Handles___-and-Streams/#System___FilePath___mk'),
    Type: lean('The-Type-System/Universes/'),
    UInt16: lean('Basic-Types/Fixed-Precision-Integers/#UInt16___ofBitVec'),
    UInt32: lean('Basic-Types/Fixed-Precision-Integers/#UInt32___ofBitVec'),
    UInt8: lean('Basic-Types/Fixed-Precision-Integers/#UInt8___ofBitVec'),
    Unit: lean('Basic-Types/The-Unit-Type/#Unit'),
  },
  raku: {
    Promise: 'https://docs.raku.org/type/Promise',
    Supply: 'https://docs.raku.org/type/Supply',
  },
  ocaml: {
    Iarray: 'https://ocaml.org/manual/5.5/api/Iarray.html',
    'Iarray.t': 'https://ocaml.org/manual/5.5/api/Iarray.html#TYPEt',
    List: 'https://ocaml.org/manual/5.5/api/List.html',
    Seq: 'https://ocaml.org/manual/5.5/api/Seq.html',
    'Seq.t': 'https://ocaml.org/manual/5.5/api/Seq.html#TYPEt',
    'Seq.filter': 'https://ocaml.org/manual/5.5/api/Seq.html#VALfilter',
    Unix: 'https://ocaml.org/manual/5.5/api/Unix.html',
  },
  haskell: {
    IO: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/System-IO.html#t:IO',
    Either: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Data-Either.html#t:Either',
    Integer: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Integer',
    Int: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Int',
    Maybe: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Maybe',
    Natural: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Numeric-Natural.html#t:Natural',
    Show: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Show',
    Nothing: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#v:Nothing',
    ByteString: 'https://hackage-content.haskell.org/package/bytestring-0.12.2.0/docs/Data-ByteString.html#t:ByteString',
    ExceptionContext: 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Control-Exception-Context.html#t:ExceptionContext',
    'Data.List.NonEmpty': 'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Data-List-NonEmpty.html',
  },
  elixir: {
    ...Object.fromEntries(ELIXIR_BASIC_TYPES.map((name) => [name, elixirDocs('typespecs.html#basic-types')])),
    ...Object.fromEntries(ELIXIR_BUILTIN_TYPES.map((name) => [name, elixirDocs('typespecs.html#built-in-types')])),
    nil: elixirDocs('typespecs.html#literals'),
    optional: elixirDocs('typespecs.html#maps'),
    // The page writes `required(key_type)` in its listing of literals, not under Maps.
    required: elixirDocs('typespecs.html#literals'),
    ...Object.fromEntries(['Exception.t', 'Enumerable.t', 'Keyword.t', 'MapSet.t', 'Range.t', 'Regex.t', 'String.t', 'Path.t']
      .map((name) => [name, elixirStdlibHref(name.split('.')[0]!, 't', 0, 't')])),
    'Supervisor.child_spec': elixirStdlibHref('Supervisor', 'child_spec', 0, 't'),
    // Observation and Tracker start, name and address their processes with these.
    ...Object.fromEntries(['name', 'on_start', 'server'].map((type) => [`GenServer.${type}`, elixirStdlibHref('GenServer', type, 0, 't')])),
    ...Object.fromEntries(ELIXIR_STDLIB_FUNCTIONS.map(([module, name, arity]) =>
      [`${module}.${name}/${arity}`, elixirStdlibHref(module, name, arity)])),
    // A behaviour or protocol named without a function.
    ...Object.fromEntries([...ELIXIR_STDLIB_MODULES].map((name) => [name, elixirStdlibHref(name)])),
  },
  julia: {
    // Documenter's inventory exposes String through this constructor entry.
    String: 'https://docs.julialang.org/en/v1/base/strings/#Core.String-Tuple%7BAbstractString%7D',
    'Core.String': 'https://docs.julialang.org/en/v1/base/strings/#Core.String-Tuple%7BAbstractString%7D',
    // Base exports KeyError; the inventory names it only qualified.
    KeyError: 'https://docs.julialang.org/en/v1/base/base/#Base.KeyError',
  },
  powershell: {
    ...Object.fromEntries(Object.entries({
      'Get-Member': 'microsoft.powershell.utility',
      'Where-Object': 'microsoft.powershell.core',
      'Invoke-WebRequest': 'microsoft.powershell.utility',
      'Start-ThreadJob': 'threadjob',
      'Receive-Job': 'microsoft.powershell.core',
      'Set-Content': 'microsoft.powershell.management',
    }).map(([name, module]) => [name,
      `https://learn.microsoft.com/powershell/module/${module}/${name.toLowerCase()}?view=powershell-7.4`])),
    FileInfo: dotnet('system.io.fileinfo'),
    ApplicationInfo: `${dotnet('system.management.automation.applicationinfo')}?view=powershellsdk-7.4.0`,
    ...Object.fromEntries([
      'ArgumentCompleter', 'ValidateCount', 'ValidateLength', 'ValidateNotNull',
      'ValidateNotNullOrEmpty', 'ValidatePattern', 'ValidateRange', 'ValidateSet',
    ].map((name) => [`System.Management.Automation.${name}Attribute`,
      `${dotnet(`system.management.automation.${name.toLowerCase()}attribute`)}?view=powershellsdk-7.4.0`])),
    ...Object.fromEntries(['String', 'Int32', 'Int64', 'Double', 'Boolean', 'Object', 'IO.FileInfo', 'Collections.IDictionary',
      'ArgumentException'].map((name) => [`System.${name}`, dotnet(`system.${name.toLowerCase()}`)])),
    // PSResourceGet ships with PowerShell 7.4 but is documented under its own view.
    'Install-PSResource': 'https://learn.microsoft.com/powershell/module/microsoft.powershell.psresourceget/install-psresource?view=powershellget-3.x',
    // `InnerException` is the property every .NET exception carries; `NotImplemented` is the ErrorCategory member the error record reports.
    InnerException: dotnet('system.exception.innerexception'),
    NotImplemented: `${dotnet('system.management.automation.errorcategory')}?view=powershellsdk-7.4.0#system-management-automation-errorcategory-notimplemented`,
    'System.Nullable': dotnet('system.nullable-1'),
    'System.Management.Automation.SwitchParameter': `${dotnet('system.management.automation.switchparameter')}?view=powershellsdk-7.4.0`,
    'System.Management.Automation.ActionPreference': `${dotnet('system.management.automation.actionpreference')}?view=powershellsdk-7.4.0`,
    CommonParameters: 'https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_commonparameters?view=powershell-7.4',
  },
  kotlin: {
    ...qualifiedKotlin,
    suspend: 'https://kotlinlang.org/docs/coroutines-basics.html#suspending-functions',
    finally: 'https://kotlinlang.org/docs/exceptions.html#the-finally-block',
    String: kotlin('kotlin/-string'), Boolean: kotlin('kotlin/-boolean'),
    Int: kotlin('kotlin/-int'), Long: kotlin('kotlin/-long'),
    Unit: kotlin('kotlin/-unit'), Any: kotlin('kotlin/-any'),
    List: kotlin('kotlin.collections/-list'), Map: kotlin('kotlin.collections/-map'),
    Iterable: kotlin('kotlin.collections/-iterable'), Collection: kotlin('kotlin.collections/-collection'),
    Flow: 'https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/-flow/',
    StateFlow: 'https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/-state-flow/',
    'collect()': 'https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/collect.html',
    'singleOrNull()': 'https://kotlinlang.org/api/core/kotlin-stdlib/kotlin.collections/single-or-null.html',
  },
  scala: {
    ...qualifiedScala,
    String: scala('scala/Predef$'), Boolean: scala('scala/Boolean'), Byte: scala('scala/Byte'),
    Int: scala('scala/Int'), Long: scala('scala/Long'), Unit: scala('scala/Unit'),
    Option: scala('scala/Option'), Either: scala('scala/util/Either'),
    Vector: scala('scala/collection/immutable/Vector'),
    List: scala('scala/collection/immutable/List'),
    IterableOnce: scala('scala/collection/IterableOnce'),
    // Predef and the package object bind these bare names to Scala's collections, not java.util's.
    Set: scala('scala/collection/immutable/Set'), SortedSet: scala('scala/collection/immutable/SortedSet'),
    Iterable: scala('scala/collection/Iterable'), Iterator: scala('scala/collection/Iterator'),
    ExecutionContext: scala('scala/concurrent/ExecutionContext'),
    Using: scalaUsing, 'scala.util.Using': scalaUsing,
    'Using.resource': `${scalaUsing}#resource-fffffb81`,
    'scala.util.Using.resource': `${scalaUsing}#resource-fffffb81`,
    IO: 'https://typelevel.org/cats-effect/api/3.x/cats/effect/IO.html',
    Resource: 'https://typelevel.org/cats-effect/api/3.x/cats/effect/kernel/Resource.html',
    'Outcome.Canceled': catsEffect('Outcome$$Canceled'),
    // `F` is what Cats Effect code calls the instance of its effect type.
    'F.delay': `${catsEffect('Sync')}#delay%5BA%5D(thunk:=%3EA):F%5BA%5D`,
  },
  fsharp: {
    ...dotnetExceptions((namespace) => FSHARP_OPENED.has(namespace)),
    Result: fsharp('fsharp-core-fsharpresult-2'),
    option: fsharp('fsharp-core-option-1'),
    list: fsharp('fsharp-collections-list-1'),
    seq: dotnet('system.collections.generic.ienumerable-1'),
    string: dotnet('system.string'), bool: dotnet('system.boolean'),
    int: dotnet('system.int32'), int64: dotnet('system.int64'),
    unit: fsharp('fsharp-core-unit-0'),
    exn: fsharp('fsharp-core-exn'),
    Map: fsharp('fsharp-collections-fsharpmap-2'),
    TimeSpan: dotnet('system.timespan'),
    Task: dotnet('system.threading.tasks.task'),
    CancellationToken: dotnet('system.threading.cancellationtoken'),
    IReadOnlyList: dotnet('system.collections.generic.ireadonlylist-1'),
    IAsyncEnumerable: dotnet('system.collections.generic.iasyncenumerable-1'),
    IAsyncDisposable: dotnet('system.iasyncdisposable'),
    None: fsharp('fsharp-core-option-1'),
    Some: fsharp('fsharp-core-option-1'),
    Seq: fsharp('fsharp-collections-seqmodule'),
    'Seq.filter': `${fsharp('fsharp-collections-seqmodule')}#filter`,
    Async: fsharp('fsharp-control-fsharpasync'),
    'Async.AwaitTask': `${fsharp('fsharp-control-fsharpasync')}#AwaitTask`,
    'Async.StartAsTask': `${fsharp('fsharp-control-fsharpasync')}#StartAsTask`,
    'Async.CancellationToken': `${fsharp('fsharp-control-fsharpasync')}#CancellationToken`,
    'Task.WhenAll': dotnet('system.threading.tasks.task.whenall'),
    'Task.Wait': dotnet('system.threading.tasks.task.wait'),
  },
  csharp: {
    ...dotnetExceptions(),
    bool: dotnet('system.boolean'),
    Boolean: dotnet('system.boolean'),
    string: dotnet('system.string'),
    String: dotnet('system.string'),
    char: dotnet('system.char'),
    Char: dotnet('system.char'),
    int: dotnet('system.int32'),
    Int32: dotnet('system.int32'),
    long: dotnet('system.int64'),
    Int64: dotnet('system.int64'),
    double: dotnet('system.double'),
    void: dotnet('system.void'),
    object: dotnet('system.object'),
    byte: dotnet('system.byte'),
    Byte: dotnet('system.byte'),
    ProcessStartInfo: dotnet('system.diagnostics.processstartinfo'),
    ReadOnlySpan: dotnet('system.readonlyspan-1'),
    ReadOnlyMemory: dotnet('system.readonlymemory-1'),
    Span: dotnet('system.span-1'),
    Task: dotnet('system.threading.tasks.task'),
    ValueTask: dotnet('system.threading.tasks.valuetask'),
    CancellationToken: dotnet('system.threading.cancellationtoken'),
    IReadOnlyList: dotnet('system.collections.generic.ireadonlylist-1'),
    IReadOnlyDictionary: dotnet('system.collections.generic.ireadonlydictionary-2'),
    IEnumerable: dotnet('system.collections.generic.ienumerable-1'),
    IEnumerator: dotnet('system.collections.generic.ienumerator-1'),
    IReadOnlyCollection: dotnet('system.collections.generic.ireadonlycollection-1'),
    IAsyncEnumerable: dotnet('system.collections.generic.iasyncenumerable-1'),
    IAsyncDisposable: dotnet('system.iasyncdisposable'),
    IDisposable: dotnet('system.idisposable'),
    IProgress: dotnet('system.iprogress-1'),
    Func: dotnet('system.func-1'),
    Action: dotnet('system.action'),
    TimeSpan: dotnet('system.timespan'),
    DateTimeOffset: dotnet('system.datetimeoffset'),
    Guid: dotnet('system.guid'),
    Stream: dotnet('system.io.stream'),
    Type: dotnet('system.type'),
  },
  rs: {
    'std::io::Error': rust('io/struct.Error.html'),
    Result: rust('result/enum.Result.html'),
    Option: rust('option/enum.Option.html'),
    None: rust('option/enum.Option.html#variant.None'),
    Some: rust('option/enum.Option.html#variant.Some'),
    Ok: rust('result/enum.Result.html#variant.Ok'),
    Err: rust('result/enum.Result.html#variant.Err'),
    Vec: rust('vec/struct.Vec.html'),
    String: rust('string/struct.String.html'),
    str: rust('primitive.str.html'),
    bool: rust('primitive.bool.html'),
    u8: rust('primitive.u8.html'),
    u16: rust('primitive.u16.html'),
    u32: rust('primitive.u32.html'),
    u64: rust('primitive.u64.html'),
    usize: rust('primitive.usize.html'),
    i32: rust('primitive.i32.html'),
    i64: rust('primitive.i64.html'),
    f64: rust('primitive.f64.html'),
    char: rust('primitive.char.html'),
    Duration: rust('time/struct.Duration.html'),
    Instant: rust('time/struct.Instant.html'),
    HashMap: rust('collections/struct.HashMap.html'),
    BTreeMap: rust('collections/struct.BTreeMap.html'),
    PathBuf: rust('path/struct.PathBuf.html'),
    Path: rust('path/struct.Path.html'),
    Arc: rust('sync/struct.Arc.html'),
    Box: rust('boxed/struct.Box.html'),
    Cow: rust('borrow/enum.Cow.html'),
    SystemTime: rust('time/struct.SystemTime.html'),
    BTreeSet: rust('collections/struct.BTreeSet.html'),
    RangeInclusive: rust('ops/struct.RangeInclusive.html'),
    Clone: rust('clone/trait.Clone.html'),
    FnOnce: rust('ops/trait.FnOnce.html'),
    FnMut: rust('ops/trait.FnMut.html'),
    AsyncFnOnce: rust('ops/trait.AsyncFnOnce.html'),
    AsyncFnMut: rust('ops/trait.AsyncFnMut.html'),
    ExactSizeIterator: rust('iter/trait.ExactSizeIterator.html'),
    Into: rust('convert/trait.Into.html'),
    From: rust('convert/trait.From.html'),
    AsRef: rust('convert/trait.AsRef.html'),
    Iterator: rust('iter/trait.Iterator.html'),
    IntoIterator: rust('iter/trait.IntoIterator.html'),
    Display: rust('fmt/trait.Display.html'),
    Drop: rust('ops/trait.Drop.html'),
    OsStr: rust('ffi/struct.OsStr.html'),
    OsString: rust('ffi/struct.OsString.html'),
  },
  go: {
    bool: go('builtin#bool'),
    string: go('builtin#string'),
    int: go('builtin#int'),
    int64: go('builtin#int64'),
    int32: go('builtin#int32'),
    uint32: go('builtin#uint32'),
    uint64: go('builtin#uint64'),
    byte: go('builtin#byte'),
    rune: go('builtin#rune'),
    float64: go('builtin#float64'),
    error: go('builtin#error'),
    any: go('builtin#any'),
    'context.Context': go('context#Context'),
    'time.Time': go('time#Time'),
    'time.Duration': go('time#Duration'),
    'io.Reader': go('io#Reader'),
    'io.Writer': go('io#Writer'),
    'sync.Mutex': go('sync#Mutex'),
    'fmt.Stringer': go('fmt#Stringer'),
  },
  cxx: {
    ...Object.fromEntries(['void', 'bool', 'int', 'long', 'double', 'char', 'signed', 'unsigned'].map((word) => [word, cpp(`keyword/${word}`)])),
    size_t: cpp('types/size_t'),
    'std::size_t': cpp('types/size_t'),
    'std::ptrdiff_t': cpp('types/ptrdiff_t'),
    'std::nullptr_t': cpp('types/nullptr_t'),
    'std::byte': cpp('types/byte'),
    'std::int64_t': cpp('types/integer'),
    'std::uint8_t': cpp('types/integer'),
    'std::uint16_t': cpp('types/integer'),
    'std::uint32_t': cpp('types/integer'),
    'std::uint64_t': cpp('types/integer'),
    'std::array': cpp('container/array'),
    'std::set': cpp('container/set'),
    'std::pair': cpp('utility/pair'),
    'std::less': cpp('utility/functional/less'),
    'std::reference_wrapper': cpp('utility/functional/reference_wrapper'),
    'std::initializer_list': cpp('utility/initializer_list'),
    'std::expected': cpp('utility/expected'),
    'std::exception_ptr': cpp('error/exception_ptr'),
    'std::unexpected': cpp('utility/expected/unexpected'),
    'std::bad_expected_access': cpp('utility/expected/bad_expected_access'),
    'std::nullopt': cpp('utility/optional/nullopt'),
    'std::formatter': cpp('utility/format/formatter'),
    'std::filesystem::path': cpp('filesystem/path'),
    'std::chrono::milliseconds': cpp('chrono/duration'),
    'std::chrono::nanoseconds': cpp('chrono/duration'),
    'std::chrono::seconds': cpp('chrono/duration'),
    'std::chrono::sys_seconds': cpp('chrono/system_clock'),
    'std::chrono::steady_clock::time_point': cpp('chrono/steady_clock'),
    'std::chrono::steady_clock::time_point::max': cpp('chrono/time_point/max'),
    'std::default_sentinel_t': cpp('iterator/default_sentinel_t'),
    'std::input_iterator_tag': cpp('iterator/iterator_tags'),
    'std::constructible_from': cpp('concepts/constructible_from'),
    'std::convertible_to': cpp('concepts/convertible_to'),
    'std::integral': cpp('concepts/integral'),
    'std::invocable': cpp('concepts/invocable'),
    'std::move_constructible': cpp('concepts/move_constructible'),
    'std::same_as': cpp('concepts/same_as'),
    'std::invoke_result_t': cpp('types/result_of'),
    'std::decay_t': cpp('types/decay'),
    'std::false_type': cpp('types/integral_constant'),
    'std::true_type': cpp('types/integral_constant'),
    'std::is_constructible_v': cpp('types/is_constructible'),
    'std::is_lvalue_reference_v': cpp('types/is_lvalue_reference'),
    'std::remove_cv_t': cpp('types/remove_cv'),
    'std::remove_cvref_t': cpp('types/remove_cvref'),
    'std::remove_pointer_t': cpp('types/remove_pointer'),
    'std::ranges::input_range': cpp('ranges/input_range'),
    'std::ranges::borrowed_range': cpp('ranges/borrowed_range'),
    'std::ranges::range': cpp('ranges/range'),
    'std::ranges::range_reference_t': cpp('ranges/range_reference_t'),
    'std::ranges::range_value_t': cpp('ranges/range_size_t'),
    'std::views::all_t': cpp('ranges/all_view'),
    'std::string': cpp('string/basic_string'),
    'std::string_view': cpp('string/basic_string_view'),
    'std::vector': cpp('container/vector'),
    'std::optional': cpp('utility/optional'),
    'std::shared_ptr': cpp('memory/shared_ptr'),
    'std::unique_ptr': cpp('memory/unique_ptr'),
    'std::enable_shared_from_this': cpp('memory/enable_shared_from_this'),
    'std::function': cpp('utility/functional/function'),
    'std::map': cpp('container/map'),
    'std::chrono': cpp('chrono'),
    'std::variant': cpp('utility/variant'),
    'std::span': cpp('container/span'),
  },
  swift: {
    String: swift('string'),
    Int: swift('int'),
    UInt64: swift('uint64'),
    Bool: swift('bool'),
    Double: swift('double'),
    Array: swift('array'),
    Dictionary: swift('dictionary'),
    Void: swift('void'),
    Error: swift('error'),
    Result: swift('result'),
    Optional: swift('optional'),
    Sendable: swift('sendable'),
    Codable: swift('codable'),
    Hashable: swift('hashable'),
    Equatable: swift('equatable'),
    Comparable: swift('comparable'),
    Duration: swift('duration'),
    Decoder: swift('decoder'),
    Encoder: swift('encoder'),
    Data: 'https://developer.apple.com/documentation/foundation/data',
    AsyncStream: swift('asyncstream'),
    // Protocols every conformance in the Swift symbol graphs resolves to.
    // `Bases:` renders these, so an unmapped one shows as bare text.
    Actor: swift('actor'),
    AsyncIteratorProtocol: swift('asynciteratorprotocol'),
    AsyncSequence: swift('asyncsequence'),
    CaseIterable: swift('caseiterable'),
    Copyable: swift('copyable'),
    CustomStringConvertible: swift('customstringconvertible'),
    Decodable: swift('decodable'),
    Encodable: swift('encodable'),
    ExpressibleByArrayLiteral: swift('expressiblebyarrayliteral'),
    ExpressibleByExtendedGraphemeClusterLiteral: swift('expressiblebyextendedgraphemeclusterliteral'),
    ExpressibleByStringLiteral: swift('expressiblebystringliteral'),
    ExpressibleByUnicodeScalarLiteral: swift('expressiblebyunicodescalarliteral'),
    Identifiable: swift('identifiable'),
    OptionSet: swift('optionset'),
    RawRepresentable: swift('rawrepresentable'),
    SendableMetatype: swift('sendablemetatype'),
    SetAlgebra: swift('setalgebra'),
  },
  ts: {
    string: mdn('String'),
    number: mdn('Number'),
    boolean: mdn('Boolean'),
    bigint: mdn('BigInt'),
    symbol: mdn('Symbol'),
    Promise: mdn('Promise'),
    Array: mdn('Array'),
    Map: mdn('Map'),
    Set: mdn('Set'),
    Date: mdn('Date'),
    Error: mdn('Error'),
    AggregateError: mdn('AggregateError'),
    RegExp: mdn('RegExp'),
    AsyncGenerator: mdn('AsyncGenerator'),
    IteratorResult: `${iteration}#the_iterator_protocol`,
    Buffer: 'https://nodejs.org/api/buffer.html',
    AsyncIterable: `${iteration}#the_async_iterator_and_async_iterable_protocols`,
    Iterable: `${iteration}#the_iterable_protocol`,
    IterableIterator: mdn('Iterator'),
    ReadonlyMap: mdn('Map'),
    ReadonlySet: mdn('Set'),
    void: ts('functions.html#void'),
    never: ts('functions.html#never'),
    unknown: ts('functions.html#unknown'),
    undefined: mdn('undefined'),
    null: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/null',
    ...TYPESCRIPT_UTILITY_TYPES,
  },
  java: {
    // Every @Nullable in libtmux-java is JSpecify's, the version its Gradle catalog pins.
    Nullable: 'https://javadoc.io/static/org.jspecify/jspecify/1.0.1/org/jspecify/annotations/Nullable.html',
    ExtensionContext: 'https://docs.junit.org/5.14.4/api/org.junit.jupiter.api/org/junit/jupiter/api/extension/ExtensionContext.html',
    boolean: 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.2.5',
    int: 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.2.1',
    long: 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.2.1',
    byte: 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-4.html#jls-4.2.1',
    void: 'https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.4.5',
  },
  clojure: {
    // The runtime declaration identifies the Java class; core.async names the library.
    ExceptionInfo: 'https://github.com/clojure/clojure/blob/clojure-1.12.6/src/jvm/clojure/lang/ExceptionInfo.java',
    'core.async': 'https://github.com/clojure/core.async',
    'clojure.spec.alpha': 'https://clojure.github.io/spec.alpha/clojure.spec.alpha-api.html',
    'clojure.datafy/datafy': 'https://clojure.github.io/clojure/clojure.datafy-api.html#clojure.datafy/datafy',
  },
  ruby: Object.fromEntries([
    'ArgumentError', 'Array', 'Enumerable', 'Enumerator', 'Exception', 'Float', 'Hash',
    'IO', 'Integer', 'Numeric', 'Range', 'String', 'Symbol',
  ].map((name) => [name, `https://docs.ruby-lang.org/en/3.4/${name}.html`])),
  // Lua's eight value types share one section of the manual; `integer` is
  // the subtype 5.3 added and LuaLS spells separately. `any` is a LuaLS
  // annotation type, with no counterpart in the language. LuaLS's `unknown`
  // is what it infers, and its wiki documents no such annotation, so it
  // stays plain.
  lua: Object.fromEntries([
    ...['nil', 'boolean', 'number', 'integer', 'string', 'function', 'table', 'thread', 'userdata'].map(
      (name) => [name, 'https://www.lua.org/manual/5.4/manual.html#2.1'],
    ),
    ['any', 'https://luals.github.io/wiki/annotations/#documenting-types'],
  ]),
  py: {
    Never: 'https://docs.python.org/3/library/typing.html#typing.Never',
    Unpack: 'https://docs.python.org/3/library/typing.html#typing.Unpack',
    TypeGuard: 'https://docs.python.org/3/library/typing.html#typing.TypeGuard',
    TypeAlias: 'https://docs.python.org/3/library/typing.html#typing.TypeAlias',
  },
}

/**
 * Languages whose curated names win over an inventory they share with another language. Kotlin and Scala
 * read the JDK's inventory, which names `java.util.Vector` and `java.util.concurrent.Flow`, and a Kotlin
 * `Flow` or a Scala `Vector` is the language's own. Every path that resolves a name outside the project asks
 * this, so a symbol's docs and a sentence in prose cannot send one name two places.
 */
export const CURATED_BEFORE_INVENTORY: ReadonlySet<string> = new Set(['kotlin', 'scala'])

/**
 * The languages whose documentation a port already goes to, besides its own. A Kotlin or Scala sentence that says
 * "the Java ones" is about the project's wrappers of the Java API and not a switch to Java: its `Vector` is Scala's.
 * A sentence that names a language the port does not reach (a Python page on Rust's `Vec`) still decides the name.
 */
export const PLATFORM_REACH: Readonly<Record<string, readonly string[]>> = { kotlin: ['java'], scala: ['java'], clojure: ['java'] }

/** The documentation URL for a language's own type, if this is one. */
export function builtinHref(port: string, name: string): string | undefined {
  if (!Object.hasOwn(BUILTINS, port)) return undefined
  const types = BUILTINS[port]!
  if (Object.hasOwn(types, name)) return types[name]
  const nativeName = port === 'kotlin'
    ? name.replace(/^kotlin\.(?:collections\.)?/, '')
    : port === 'scala' ? name.replace(/^scala\.(?:Predef\.|collection\.(?:immutable\.)?|util\.)?/, '')
      : port === 'haskell' ? name.replace(/\s+\(\)$/, '').trimEnd() : name
  return Object.hasOwn(types, nativeName) ? types[nativeName] : undefined
}
