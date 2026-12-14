import { defineConfig } from 'orval';

// Client for apps/mobile and apps/admin, generated from openapi.json
// (exported by `pnpm --filter @elastica/api openapi`). No hand-written fetch calls.
export default defineConfig({
  elastica: {
    input: { target: './openapi.json' },
    output: {
      mode: 'tags-split',
      target: './src/generated/endpoints.ts',
      schemas: './src/generated/model',
      client: 'react-query',
      httpClient: 'fetch',
      clean: true,
      override: {
        mutator: { path: './src/http.ts', name: 'apiFetch' },
        query: { useQuery: true, useMutation: true, signal: true },
      },
    },
  },
});
