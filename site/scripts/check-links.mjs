// Checks the built site (out/) before it is published: every link to a page of the site and every #anchor leads to a
// page and a heading that exist, and every link to a file of the repository on GitHub names a file that exists in the
// checkout. Exits with 1 and lists what is broken. Run after `pnpm build`, from site/.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const OUT = 'out'
const REPOSITORY = 'https://github.com/descoped/stride-application-project/blob/master/'

const pages = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (name.endsWith('.html')) pages.push(path)
  }
}
walk(OUT)

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
const ids = new Map(pages.map((page) => [page, new Set([...readFileSync(page, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]))

const broken = []
for (const page of pages) {
  for (const [, raw] of readFileSync(page, 'utf8').matchAll(/href="([^"]+)"/g)) {
    const href = decode(raw)
    if (href.startsWith(REPOSITORY)) {
      const file = href.slice(REPOSITORY.length).split('#')[0]
      if (!existsSync(join('..', file))) broken.push(`${page}: ${href}`)
      continue
    }
    if (/^([a-z][a-z0-9+.-]*:)/i.test(href) || href.startsWith('/_next/') || href.startsWith('/icon.svg')) continue
    const [path, anchor] = href.split('#')
    // An absolute path is under out/; a relative one is resolved against the page's own folder
    const base = path.startsWith('/') ? OUT : dirname(page)
    const target = path === '' ? page : join(base, path, path.endsWith('/') ? 'index.html' : '')
    if (!existsSync(target) || statSync(target).isDirectory()) broken.push(`${page}: ${href}`)
    else if (anchor && !(ids.get(target) ?? new Set()).has(anchor)) broken.push(`${page}: ${href}`)
  }
}

if (broken.length > 0) {
  console.error(`${broken.length} broken links:\n${broken.join('\n')}`)
  process.exit(1)
}
console.log(`${pages.length} pages, every link resolves`)
