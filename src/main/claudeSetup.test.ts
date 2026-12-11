import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { claudeLinks, linkDesktop, type McpEntry } from './claudeSetup'

const entry: McpEntry = { command: 'C:\\Apps\\Floodlight.exe', args: ['C:\\Apps\\bridge.cjs', 'C:\\data'], env: { ELECTRON_RUN_AS_NODE: '1' } }

describe("adding Floodlight to Claude Desktop's config", () => {
  let dir: string
  let was: string | undefined
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fl-claude-'))
    mkdirSync(join(dir, 'Claude'))
    was = process.env.APPDATA
    process.env.APPDATA = dir
  })
  afterEach(() => {
    process.env.APPDATA = was
    rmSync(dir, { recursive: true, force: true })
  })
  const file = (): string => join(dir, 'Claude', 'claude_desktop_config.json')

  it('adds its entry and keeps every other server and setting', () => {
    writeFileSync(file(), JSON.stringify({ mcpServers: { 'night-shift': { command: 'ns.exe', args: [] } }, preferences: { x: 1 } }))
    expect(claudeLinks(entry).desktop).toBe('missing')
    expect(linkDesktop(entry)).toEqual({ ok: true })
    const c = JSON.parse(readFileSync(file(), 'utf8'))
    expect(Object.keys(c.mcpServers)).toEqual(['night-shift', 'floodlight'])
    expect(c.preferences).toEqual({ x: 1 })
    expect(claudeLinks(entry).desktop).toBe('added')
  })

  it('sees an entry with an old path as needing an update, and removes only its own', () => {
    writeFileSync(file(), JSON.stringify({ mcpServers: { floodlight: { ...entry, command: 'C:\\Old\\Floodlight.exe' }, other: { command: 'o' } } }))
    expect(claudeLinks(entry).desktop).toBe('outdated')
    linkDesktop(entry, true)
    expect(JSON.parse(readFileSync(file(), 'utf8')).mcpServers).toEqual({ other: { command: 'o' } })
  })

  it('leaves a file it cannot read alone', () => {
    writeFileSync(file(), '{ not json')
    expect(linkDesktop(entry)).toHaveProperty('error')
    expect(readFileSync(file(), 'utf8')).toBe('{ not json')
  })
})
