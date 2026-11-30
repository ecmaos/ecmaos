import { defineConfig } from 'cf/config'

// A Worker with no code: Workers static assets serve core/kernel/dist (see wrangler.config.ts) and apply its _headers file.
// `--mode staging` deploys the same site as a second Worker, ecmaos-staging, on its own workers.dev address, with no
// route on the production Worker or any custom domain, so a deployment can be tried before a release is cut
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === 'staging' ? 'ecmaos-staging' : 'ecmaos',
    compatibilityDate: '2026-10-06',
    workersDev: true
  }
}))
