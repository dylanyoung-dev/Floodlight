// The tests in a file, by name: each it()/test() with a literal title, under the describe() blocks it
// sits in. A static read, so a title built at runtime shows as written (`case ${n}` stays as is), and
// it.each tables count as one row.

export interface Found {
  name: string
  suite: string[] // enclosing describe titles, outermost first
  line: number // 1-based
  skip?: boolean // .skip, .todo, xit
}

const CALL = /\b(describe|context|suite|it|test|xit|xtest|xdescribe)((?:\.(?:only|skip|todo|concurrent|serial|parallel|fixme|each\s*(?:\([^)]*\)|`[^`]*`)))*)\s*\(\s*(['"`])((?:\\.|(?!\3)[^\\\n])*)\3/g

// Where the block a call opens ends: the matching ) of the call, skipping strings and comments.
function closeOf(src: string, open: number): number {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i)
    else if (c === '/' && src[i + 1] === '*') i = src.indexOf('*/', i + 2) < 0 ? src.length : src.indexOf('*/', i + 2) + 1
    else if (c === '"' || c === "'" || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++
    } else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return src.length
}

export function findTests(src: string): Found[] {
  const out: Found[] = []
  const suites: { title: string; end: number }[] = []
  const lineAt = lineIndex(src)
  for (const m of src.matchAll(CALL)) {
    const at = m.index!
    // Skip matches inside a comment line.
    const lineStart = src.lastIndexOf('\n', at) + 1
    if (/^\s*(\/\/|\*)/.test(src.slice(lineStart, at))) continue
    while (suites.length && suites[suites.length - 1].end < at) suites.pop()
    const [, fn, mods, , raw] = m
    const title = raw.replace(/\\(.)/g, '$1').trim()
    const skip = fn.startsWith('x') || /\.(skip|todo|fixme)/.test(mods)
    if (/describe|context|suite/.test(fn)) {
      suites.push({ title, end: closeOf(src, src.indexOf('(', at + fn.length + mods.length)) })
    } else {
      out.push({ name: title, suite: suites.map((s) => s.title), line: lineAt(at), ...(skip ? { skip } : {}) })
    }
  }
  return out
}

function lineIndex(src: string): (at: number) => number {
  const starts = [0]
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1)
  return (at) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= at) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}
