import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractJvm } from '../src/languages/jvm.ts'
import { tokenizeDoc } from '../src/doc/roles.ts'
import { SymbolIndex } from '../src/link.ts'
import { readInventory } from '../src/inventory.ts'

const directories: string[] = []
afterEach(() => directories.splice(0).forEach((dir) => rmSync(dir, { recursive: true })))
function fixture(file: string, code: string) {
  const dir = mkdtempSync(join(tmpdir(), 'libtmux-api-jvm-'))
  directories.push(dir)
  writeFileSync(join(dir, file), code)
  return dir
}

describe('native JVM declarations', () => {
  it('resolves opaque Scala members through public upper bounds without exposing the implementation', async () => {
    const root = fixture('Server.scala', `package example
import java.lang.AutoCloseable as Releasable
opaque type Server <: Releasable = JavaServer
object Server
opaque type Hidden = JavaServer
object Hidden
opaque type Choice <: Releasable | NotCloseable = JavaServer
object Choice
opaque type Intersection >: Lower <: Releasable & Marker = JavaServer
object Intersection
opaque type GenericChoice <: Releasable[Value] | NotCloseable[Value] = JavaServer
object GenericChoice
object Before
opaque type Before <: Releasable = JavaServer
opaque type Owned <: Releasable = JavaServer
object Owned {
  extension (self: Owned) { def close(): Unit = () }
}
class Observation { def close(): Unit = () }
`)
    const model = await extractJvm('scala', [root])
    const server = model.symbols.find((symbol) => symbol.id === 'example.Server')!
    expect(server.extends).toEqual(['Releasable'])
    expect(server.modifiers).toContain('opaque')
    expect(model.symbols.find((symbol) => symbol.id === 'example.Before')).toMatchObject({ extends: ['Releasable'], modifiers: ['opaque'] })
    const intersection = model.symbols.find((symbol) => symbol.id === 'example.Intersection')!
    expect(intersection.extends).toEqual(['Releasable', 'Marker'])
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'scala')
    index.addInventory('https://docs.oracle.com/en/java/javase/21/docs/api/',
      readInventory(readFileSync(new URL('../../../site/src/data/inventories/jdk.inv', import.meta.url))).entries, ['scala'])
    expect(index.resolve('close()', 'any', server)).toMatchObject({
      href: 'https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/AutoCloseable.html#close()', external: true,
    })
    expect(index.resolve('close()', 'any', model.symbols.find((symbol) => symbol.id === 'example.Hidden'))).toBeUndefined()
    expect(index.resolve('close()', 'any', model.symbols.find((symbol) => symbol.id === 'example.Choice'))).toBeUndefined()
    expect(index.resolve('close()', 'any', model.symbols.find((symbol) => symbol.id === 'example.GenericChoice'))).toBeUndefined()
    expect(index.resolve('close()', 'any', intersection)?.href)
      .toBe('https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/AutoCloseable.html#close()')
    expect(index.resolve('Observation.close', 'any', server)?.href).toBe('#example.Observation.close')
    expect(index.resolve('close()', 'any', model.symbols.find((symbol) => symbol.id === 'example.Observation'))?.href)
      .toBe('#example.Observation.close')
    expect(index.resolve('close()', 'any', model.symbols.find((symbol) => symbol.id === 'example.Owned'))?.href)
      .toBe('#example.Owned.close')
  })

  it('links Scala type parameters and extension receivers to their declarations', async () => {
    const root = fixture('Box.scala', `package example
class Box[F[_], +A <: Other](val value: A) {
  def read: F[A] = TODO
}
extension [F[_]](self: Box[F, String]) {
  def map[B](value: B): F[B] = TODO
}
`)
    const model = await extractJvm('scala', [root])
    const box = model.symbols.find((s) => s.id === 'example.Box')!
    const read = model.symbols.find((s) => s.id === 'example.Box.read')!
    const map = model.symbols.find((s) => s.id === 'example.Box.map')!
    expect(box.signatures[0].typeParams).toEqual(['F', 'A'])
    expect(map.signatures[0]).toMatchObject({ typeParams: ['F', 'B'], receiver: { name: 'self', type: 'Box[F, String]' } })
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.id}`, 'scala')
    expect(index.resolve('F', 'class', read)?.href).toBe('#example.Box.type-parameter.F')
    expect(index.resolve('B', 'class', map)?.href).toBe('#example.Box.map.type-parameter.B')
    expect(index.resolve('self', 'any', map)?.href).toBe('#example.Box')
    expect(index.resolve('UnresolvedType', 'class', map)).toBeUndefined()
    const signature = map.signatures[0]
    const spans = index.linkType(signature.raw!, map, signature)
    expect(spans.filter((span) => span.link && !span.link.typeParameter).map((span) => span.text)).toEqual(['Box', 'String'])
    expect(spans.filter((span) => span.link?.typeParameter).map((span) => [span.text, span.link!.href])).toEqual([
      ['F', '#example.Box.map.type-parameter.F'], ['F', '#example.Box.map.type-parameter.F'],
      ['B', '#example.Box.map.type-parameter.B'], ['B', '#example.Box.map.type-parameter.B'],
      ['F', '#example.Box.map.type-parameter.F'], ['B', '#example.Box.map.type-parameter.B'],
    ])
    expect(spans.map((span) => span.text).join('')).toBe(signature.raw)
  })
  it('links the types in an overload while leaving its bindings plain', async () => {
    const root = fixture('Server.scala', `package example
class Server
class Window
class WindowId
extension (self: Server) {
  def windows(id: WindowId): Vector[Window] = TODO
}
`)
    const { symbols } = await extractJvm('scala', [root])
    const method = symbols.find((s) => s.name === 'windows')!
    const index = new SymbolIndex(symbols, (symbol) => `#${symbol.id}`, 'scala')
    const signature = method.signatures[0]
    const spans = index.linkType(signature.raw!, method, signature)
    expect(spans.filter((span) => span.link).map((span) => span.text)).toEqual(['Server', 'WindowId', 'Vector', 'Window'])
    expect(spans.map((span) => span.text).join('')).toBe(signature.raw)
    expect(index.resolve('id', 'any', method)?.href).toContain('.parameter.id')
  })
  it.each(['kotlin', 'scala'] as const)('keeps %s links outside generic code', async (port) => {
    const doc = port === 'kotlin' ? '[the server][Handle]' : '[[Handle the server]]'
    const root = fixture(port === 'kotlin' ? 'Handle.kt' : 'Handle.scala',
      'package example\n/** Uses `Execution[F]` and ' + doc + '. */\nclass Handle\n')
    const { symbols } = await extractJvm(port, [root])
    const summary = symbols[0]!.doc!.summary
    expect(summary).toContain('`Execution[F]`')
    expect(tokenizeDoc(summary, port)).toEqual([
      { kind: 'text', text: 'Uses ' },
      { kind: 'ref', role: 'any', target: 'Execution[F]', label: 'Execution[F]' },
      { kind: 'text', text: ' and ' },
      { kind: 'ref', role: 'any', target: 'Handle', label: 'the server' },
      { kind: 'text', text: '.' },
    ])
  })

  it('collects Kotlin constructor properties, companion members and generated extensions', async () => {
    const root = fixture('Pane.kt', `package example

/** A pane in one server. */
public class Pane internal constructor(internal val java: JavaPane, public val server: Server) {
    public companion object {
        /** Open a pane. */
        public fun open(name: String = "work"): Pane = TODO()
    }
    internal fun implementation(): Unit = TODO()
}

/** Read the visible screen.
 * @param trim remove trailing spaces
 * @return the captured rows
 */
public suspend fun Pane.capture(trim: Boolean = true): List<String> = TODO()

/** Read scrollback too. */
public suspend fun Pane.capture(start: Int): List<String> = TODO()
`)
    writeFileSync(join(root, 'Fields.kt'), `package example.query
import example.Pane as KotlinPane

/** The pane id. */
public val KotlinPane.Companion.id: TextField<JavaPane>
    get() = TODO()
`)
    const { symbols } = await extractJvm('kotlin', [root])
    expect(symbols.map((s) => s.id)).toEqual(expect.arrayContaining([
      'example.Pane', 'example.Pane.server', 'example.Pane.Companion',
      'example.Pane.Companion.open', 'example.Pane.Companion.id', 'example.Pane.capture',
    ]))
    expect(symbols.some((s) => /\.java$|\.implementation$/.test(s.id))).toBe(false)
    expect(symbols.find((s) => s.id === 'example.Pane')!.signatures[0]).toMatchObject({ raw: 'public class Pane', params: [] })
    const capture = symbols.find((s) => s.id === 'example.Pane.capture')!
    const index = new SymbolIndex(symbols, (symbol) => `#${symbol.id}`, 'kotlin')
    const signature = capture.signatures[0]
    const spans = index.linkType(signature.raw!, capture, signature)
    expect(spans.filter((span) => span.link).map((span) => span.text)).toEqual(['Pane', 'Boolean', 'List', 'String'])
    expect(spans.map((span) => span.text).join('')).toBe(signature.raw)
    expect(capture.parent).toBe('example.Pane')
    expect(capture.modifiers).toEqual(['async', 'overload'])
    expect(capture.signatures).toHaveLength(2)
    expect(capture.signatures[0]).toMatchObject({
      raw: 'public suspend fun Pane.capture(trim: Boolean = true): List<String>',
      params: [{ name: 'trim', type: 'Boolean', default: 'true', doc: 'remove trailing spaces' }],
      returns: 'List<String>', returnsDoc: 'the captured rows',
    })
    expect(symbols.find((s) => s.id === 'example.Pane.Companion.id')!.parent).toBe('example.Pane.Companion')
  })

  it('retains Scala 3 opaque companions, extension receivers, givens and enum cases', async () => {
    const root = fixture('Pane.scala', `package example

/** A pane handle. */
opaque type Pane = JavaPane

object Pane {
  export example.Fields.*
  private[example] def wrap(java: JavaPane): Pane = java
  given CanEqual[Pane, Pane] = CanEqual.derived
  extension (self: Pane) {
    /** The captured id. */
    def id: String = self.id()
  }
}

extension (self: Pane) {
  /** Capture output. */
  def capture(trim: Boolean = true): List[String] = Nil
}

enum Missing {
  case NoMatch
  case Several(count: Int)
}

class Box[T] private[example] (private val value: T, val server: Pane) {
  def get: T = value
}

object Fields {
  /** The command field used to build a predicate. */
  def command: TextField[JavaPane] = TODO
}
`)
    const { symbols } = await extractJvm('scala', [root])
    const pane = symbols.find((s) => s.id === 'example.Pane')!
    expect(pane.kind).toBe('typealias')
    expect(pane.signatures.map((sig) => sig.raw)).toEqual(['opaque type Pane = JavaPane', 'object Pane'])
    expect(pane.modifiers).not.toContain('overload')
    expect(symbols.some((s) => s.name === 'wrap')).toBe(false)
    expect(symbols.find((s) => s.id === 'example.Pane.id')!.signatures[0]).toMatchObject({
      raw: 'extension (self: Pane)\ndef id: String', returns: 'String',
    })
    expect(symbols.find((s) => s.id === 'example.Pane.capture')!.parent).toBe('example.Pane')
    expect(symbols.map((s) => s.id)).toEqual(expect.arrayContaining([
      'example.Pane.given_CanEqual_Pane_Pane', 'example.Missing.NoMatch', 'example.Missing.Several',
    ]))
    expect(symbols.find((s) => s.id === 'example.Missing.Several')!.signatures[0].params)
      .toEqual([{ name: 'count', type: 'Int', doc: undefined }])
    expect(symbols.find((s) => s.id === 'example.Box')!.signatures[0])
      .toMatchObject({ raw: 'class Box[T]', params: [] })
    expect(symbols.some((s) => s.id === 'example.Box.get')).toBe(true)
    expect(symbols.find((s) => s.id === 'example.Box.server'))
      .toMatchObject({ kind: 'property', parent: 'example.Box', signatures: [{ returns: 'Pane' }] })
    expect(symbols.some((s) => s.id === 'example.Box.value')).toBe(false)
    expect(symbols.find((s) => s.id === 'example.Pane.command'))
      .toMatchObject({ parent: 'example.Pane', exportedFrom: 'example.Fields.command',
        signatures: [{ raw: 'def command: TextField[JavaPane]', returns: 'TextField[JavaPane]' }] })
  })

  it('keeps a Scala using clause separate from the extension receiver', async () => {
    const root = fixture('Handle.scala', `package example
class Handle[F[_]]
extension [F[_]](self: Handle[F])(using F: Effect[F]) {
  def capture: F[String] = TODO
}
`)
    const { symbols } = await extractJvm('scala', [root])
    expect(symbols.find((symbol) => symbol.id === 'example.Handle.capture'))
      .toMatchObject({ parent: 'example.Handle', signatures: [{
        raw: 'extension [F[_]](self: Handle[F])(using F: Effect[F])\ndef capture: F[String]',
      }] })
  })

  it.each(['kotlin', 'scala'] as const)('rejects broken public %s syntax', async (port) => {
    const root = fixture(port === 'kotlin' ? 'Broken.kt' : 'Broken.scala', 'package example\nclass Missing(\n')
    await expect(extractJvm(port, [root])).rejects.toThrow(/unparsed public/)
  })

  it('resolves Scala container single and selective exports and accepts top-level re-exports', async () => {
    const root = fixture('Target.scala', `package other
object Target {
  class View
  class Kept
  class Omitted
}
`)
    writeFileSync(join(root, 'Wrapper.scala'), `package example
import other.Target as Alias
export other.Target.{View, Kept}
export other.Target.Omitted

object Wrapper {
  export Alias.View
}

object Selective {
  export Alias.{Kept, Omitted}
}
`)
    const { symbols } = await extractJvm('scala', [root])
    expect(symbols.find((s) => s.id === 'example.Wrapper.View'))
      .toMatchObject({ parent: 'example.Wrapper', exportedFrom: 'other.Target.View' })
    expect(symbols.find((s) => s.id === 'example.Selective.Kept'))
      .toMatchObject({ parent: 'example.Selective', exportedFrom: 'other.Target.Kept' })
    expect(symbols.find((s) => s.id === 'example.Selective.Omitted'))
      .toMatchObject({ parent: 'example.Selective', exportedFrom: 'other.Target.Omitted' })
    expect(symbols.some((s) => s.id === 'example.Selective.View')).toBe(false)
    expect(symbols.some((s) => s.id === 'example.View')).toBe(false)
    expect(symbols.some((s) => s.id === 'example.Omitted')).toBe(false)
  })

  it('links a type by the name a top-level Scala export gives it in another package', async () => {
    const root = fixture('Direct.scala', `package org.lib
export org.lib.query.{CountError, Absent as Missing, Hidden as _}
class Session
`)
    writeFileSync(join(root, 'Query.scala'), `package org.lib.query
class CountError
class Absent
class Hidden
`)
    writeFileSync(join(root, 'Streaming.scala'), `package org.lib.streaming
class Observation { def values: Int = 1 }
object Observation { def values: String = "" }
export Observation.{values}
`)
    writeFileSync(join(root, 'Exports.scala'), `package org.lib.scoped
export org.lib.streaming.Observation
export org.lib.query.{Hidden as _, *}
`)
    writeFileSync(join(root, 'Whole.scala'), `package org.lib.whole
export org.lib.query.*
`)
    // The file that uses the names has no import or export of its own.
    writeFileSync(join(root, 'Scoped.scala'), `package org.lib.scoped
def watch(): Observation = ???
def count(): Either[CountError, Int] = ???
object Own {
  class Observation
  def nested(): Observation = ???
}
`)
    writeFileSync(join(root, 'Effect.scala'), `package org.lib.effect
import org.lib as direct
class Observation
class CountError
def own(): Observation = ???
def failure(): Either[direct.CountError, direct.Missing] = ???
def hidden(): direct.Hidden = ???
`)
    const model = await extractJvm('scala', [root])
    const symbol = (id: string) => model.symbols.find((entry) => entry.id === id)!
    expect(symbol('org.lib.streaming.Observation').exportedAs).toEqual(['org.lib.scoped.Observation'])
    expect(symbol('org.lib.query.CountError').exportedAs).toEqual(['org.lib.CountError', 'org.lib.scoped.CountError', 'org.lib.whole.CountError'])
    expect(symbol('org.lib.query.Absent').exportedAs).toEqual(['org.lib.Missing', 'org.lib.scoped.Absent', 'org.lib.whole.Absent'])
    expect(symbol('org.lib.query.Hidden').exportedAs).toEqual(['org.lib.whole.Hidden'])
    // The class's own method has the id of the companion's method, which is the one exported.
    expect(symbol('org.lib.streaming.Observation.values').exportedAs).toBeUndefined()
    expect(symbol('org.lib.effect.Observation').exportedAs).toBeUndefined()
    const index = new SymbolIndex(model.symbols, (entry) => `/${entry.id}/`, 'scala')
    const type = (name: string, context: string) => index.resolve(name, 'class', symbol(context))?.href
    expect(type('Observation', 'org.lib.scoped.watch')).toBe('/org.lib.streaming.Observation/')
    expect(type('CountError', 'org.lib.scoped.count')).toBe('/org.lib.query.CountError/')
    expect(type('Observation', 'org.lib.scoped.Own.nested')).toBe('/org.lib.scoped.Own.Observation/')
    expect(type('Observation', 'org.lib.effect.own')).toBe('/org.lib.effect.Observation/')
    expect(type('direct.CountError', 'org.lib.effect.failure')).toBe('/org.lib.query.CountError/')
    expect(type('direct.Missing', 'org.lib.effect.failure')).toBe('/org.lib.query.Absent/')
    expect(type('direct.Hidden', 'org.lib.effect.hidden')).toBeUndefined()
  })

  it('merges Scala type-alias/val companion pairs and exported query-field/extension pairs', async () => {
    const root = fixture('Merge.scala', `package example
object Fields {
  val id: String = "id"
}
class Handle
object Handle {
  export Fields.*
}
extension (self: Handle) {
  def id: Int = 1
}
type Result = String
val Result: Result.type = ???
`)
    const { symbols } = await extractJvm('scala', [root])
    const id = symbols.find((s) => s.id === 'example.Handle.id')!
    expect(id.kind).toBe('method')
    expect(id.signatures.map((sig) => sig.raw)).toEqual(
      expect.arrayContaining(['val id: String', expect.stringContaining('def id: Int')])
    )
    const result = symbols.find((s) => s.id === 'example.Result')!
    expect(result.kind).toBe('typealias')
    expect(result.signatures.map((sig) => sig.raw)).toEqual(
      expect.arrayContaining(['type Result = String', 'val Result: Result.type'])
    )
  })
})
