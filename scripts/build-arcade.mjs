import { build } from 'esbuild';

// These bundles are committed so the static site runs without a build server.
await build({
  stdin: {
    contents: "export {createClient} from '@supabase/supabase-js';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  legalComments: 'eof',
  outfile: 'js/arcade-platform/vendor.js',
});

// Shared validators import pure physics and math, without the renderer.
// Building validators does not enable database rollout, rewards or competitive rankings.
for (const name of ['golf-validator', 'driving-validator', 'game-validators']) {
  await build({
    entryPoints: [`games/shared/services/${name}.js`],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    outfile: `supabase/functions/arcade-api/${name}.js`,
  });
}
