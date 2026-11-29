const esbuild = require('esbuild')

esbuild.build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  sourcemap: true,
  platform: 'neutral',
  format: 'esm',
  outfile: 'dist/index.js',
  external: ['node:*']
}).catch(() => process.exit(1))
