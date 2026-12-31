import 'server-only';
import {
  ApiRequestError,
  configureApiClient,
  contentAppConfig,
  contentClassTypes,
  contentLegal,
} from '@elastica/api-client';
import type { LEGAL_KINDS, Locale } from '@elastica/shared';

// Data of the studio's public pages: read by the Next.js server from the public API.

const API = () =>
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export type LegalKind = (typeof LEGAL_KINDS)[number];
export type PageProps = { searchParams: Promise<{ lang?: string | string[] }> };

export async function pageLocale({ searchParams }: PageProps): Promise<Locale> {
  return (await searchParams).lang === 'kk' ? 'kk' : 'ru';
}

const setup = () => configureApiClient({ baseUrl: API().replace(/\/$/, '') });

/** null = the studio has not published this text yet. */
export async function loadLegal(kind: LegalKind) {
  setup();
  try {
    return (await contentLegal(kind, { cache: 'no-store' })).data;
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) return null;
    throw err;
  }
}

export async function loadStudio() {
  setup();
  const [config, classTypes] = await Promise.all([
    contentAppConfig({ cache: 'no-store' }),
    contentClassTypes({ cache: 'no-store' }),
  ]);
  return { config: config.data, classTypes: classTypes.data };
}
