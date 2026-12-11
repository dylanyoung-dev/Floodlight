import { spawn } from 'child_process'
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

// Connecting Claude to Floodlight's MCP server (mcpServer.ts), from Settings → Claude, on a click:
//  - Claude Code: `claude mcp add floodlight --scope user …` (its CLI owns ~/.claude.json, so Floodlight
//    never writes that file itself);
//  - Claude Desktop: the "floodlight" entry in claude_desktop_config.json's mcpServers, leaving every
//    other entry and setting as it was.
// Each can be checked: not added, added, or added with an old path (after an update or a move).

export interface McpEntry {
  command: string
  args: string[]
  env: Record<string, string>
}
export type Link = 'missing' | 'added' | 'outdated' | 'unavailable'
export interface ClaudeLinks {
  code: Link
  desktop: Link
  desktopConfig: string | null // the file, when Claude Desktop is installed
}

const NAME = 'floodlight'
const same = (a: unknown, e: McpEntry): boolean => {
  const x = a as Partial<McpEntry> | undefined
  return !!x && x.command?.toLowerCase() === e.command.toLowerCase() && JSON.stringify(x.args ?? []).toLowerCase() === JSON.stringify(e.args).toLowerCase()
}

// Claude Desktop keeps its config in %APPDATA%\Claude; the Microsoft Store build may keep it in its package folder.
export function desktopConfigPath(): string | null {
  const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
  const plain = join(appData, 'Claude')
  if (existsSync(plain)) return join(plain, 'claude_desktop_config.json')
  const pkgs = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Packages')
  try {
    const pkg = readdirSync(pkgs).find((d) => /^Claude_/i.test(d))
    const dir = pkg && join(pkgs, pkg, 'LocalCache', 'Roaming', 'Claude')
    if (dir && existsSync(dir)) return join(dir, 'claude_desktop_config.json')
  } catch {
    /* no Packages folder */
  }
  return null
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {}
  } catch {
    return null // there, but not JSON we can safely rewrite
  }
}

export function claudeLinks(entry: McpEntry): ClaudeLinks {
  const desktopConfig = desktopConfigPath()
  let desktop: Link = 'unavailable'
  if (desktopConfig) {
    const servers = (readJson(desktopConfig)?.mcpServers ?? {}) as Record<string, unknown>
    desktop = !servers[NAME] ? 'missing' : same(servers[NAME], entry) ? 'added' : 'outdated'
  }
  // Claude Code's user-scope servers, read only (its CLI writes them).
  const servers = (readJson(join(homedir(), '.claude.json'))?.mcpServers ?? {}) as Record<string, unknown>
  const code: Link = !servers[NAME] ? 'missing' : same(servers[NAME], entry) ? 'added' : 'outdated'
  return { code, desktop, desktopConfig }
}

// Adds or updates the entry in Claude Desktop's config: the rest of the file stays as it was, and the
// file is replaced in one step so Claude Desktop never reads half of it.
export function linkDesktop(entry: McpEntry, remove = false): { ok: true } | { error: string } {
  const file = desktopConfigPath()
  if (!file) return { error: "Claude Desktop doesn't look installed on this machine." }
  const config = readJson(file)
  if (!config) return { error: `${file} isn't valid JSON, so Floodlight left it alone. Fix it, or add the entry by hand.` }
  const servers = { ...((config.mcpServers ?? {}) as Record<string, unknown>) }
  if (remove) delete servers[NAME]
  else servers[NAME] = entry
  try {
    writeFileSync(`${file}.floodlight-tmp`, JSON.stringify({ ...config, mcpServers: servers }, null, 2) + '\n')
    renameSync(`${file}.floodlight-tmp`, file)
    return { ok: true }
  } catch (err) {
    return { error: `Couldn't write ${file}: ${(err as Error).message}` }
  }
}

export const codeAddArgs = (entry: McpEntry): string[] => ['mcp', 'add', NAME, '--scope', 'user', ...Object.entries(entry.env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), '--', entry.command, ...entry.args]

function claude(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    // Through the shell, so claude.cmd / claude.exe on PATH both resolve; every argument is quoted.
    const q = (s: string): string => `"${s.replace(/"/g, '\\"')}"`
    const child = spawn(['claude', ...args.map(q)].join(' '), { shell: true, windowsHide: true })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', (err) => resolve({ code: -1, out: err.message }))
    child.on('close', (code) => resolve({ code: code ?? -1, out: out.trim() }))
  })
}

// Adds (or re-adds, after an update) Floodlight to Claude Code with its own CLI.
export async function linkCode(entry: McpEntry, remove = false): Promise<{ ok: true } | { error: string }> {
  const had = claudeLinks(entry).code !== 'missing'
  if (had) {
    const r = await claude(['mcp', 'remove', NAME, '--scope', 'user'])
    if (r.code !== 0 && remove) return { error: r.out || 'claude mcp remove failed.' }
  }
  if (remove) return { ok: true }
  const r = await claude(codeAddArgs(entry))
  if (r.code === 0) return { ok: true }
  if (/not recognized|not found|ENOENT/i.test(r.out)) return { error: "Claude Code's `claude` command isn't on this machine's PATH. Install Claude Code, or run the command below in a terminal where it works." }
  return { error: r.out || `claude mcp add exited ${r.code}.` }
}
