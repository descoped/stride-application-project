import type { Metadata } from 'next'
import { DocPage, docMetadata } from '../../../../components/doc-page'
import { site } from '../../../../lib/krantho'

// One page for each file in docs/guides; any other address is not found
export const dynamicParams = false

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return site.params('guides')
}

interface Props {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return docMetadata('guides', (await params).slug)
}

export default async function Doc({ params }: Props): Promise<React.ReactElement> {
  return DocPage({ collection: 'guides', slug: (await params).slug })
}
