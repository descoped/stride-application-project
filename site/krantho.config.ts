import { defineKranthoConfig } from '@krantho/config'

const description =
  'A small Java 25 application stack for REST services: Jetty, Jersey and HK2 behind a lifecycle you start from ' +
  'your own main method, layered configuration with declared keys, and tests against a real started server.'

/**
 * The site of Stride: a landing page and the documentation. The documentation pages are the markdown files in
 * ../docs, the same files GitHub shows in the repository. The Pages workflow sets KRANTHO_SITE_BASE_URL to the
 * address Pages serves the site at; its path is the path every page is served under.
 */
export default defineKranthoConfig({
  site: {
    domain: 'localhost',
    name: 'Stride',
    description,
    language: 'en',
    baseUrl: 'http://localhost:3000',
  },
  // The folder whose git history dates each page
  paths: { contentDir: '../docs' },
  // The markdown files are the content: no database, every page written at build
  persistence: { provider: 'filesystem' },
  cache: { pages: 'none' },
  // The docs hold Java annotations such as @Path and @Inject: no @field substitution
  content: { atNotation: false },
  // The structured data each page carries
  seo: {
    identity: 'SoftwareApplication',
    // What the site is about, with only what the repository says; on every page's graph
    site: {
      entities: [
        {
          '@type': 'SoftwareApplication',
          properties: {
            name: 'Stride',
            description,
            applicationCategory: 'DeveloperApplication',
            // maven.compiler.release is 25 (stride-application-parent/pom.xml)
            operatingSystem: 'Any with Java 25 or later',
            programmingLanguage: 'Java',
            license: 'https://www.apache.org/licenses/LICENSE-2.0',
            author: { '@type': 'Organization', name: 'Descoped', url: 'https://descoped.io' },
          },
        },
      ],
    },
    collections: { docs: ['TechArticle'], modules: ['TechArticle'] },
  },
})
