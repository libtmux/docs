import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { extractRustWorkspace, rustWorkspaceLayout } from '../src/languages/rust-workspace.ts'
import { SymbolIndex } from '../src/link.ts'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function fixture() {
  const files: Record<string, string> = {}
  for (const name of ['libtmux', 'libtmux-core', 'libtmux-blocking', 'libtmux-tokio']) {
    files[`crates/${name}/Cargo.toml`] = `[package]\nname = "${name}"\nversion = "0.1.2"\n`
    files[`crates/${name}/src/lib.rs`] = ''
    files[`crates/${name}/docs/public-api.txt`] = ''
  }
  files['crates/libtmux-core/src/lib.rs'] = 'mod receipt;\npub use receipt::CreatedSession;\n'
  files['crates/libtmux-core/src/receipt.rs'] = 'pub struct CreatedSession;\nimpl CreatedSession { pub fn pane(&self) {} }\n'
  files['crates/libtmux-core/docs/public-api.txt'] = 'struct libtmux_core::CreatedSession\nfunction libtmux_core::CreatedSession::pane: fn(&self)\n'
  files['crates/libtmux-tokio/src/lib.rs'] = 'mod server;\npub use server::Server;\npub use libtmux_core::CreatedSession;\n'
  files['crates/libtmux-tokio/src/server.rs'] = 'pub struct Server;\nimpl Server { pub fn capture(&self, receipt: CreatedSession) {} }\n'
  files['crates/libtmux-tokio/docs/public-api.txt'] = 'struct libtmux_tokio::Server\nfunction libtmux_tokio::Server::capture: fn(&self)\nstruct libtmux_tokio::CreatedSession\n'
  files['crates/libtmux-blocking/src/lib.rs'] = 'pub struct Server;\nimpl Server { pub fn new_session(&self) {} }\n'
  files['crates/libtmux-blocking/docs/public-api.txt'] = 'struct libtmux_blocking::Server\nfunction libtmux_blocking::Server::new_session: fn(&self)\n'
  return { files, read: (file: string) => files[file] }
}

async function extract(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'rust-workspace-'))
  dirs.push(root)
  for (const [file, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), contents)
  }
  return extractRustWorkspace({ root, revision: 'a'.repeat(40), options: { inheritedMembers: false } })
}

describe('Rust workspace declaration identities', () => {
  it('keeps driver owners and methods distinct and resolves canonical defining crates', async () => {
    const f = fixture()
    const model = await extract(f.files)
    const tokio = model.symbols.find((symbol) => symbol.publicId === 'libtmux_tokio.Server')!
    const blocking = model.symbols.find((symbol) => symbol.publicId === 'libtmux_blocking.Server')!
    expect(tokio).toMatchObject({ id: 'libtmux_tokio.server.Server', namespace: 'libtmux_tokio' })
    expect(blocking).toMatchObject({ id: 'libtmux_blocking.Server', namespace: 'libtmux_blocking' })
    expect(model.symbols.filter((symbol) => symbol.parent === tokio.id).map((symbol) => symbol.name)).toEqual(['capture'])
    expect(model.symbols.filter((symbol) => symbol.parent === blocking.id).map((symbol) => symbol.name)).toEqual(['new_session'])
    const receipt = model.symbols.find((symbol) => symbol.publicId === 'libtmux_core.CreatedSession')!
    expect(receipt).toBeDefined()
    expect(model.symbols.filter((symbol) => symbol.name === 'CreatedSession')).toHaveLength(1)
    const index = new SymbolIndex(model.symbols, (symbol) => `/reference/${symbol.publicId}/`, 'rs')
    expect(index.resolve('libtmux_tokio.Server.capture')?.symbol?.parent).toBe(tokio.id)
    expect(index.resolve('libtmux_blocking.Server.new_session')?.symbol?.parent).toBe(blocking.id)
    expect(index.resolve('server.Server.capture')?.symbol?.parent).toBe(tokio.id)
    const capture = model.symbols.find((symbol) => symbol.publicId === 'libtmux_tokio.Server.capture')!
    expect(index.resolve('CreatedSession', 'any', capture)?.symbol?.id).toBe(receipt.id)
  })

  it('folds helper impl blocks within their own crate even when another crate has the same owner', async () => {
    const f = fixture()
    f.files['crates/libtmux-tokio/src/extra.rs'] = 'impl Server { pub fn observe_pane(&self) {} }\n'
    f.files['crates/libtmux-tokio/docs/public-api.txt'] += 'function libtmux_tokio::Server::observe_pane: fn(&self)\n'
    const model = await extract(f.files)
    expect(model.symbols.find((symbol) => symbol.name === 'observe_pane')).toMatchObject({
      parent: 'libtmux_tokio.server.Server', publicId: 'libtmux_tokio.Server.observe_pane',
    })
  })

  it('uses canonical paths for root functions whose inventory has a signature separator', async () => {
    const f = fixture()
    f.files['crates/libtmux-core/src/lib.rs'] += 'mod helpers; pub use helpers::escape_format;\n'
    f.files['crates/libtmux-core/src/helpers.rs'] = 'pub fn escape_format(value: &str) {}\n'
    f.files['crates/libtmux-core/docs/public-api.txt'] += 'function libtmux_core::escape_format: fn(value: &str)\n'
    const model = await extract(f.files)
    expect(model.symbols.find((symbol) => symbol.name === 'escape_format')).toMatchObject({
      id: 'libtmux_core.helpers.escape_format', publicId: 'libtmux_core.escape_format',
    })
  })

  it('maps native rustdoc type_alias records to canonical alias pages', async () => {
    const f = fixture()
    f.files['crates/libtmux-core/src/lib.rs'] += 'mod keys; pub use keys::PaneKey;\n'
    f.files['crates/libtmux-core/src/keys.rs'] = 'pub type PaneKey = String;\n'
    f.files['crates/libtmux-core/docs/public-api.txt'] += 'type_alias libtmux_core::PaneKey = String\n'
    const model = await extract(f.files)
    expect(model.symbols.find((symbol) => symbol.name === 'PaneKey')).toMatchObject({
      id: 'libtmux_core.keys.PaneKey', publicId: 'libtmux_core.PaneKey',
    })
  })

  it('keeps a visible alias and signature type from a hidden module out of helper search entries', async () => {
    const f = fixture()
    f.files['crates/libtmux-core/src/lib.rs'] += '#[doc(hidden)] pub mod implementation; pub use implementation::VisibleSnapshot;\n'
    f.files['crates/libtmux-core/src/implementation.rs'] = `pub struct VisibleSnapshot;
      impl VisibleSnapshot { pub fn value(&self) -> ReturnValue { loop {} } }
      pub struct ReturnValue;
      pub struct HiddenOnlyHelper;
      impl HiddenOnlyHelper { pub fn inspect(&self) {} }
    `
    f.files['crates/libtmux-core/docs/public-api.txt'] += `struct libtmux_core::VisibleSnapshot
function libtmux_core::VisibleSnapshot::value: fn(&self) -> libtmux_core::implementation::ReturnValue
struct libtmux_core::implementation::ReturnValue
`
    const model = await extract(f.files)
    expect(model.symbols.find((symbol) => symbol.publicId === 'libtmux_core.VisibleSnapshot.value')).toBeDefined()
    expect(model.symbols.find((symbol) => symbol.publicId === 'libtmux_core.implementation.ReturnValue')).toBeDefined()
    expect(model.symbols.some((symbol) => symbol.id.includes('HiddenOnlyHelper'))).toBe(false)
    const index = new SymbolIndex(model.symbols, (symbol) => `/reference/${symbol.publicId}/`, 'rs')
    expect(index.resolve('HiddenOnlyHelper')).toBeUndefined()
    expect(index.resolve('libtmux_core.VisibleSnapshot')?.symbol?.name).toBe('VisibleSnapshot')
  })

  it('preserves the historical file-based IDs when the pinned source predates the split', async () => {
    const model = await extract({
      'crates/libtmux/Cargo.toml': '[package]\nname = "libtmux"\n',
      'crates/libtmux/src/server.rs': 'pub struct Server; impl Server { pub fn capture(&self) {} }\n',
    })
    expect(model.symbols.map((symbol) => symbol.id)).toEqual(['server.Server', 'server.Server.capture'])
    expect(model.symbols.map((symbol) => symbol.publicId)).toEqual(['server.Server', 'server.Server.capture'])
  })

  it('binds inventory names through their actual public modules and re-exports', async () => {
    const f = fixture()
    f.files['crates/libtmux-core/src/lib.rs'] += `pub mod control;
      #[doc(hidden)] pub mod supervision;
      mod placement; pub use placement::SplitDirection;
      mod wire; pub use wire::WireReceipt;
      #[doc(hidden)] pub mod other;
    `
    f.files['crates/libtmux-core/src/control.rs'] = 'mod events; mod arguments; pub use events::Event;'
    f.files['crates/libtmux-core/src/control/events.rs'] = 'pub enum Event { Output }'
    f.files['crates/libtmux-core/src/control/arguments.rs'] = 'pub fn flags() -> u32 { 0 }'
    f.files['crates/libtmux-core/src/supervision.rs'] = 'pub enum Event { PipeClosed }'
    f.files['crates/libtmux-core/src/placement.rs'] = 'pub enum SplitDirection { Right } impl SplitDirection { pub fn flags(&self) {} }'
    f.files['crates/libtmux-core/src/wire.rs'] = 'pub type WireReceipt = u32;'
    f.files['crates/libtmux-core/src/other.rs'] = 'pub type WireReceipt = usize;'
    f.files['crates/libtmux-core/docs/public-api.txt'] += `module libtmux_core::control
enum libtmux_core::control::Event
variant libtmux_core::control::Event::Output
enum libtmux_core::SplitDirection
function libtmux_core::SplitDirection::flags: fn(&self)
type_alias libtmux_core::WireReceipt = u32
`
    const model = await extract(f.files)
    for (const [publicId, sourceId] of [
      ['libtmux_core.control.Event', 'libtmux_core.control.events.Event'],
      ['libtmux_core.SplitDirection.flags', 'libtmux_core.placement.SplitDirection.flags'],
      ['libtmux_core.WireReceipt', 'libtmux_core.wire.WireReceipt'],
    ]) expect(model.symbols.filter((symbol) => symbol.publicId === publicId).map((symbol) => symbol.id)).toEqual([sourceId])
    expect(model.symbols.some((symbol) => /supervision|arguments|other\./.test(symbol.id))).toBe(false)
    expect(new Set(model.symbols.map((symbol) => symbol.publicId)).size).toBe(model.symbols.length)
  })

  it('retains re-exported inline modules and glob-exported option constants', async () => {
    const f = fixture()
    f.files['crates/libtmux-core/src/lib.rs'] += `mod version; pub use version::since;
      mod options;
      pub mod option_names { pub use crate::options::generated::*; }
    `
    f.files['crates/libtmux-core/src/version.rs'] = 'pub mod since { pub const CAPTURE: u32 = 1; }'
    f.files['crates/libtmux-core/src/options.rs'] = 'pub mod generated;'
    f.files['crates/libtmux-core/src/options/generated.rs'] = 'pub const DEFAULT_COMMAND: u32 = 2;'
    f.files['crates/libtmux-core/docs/public-api.txt'] += `module libtmux_core::since
constant libtmux_core::since::CAPTURE: u32 = 1
module libtmux_core::option_names
constant libtmux_core::option_names::DEFAULT_COMMAND: u32 = 2
`
    const model = await extract(f.files)
    expect(model.symbols.filter((symbol) => symbol.kind === 'constant').map((symbol) => symbol.publicId ?? symbol.id).sort((a, b) => a.localeCompare(b)))
      .toEqual(['libtmux_core.option_names.DEFAULT_COMMAND', 'libtmux_core.since.CAPTURE'])
  })

  it('rejects an incomplete split instead of silently reverting to release layout', () => {
    const f = fixture()
    delete f.files['crates/libtmux-core/Cargo.toml']
    expect(() => rustWorkspaceLayout(f.read)).toThrow('Incomplete Rust driver layout')
  })

  it('qualifies both clients inside the unified crate and keeps the blocking root an alias', async () => {
    const f = fixture()
    for (const name of ['libtmux-blocking', 'libtmux-tokio']) {
      for (const file of Object.keys(f.files)) {
        if (file.startsWith(`crates/${name}/`)) delete f.files[file]
      }
    }
    f.files['crates/libtmux/src/lib.rs'] = 'pub mod blocking; pub mod tokio; pub use blocking::Server;'
    f.files['crates/libtmux/src/blocking/mod.rs'] = 'mod capture; pub struct Server;'
    f.files['crates/libtmux/src/blocking/capture.rs'] = 'use super::Server; impl Server { pub fn capture(&self) {} }'
    f.files['crates/libtmux/src/tokio/mod.rs'] = 'mod server; pub use server::Server;'
    f.files['crates/libtmux/src/tokio/server.rs'] = 'mod capture; pub struct Server;'
    f.files['crates/libtmux/src/tokio/server/capture.rs'] = 'use super::Server; impl Server { pub async fn capture(&self) {} }'
    f.files['crates/libtmux/docs/public-api.txt'] = `struct libtmux::Server = libtmux::blocking::Server
struct libtmux::blocking::Server
struct libtmux::tokio::Server
function libtmux::blocking::Server::capture: fn(&self)
function libtmux::tokio::Server::capture: fn(&self)
`
    const model = await extract(f.files)
    expect(model.symbols.filter((symbol) => symbol.name === 'Server').map((symbol) => symbol.publicId).sort())
      .toEqual(['libtmux.blocking.Server', 'libtmux.tokio.Server'])
    expect(model.symbols.filter((symbol) => symbol.name === 'capture').map((symbol) => symbol.publicId).sort())
      .toEqual(['libtmux.blocking.Server.capture', 'libtmux.tokio.Server.capture'])
  })

  it('binds a name in a signature to what its own module imports, through renames and re-exports', async () => {
    const f = fixture()
    for (const file of Object.keys(f.files)) if (/^crates\/libtmux-(blocking|tokio)\//.test(file)) delete f.files[file]
    // Two crate errors, the crate root's and the driver's, as `libtmux_core` has.
    f.files['crates/libtmux-core/src/lib.rs'] = 'pub mod driver; mod error; pub use error::Error;\nmod new_window; pub use new_window::NewWindow;\n'
    f.files['crates/libtmux-core/src/error.rs'] = 'pub enum Error { Spawn }\n'
    f.files['crates/libtmux-core/src/driver.rs'] = 'pub enum Error { Timeout }\n'
    f.files['crates/libtmux-core/src/new_window.rs'] = 'pub struct NewWindow;\n'
    f.files['crates/libtmux-core/docs/public-api.txt'] = 'enum libtmux_core::Error\nenum libtmux_core::driver::Error\nstruct libtmux_core::NewWindow\n'
    f.files['crates/libtmux/src/lib.rs'] = 'pub mod blocking; pub mod tokio;'
    f.files['crates/libtmux/src/blocking/mod.rs'] = `pub use libtmux_core::driver::{Error, Error as ObjectError};
mod pane; mod session; pub use pane::Pane; pub use session::{NewWindowOptions, Session};
#[path = "server/builder.rs"] mod builder;
pub struct Server;
`
    f.files['crates/libtmux/src/blocking/pane.rs'] = 'pub struct Pane;\n'
    f.files['crates/libtmux/src/blocking/session.rs'] = `use crate::blocking::{ObjectError as Error, pane::Pane};
pub struct Session;
impl Session { pub fn new_window(&self, options: NewWindowOptions) -> Result<Pane, Error> { todo!() } }
pub use libtmux_core::NewWindow as NewWindowOptions;
`
    // A #[path] module is its declaring module's child, so its `super` is the client, not the directory it sits in.
    f.files['crates/libtmux/src/blocking/server/builder.rs'] = 'use super::{ObjectError as Failure, Server};\nimpl Server { pub fn check(&self) -> Result<(), Failure> { todo!() } }\n'
    f.files['crates/libtmux/src/tokio/mod.rs'] = 'mod pane; pub use pane::Pane; pub struct Server;'
    f.files['crates/libtmux/src/tokio/pane.rs'] = 'pub struct Pane;\n'
    f.files['crates/libtmux/docs/public-api.txt'] = `enum libtmux::blocking::Error = libtmux_core::driver::Error
enum libtmux::blocking::ObjectError = libtmux_core::driver::Error
struct libtmux::blocking::Pane
struct libtmux::blocking::Session
struct libtmux::blocking::NewWindowOptions = libtmux_core::new_window::NewWindow
function libtmux::blocking::Session::new_window: fn(&self, options: libtmux::blocking::NewWindowOptions) -> Result<libtmux::blocking::Pane, libtmux_core::driver::Error>
struct libtmux::blocking::Server
function libtmux::blocking::Server::check: fn(&self) -> Result<(), libtmux_core::driver::Error>
struct libtmux::tokio::Pane
struct libtmux::tokio::Server
`
    const model = await extract(f.files)
    const index = new SymbolIndex(model.symbols, (symbol) => `#${symbol.publicId}`, 'rs')
    const linked = (publicId: string) => {
      const symbol = model.symbols.find((candidate) => candidate.publicId === publicId)!
      const signature = symbol.signatures[0]!
      return Object.fromEntries(index.linkType(signature.raw, symbol, signature).filter((span) => span.link?.symbol)
        .map((span) => [span.text, span.link!.href]))
    }
    expect(linked('libtmux.blocking.Session.new_window')).toMatchObject({
      Error: '#libtmux_core.driver.Error', Pane: '#libtmux.blocking.Pane', NewWindowOptions: '#libtmux_core.NewWindow',
    })
    expect(linked('libtmux.blocking.Server.check')).toMatchObject({ Failure: '#libtmux_core.driver.Error' })
  })
})
