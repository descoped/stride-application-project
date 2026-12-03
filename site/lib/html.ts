import { posix } from 'node:path'
import GithubSlugger from 'github-slugger'
import { createHighlighter, type Highlighter } from 'shiki'

/** Where a file of the repository is shown on GitHub */
const REPOSITORY = 'https://github.com/descoped/stride-application-project/blob/master/'

/** One entry of a page's contents: a `##` or `###` heading */
export interface TocEntry {
  id: string
  text: string
  level: 2 | 3
}

const decode = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The languages of the code blocks in the documentation, and the name each is labelled with */
const languages: Record<string, string> = {
  java: 'Java',
  xml: 'XML',
  properties: 'Properties',
  json: 'JSON',
  yaml: 'YAML',
  sh: 'Shell',
  console: 'Console',
  http: 'HTTP',
}

// Shiki's name of a language, where it differs
const grammarOf: Record<string, string> = { console: 'shellsession' }

// One highlighter for the whole build: loading the grammars and the themes is the slow part
let highlighter: Promise<Highlighter> | undefined
function getHighlighter(): Promise<Highlighter> {
  highlighter ??= createHighlighter({
    themes: ['github-light', 'github-dark'],
    langs: [...new Set(Object.keys(languages).map((lang) => grammarOf[lang] ?? lang))],
  })
  return highlighter
}

/**
 * A code block coloured as GitHub colours it, in both themes: each token carries its light and its dark colour as CSS
 * variables (`--shiki-light`, `--shiki-dark`), and the stylesheet picks one by the page's theme. A language that is
 * not known, and a block without one, is shown as plain text. The block is labelled with its language, and the page
 * adds a copy button to it. A block of HTTP is an answer, which scrolls when it is long; an answer, a console session
 * and a block of text wrap their lines. A block with a comment `<!-- label: ... -->` right before it
 * (`<!-- label: pom.xml -->`) is labelled with that text instead, saying what the block is for rather than what
 * language it is in.
 */
async function highlight(lang: string, escaped: string, title?: string): Promise<string> {
  const code = decode(escaped).replace(/\n$/, '')
  const label = languages[lang]
  const pre = label
    ? (await getHighlighter()).codeToHtml(code, {
        lang: grammarOf[lang] ?? lang,
        themes: { light: 'github-light', dark: 'github-dark' },
        defaultColor: false,
      })
    : `<pre class="shiki"><code>${escape(code)}</code></pre>`
  // An answer can be long: the page shows it in an area of its own height that scrolls. An answer, a console session
  // and a block of text (a message, a log) wrap their long lines; code keeps its lines and scrolls sideways.
  const kind = lang === 'http' ? ' code-answer code-wrap' : lang === 'console' || !label ? ' code-wrap' : ''
  return `<div class="code-block${kind}"><div class="code-head"><span class="code-lang">${title ? escape(decode(title)) : (label ?? 'Text')}</span></div>${pre}</div>`
}

/** Replaces each match of a pattern by what an async function makes of it */
async function replaceAsync(
  text: string,
  pattern: RegExp,
  replace: (...groups: string[]) => Promise<string>,
): Promise<string> {
  const parts: Promise<string>[] = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    parts.push(Promise.resolve(text.slice(last, match.index)), replace(...match))
    last = (match.index ?? 0) + match[0].length
  }
  parts.push(Promise.resolve(text.slice(last)))
  return (await Promise.all(parts)).join('')
}

/**
 * The HTML of a page as krantho renders its markdown, made ready to show:
 *
 * - every heading gets the id GitHub gives it (github-slugger, the algorithm GitHub uses), so a link such as
 *   `modules/core.md#run-levels` leads to the same place on the site as on GitHub;
 * - every code block is coloured by its language when the site is built (`highlight`);
 * - the `##` and `###` headings are listed as the page's contents;
 * - the code in a table's first column wraps between its words only (`wholeNames`);
 * - a relative link to a file outside the documentation (source code, `CHANGELOG.md`, a POM) leads to that file on
 *   GitHub, as it does when the page is read there (`folder` is the page's folder in the repository).
 */
export async function prepareHtml(
  source: string,
  folder: string,
): Promise<{ html: string; toc: TocEntry[] }> {
  const slugger = new GithubSlugger()
  const toc: TocEntry[] = []
  let html = source.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_, level: string, inner: string) => {
    const text = decode(inner.replace(/<[^>]+>/g, ''))
    const id = slugger.slug(text)
    if (level === '2' || level === '3') toc.push({ id, text, level: Number(level) as 2 | 3 })
    return `<h${level} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${level}>`
  })
  html = html.replace(/href="([^"]*)"/g, (whole, href: string) =>
    /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(href) ? whole : `href="${REPOSITORY}${posix.normalize(posix.join(folder, href))}"`,
  )
  html = wholeNames(html)
  html = await highlightCode(html)
  return { html, toc }
}

/**
 * The code in a table's first column is a name (a key, a kind, a type, an option) or a signature or message made of
 * names: each of its words is kept whole (`.word`, which does not wrap), and it wraps only between them. The text is
 * unchanged, so it copies as written.
 */
function wholeNames(html: string): string {
  return html.replace(/(<tr>\s*<t[dh][^>]*>)([\s\S]*?)(<\/t[dh]>)/g, (_, open: string, cell: string, close: string) => {
    const words = cell.replace(/<code>([^<]*)<\/code>/g, (_whole, text: string) => {
      const kept = text
        .split(' ')
        .map((word) => (word ? `<span class="word">${word}</span>` : word))
        .join(' ')
      return `<code>${kept}</code>`
    })
    return open + words + close
  })
}

/** The code blocks of a piece of HTML, coloured by `highlight`; for the documentation pages and the landing page */
export async function highlightCode(html: string): Promise<string> {
  return replaceAsync(
    html,
    /(?:<!--\s*label:\s*([^<>]*?)\s*-->\s*)?<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_, title = '', lang = '', code = '') => highlight(lang, code, title || undefined),
  )
}
