import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { addTypeTemplate, addVitePlugin, defineNuxtModule } from '@nuxt/kit'
import { Marked, type Tokens } from 'marked'

// The notes board's posts: one Markdown file per post in content/notes/, read at build time.
// Front matter is checked here, so a missing title or a bad date fails the build with the file's
// name instead of shipping a broken note. The Markdown becomes HTML here too, so no parser ships
// to the browser. Drafts (draft: true) and the seeded samples (sample: true) only appear when
// running locally. The app imports the result as `#notes`.

const ID = '#notes'
const RESOLVED = '\0notes-data'
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** A date, optionally followed by a time: 2026-11-10, 2026-11-10 12:00PM, 2026-11-10 4:40 pm, 2026-11-10 16:40. */
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm])?)?$/

export interface NoteData {
  slug: string
  title: string
  /** YYYY-MM-DD, a calendar date (no time zone). */
  date: string
  /** HH:MM on a 24-hour clock, or null when the post gives only a date. */
  time: string | null
  /** The post body as HTML. */
  html: string
  draft: boolean
  sample: boolean
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Text-only posts: headings sit under the sheet's title, raw HTML shows as text, images become their alt text. */
const md = new Marked({
  gfm: true,
  renderer: {
    heading({ tokens, depth }: Tokens.Heading) {
      const level = Math.min(6, Math.max(3, depth + 2))
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`
    },
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escape(text)
    },
    image({ text }: Tokens.Image) {
      return escape(text)
    },
    link({ href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens)
      const t = title ? ` title="${escape(title)}"` : ''
      const external = /^https?:\/\//i.test(href) && !/^https?:\/\/(www\.)?alicechen\.art(\/|$)/i.test(href)
      if (!external) return `<a href="${escape(href)}"${t}>${inner}</a>`
      return `<a href="${escape(href)}"${t} target="_blank" rel="noopener noreferrer">${inner}<span class="sr-only"> (opens in a new tab)</span></a>`
    },
  },
})

function fail(file: string, msg: string): never {
  throw new Error(`[notes] ${file}: ${msg}`)
}

/** The small slice of YAML front matter a post uses: `key: value` lines. */
function frontMatter(src: string, file: string) {
  const m = src.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
  if (!m) fail(file, 'needs front matter at the top, between two "---" lines (see docs/writing-notes.md)')
  const data: Record<string, string> = {}
  for (const raw of m[1]!.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const at = line.indexOf(':')
    if (at < 1) fail(file, `can't read the front matter line "${line}" (expected "key: value")`)
    let value = line.slice(at + 1).trim()
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1)
    data[line.slice(0, at).trim()] = value
  }
  return { data, body: src.slice(m[0].length) }
}

function flag(data: Record<string, string>, key: string, file: string) {
  const v = data[key]
  if (v === undefined || v === '') return false
  if (v === 'true' || v === 'false') return v === 'true'
  fail(file, `"${key}" must be true or false, not "${v}"`)
}

function readNotes(dir: string, root: string, dev: boolean): NoteData[] {
  if (!existsSync(dir)) return []
  const notes: NoteData[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue
    const file = relative(root, join(dir, name))
    const slug = name.slice(0, -3)
    if (!SLUG.test(slug)) fail(file, 'the filename becomes the link (#notes/<name>): use lowercase letters, numbers and hyphens only')
    const { data, body } = frontMatter(readFileSync(join(dir, name), 'utf8'), file)
    const title = data.title?.trim()
    if (!title) fail(file, 'missing "title" in the front matter')
    const date = data.date?.trim() ?? ''
    if (!date) fail(file, 'missing "date" in the front matter (YYYY-MM-DD, like 2026-11-28, optionally with a time: 2026-11-28 4:40PM)')
    const dm = date.match(DATE)
    const real = dm && new Date(Date.UTC(+dm[1]!, +dm[2]! - 1, +dm[3]!))
    if (!dm || !real || real.getUTCMonth() !== +dm[2]! - 1 || real.getUTCDate() !== +dm[3]!) fail(file, `"date" must be a real date written YYYY-MM-DD, optionally with a time like 4:40PM, not "${date}"`)
    let time: string | null = null
    if (dm[4] !== undefined) {
      let h = +dm[4], m = +dm[5]!
      const half = dm[6]?.toLowerCase()
      if (m > 59 || (half ? h < 1 || h > 12 : h > 23)) fail(file, `"${date}" has a time that doesn't exist (use 1:00–12:59 with AM/PM, or 0:00–23:59)`)
      if (half === 'pm' && h < 12) h += 12
      if (half === 'am' && h === 12) h = 0
      time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
    const draft = flag(data, 'draft', file)
    const sample = flag(data, 'sample', file)
    // drafts and the seeded samples stay on your computer
    if (!dev && (draft || sample)) continue
    notes.push({ slug, title, date: `${dm[1]}-${dm[2]}-${dm[3]}`, time, html: md.parse(body.trim()) as string, draft, sample })
  }
  // newest first (the board's left end); posts from the same moment by name, so the order never shuffles
  const when = (n: NoteData) => `${n.date} ${n.time ?? '00:00'}`
  return notes.sort((a, b) => (when(a) === when(b) ? a.slug.localeCompare(b.slug) : when(a) < when(b) ? 1 : -1))
}

export default defineNuxtModule({
  meta: { name: 'notes' },
  setup(_, nuxt) {
    const root = nuxt.options.rootDir
    const dir = join(root, 'content', 'notes')
    const dev = nuxt.options.dev

    addVitePlugin({
      name: 'notes',
      resolveId: (id) => (id === ID ? RESOLVED : undefined),
      load(id) {
        if (id !== RESOLVED) return
        return `export const notes = ${JSON.stringify(readNotes(dir, root, dev))}\n`
      },
      // writing a post while `npm run dev` runs: the page reloads with it
      configureServer(server) {
        server.watcher.add(dir)
        const changed = (path: string) => {
          if (!path.startsWith(dir) || !path.endsWith('.md')) return
          const mod = server.moduleGraph.getModuleById(RESOLVED)
          if (mod) server.moduleGraph.invalidateModule(mod)
          server.ws.send({ type: 'full-reload' })
        }
        server.watcher.on('add', changed).on('change', changed).on('unlink', changed)
      },
    })

    addTypeTemplate({
      filename: 'types/notes.d.ts',
      getContents: () => `declare module '#notes' {
  export interface NoteData {
    slug: string
    title: string
    /** YYYY-MM-DD, a calendar date (no time zone). */
    date: string
    /** HH:MM on a 24-hour clock, or null when the post gives only a date. */
    time: string | null
    /** The post body as HTML, rendered from Markdown at build time. */
    html: string
    draft: boolean
    sample: boolean
  }
  /** Newest first. */
  export const notes: NoteData[]
}
`,
    })
  },
})
