import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/**
 * Builds the extension into `outdir`.
 * The tests pass the API addresses and `extraMatches` to point a separate build at a local stand-in.
 */
export async function buildExtension({ outdir = 'dist', claudeApi = 'https://api.anthropic.com', openRouterApi = 'https://openrouter.ai/api', extraMatches = [] } = {}) {
  await mkdir(outdir, { recursive: true });
  await build({
    entryPoints: ['src/background.js', 'src/content.js', 'src/popup.js', 'src/options.js'],
    outdir,
    bundle: true,
    format: 'iife',
    target: 'chrome120',
    define: { __CLAUDE_API__: JSON.stringify(claudeApi), __OPENROUTER_API__: JSON.stringify(openRouterApi) },
  });
  for (const file of ['popup.html', 'options.html', 'ui.css', 'icon.svg', 'icons']) await cp(`src/${file}`, `${outdir}/${file}`, { recursive: true });

  const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
  manifest.host_permissions.push(...extraMatches);
  manifest.content_scripts[0].matches.push(...extraMatches);
  await writeFile(`${outdir}/manifest.json`, JSON.stringify(manifest, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildExtension();
  console.log('Built. Load the "dist" folder in chrome://extensions.');
}
