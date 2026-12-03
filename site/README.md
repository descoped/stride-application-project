# The site of Stride

The site that GitHub Pages serves at <https://stride.descoped.io/>: a landing page, and the documentation in `../docs`
as pages. It is a static site made with [krantho](https://krantho.com) and Next.js; nothing of it runs on a server.

```sh
cd site
pnpm install
pnpm dev       # http://localhost:3000, read again when a file changes
pnpm build     # the whole site, as static files in out/
pnpm check-links   # every link of out/ leads to a page, a heading or a file of the repository that exists
```

The build reads the Markdown files as they are in the working tree. `.github/workflows/pages.yml` builds the site and
publishes it when `docs/`, `site/` or the workflow changes on `master`; on a pull request that changes them, it builds
the site and checks its links without publishing.

## Where the pages come from

| Address | From |
|---|---|
| `/` | `content/landing/home.md`: the hero is its front matter, and each `##` section of the body is a row of the page, in the order the collection's section contract gives (`krantho.collections.ts`). A section's text stands beside its code blocks; the `###` headings of a section are its columns; "What it is for" and "What it is not" share a row |
| `/docs/` | `../docs/README.md` |
| `/docs/<name>/` | `../docs/<name>.md` |
| `/docs/modules/<name>/` | `../docs/modules/<name>.md` |

Each folder of `docs/` is a collection of its own (`krantho.collections.ts`), because a collection reads one folder.
Every page in `docs/` starts with front matter: `title` (the name in the sidebar and the browser tab), `description`
(the page's description for search engines, `llms.txt` and the sitemap) and `order` (its place in the sidebar's
group). The `# Title` of the file is the heading of the page.

## What the site adds to the Markdown

- A link to another file of `docs/` (`modules/core.md#run-levels`) becomes that page's address, under the path the
  site is served under. krantho does this.
- A link to a file outside `docs/` (source code, `CHANGELOG.md`, a POM) leads to the file on GitHub, as it does when
  the page is read there (`lib/html.ts`).
- The code in a table's first column, which names things (a key, a class, a method), keeps each of its words whole
  and wraps only between them (`lib/html.ts`, `wholeNames`), so a name is never broken across lines; on a phone the
  other columns keep a readable width, and a table that needs more scrolls sideways.
- Every heading gets the id GitHub gives it (`lib/html.ts`, with `github-slugger`), so a link to a section leads to
  the same place on the site as on GitHub. The `##` and `###` headings are the page's contents, beside it.
- Every code block is coloured by its language when the site is built, with Shiki in GitHub's light and dark themes
  (`lib/html.ts`), so the page sends no script for it. A bar above the block names the language (a block without one
  is "Text"), and holds a button that copies the code (`components/code-copy.tsx`); of a console session (a
  `console` block) it copies the commands only. On the landing page, a comment `<!-- label: ... -->` before a block
  names it instead.
- As the reader scrolls, the address follows the heading in view, so it can be bookmarked or shared as it stands, and
  "On this page" marks that heading (`components/section-hash.tsx`). The address is replaced, never added, so Back
  leaves the page.

## Look

The tokens of colour, type and space are in `app/globals.css`, once for light and once for dark. The theme follows
the system until the reader picks light or dark with the button in the header; the choice is kept in the browser
and set before the page is painted. The mark in the header and the tab icon (`app/icon.svg`) is Descoped's, `|>o|`,
drawn as shapes in `components/brand.tsx`.
