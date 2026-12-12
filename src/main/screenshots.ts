import { BrowserWindow, session } from 'electron'
import { createHash } from 'crypto'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Page, ScreenshotsNode, Shot } from '../shared/extensions'

// Screenshots: each page of a web app opened in a hidden window of Floodlight's own browser, at the
// app's address in an environment, and kept as a small picture on this device. Any language: all it
// needs is the site running. Signing in is done once by the person, in a window that shares this
// browser's cookies (signIn below), so pages behind a login are taken signed in.

export const SHOTS_PARTITION = 'persist:floodlight-screenshots'
const WIDTH = 1440
const HEIGHT = 900
const THUMB = 720 // the kept picture's width

const keyOf = (url: string): string => createHash('sha1').update(url).digest('hex').slice(0, 16)
export const shotFile = (dir: string, key: string): string => join(dir, `${key.replace(/[^\w]/g, '')}.jpg`)
export const shotImage = (dir: string, key: string): string | null => {
  const f = shotFile(dir, key)
  return existsSync(f) ? `data:image/jpeg;base64,${readFileSync(f).toString('base64')}` : null
}

// The address of a page in an environment: its example for a dynamic route, else its route.
export function pathOf(p: Page): string | null {
  if (!/[:*]/.test(p.route)) return p.route
  return p.example ?? null
}
export const join_ = (base: string, path: string): string => base.replace(/\/+$/, '') + (path === '/' ? '/' : path)

// One page: load it, give it a moment to settle (fonts, client rendering), and take the picture. The
// window renders offscreen: one that's never shown otherwise draws nothing, and the picture never comes.
async function shoot(win: BrowserWindow, url: string, dir: string): Promise<Omit<Shot, 'route'>> {
  let status: number | undefined
  const onResponse = (details: { statusCode: number; resourceType: string }): void => {
    if (details.resourceType === 'mainFrame') status = details.statusCode
  }
  win.webContents.session.webRequest.onCompleted({ urls: ['*://*/*'] }, onResponse as never)
  const within = <T>(ms: number, what: string, p: Promise<T>): Promise<T> => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms / 1000} s`)), ms))])
  try {
    await within(30_000, 'loading', win.loadURL(url))
    await new Promise((r) => setTimeout(r, 1200))
    const image = await within(15_000, 'the picture', win.webContents.capturePage())
    if (image.isEmpty()) return { url, at: Date.now(), status, error: 'the page drew nothing' }
    const key = keyOf(url)
    writeFileSync(shotFile(dir, key), image.resize({ width: THUMB, quality: 'good' }).toJPEG(72))
    const landed = win.webContents.getURL()
    const signedOut = landed !== url && /(login|signin|sign-in|account\/login|auth)/i.test(new URL(landed).pathname)
    return { url, key, at: Date.now(), ...(status ? { status } : {}), ...(signedOut ? { error: `sent to ${new URL(landed).pathname}: sign in first` } : status && status >= 400 ? { error: `answered ${status}` } : {}) }
  } catch (err) {
    const m = (err as Error).message
    return { url, at: Date.now(), status, error: /ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_UNREACHABLE|ERR_CONNECTION_TIMED_OUT/.test(m) ? `couldn't reach ${new URL(url).host}: is it running?` : m.replace(/^.*?(ERR_\w+).*$/, '$1') }
  } finally {
    win.webContents.session.webRequest.onCompleted(null)
  }
}

// Every page of one web app (not its API routes), in turn, in one hidden window.
export async function takeScreenshots(base: string, pages: Page[], dir: string, onShot?: (done: number, of: number) => void): Promise<ScreenshotsNode> {
  const wanted = pages.filter((p) => p.kind === 'page')
  const win = new BrowserWindow({ show: false, width: WIDTH, height: HEIGHT, useContentSize: true, webPreferences: { offscreen: true, partition: SHOTS_PARTITION, sandbox: true, contextIsolation: true, backgroundThrottling: false } })
  win.webContents.setFrameRate(10)
  win.webContents.setAudioMuted(true)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const shots: Shot[] = []
  try {
    for (const [i, p] of wanted.entries()) {
      const path = pathOf(p)
      if (!path) shots.push({ route: p.route, url: '', at: Date.now(), error: 'a dynamic route with no example yet' })
      else shots.push({ route: p.route, ...(await shoot(win, join_(base, path), dir)) })
      onShot?.(i + 1, wanted.length)
    }
  } finally {
    win.destroy()
  }
  return { base, shots }
}

// A window for the person to sign in to the app, sharing the screenshots' cookies. Resolves when closed.
export function signIn(url: string, parent?: BrowserWindow): Promise<void> {
  const win = new BrowserWindow({ width: 1100, height: 800, parent, title: 'Sign in for screenshots', autoHideMenuBar: true, webPreferences: { partition: SHOTS_PARTITION, sandbox: true, contextIsolation: true } })
  void win.loadURL(url)
  return new Promise((done) => win.on('closed', () => done()))
}

// Forget the sign-ins (cookies, storage) the screenshots use.
export const signOut = (): Promise<void> => session.fromPartition(SHOTS_PARTITION).clearStorageData()
