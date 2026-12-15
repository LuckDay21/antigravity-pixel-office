import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from '../server/node_modules/esbuild/lib/main.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const entry = path.join(__dirname, 'src', 'main.js');
const templatePath = path.join(__dirname, 'template.html');
const outPath = path.join(__dirname, 'dist', 'app.html');

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: 'iife',
  write: false,
  target: ['es2020'],
  nodePaths: [path.resolve(__dirname, '..', 'server', 'node_modules')],
});

const bundledJs = result.outputFiles[0].text;
const template = fs.readFileSync(templatePath, 'utf8');
// Escape </script> inside bundled JS and use replacer function so $&, $', $` are NEVER expanded
const safeJs = bundledJs.replace(/<\/script>/gi, '<\\/script>');
// Verify bundled JS parses cleanly before emitting HTML
new Function(safeJs);
const finalHtml = template.replace('<!-- INLINE_SCRIPT -->', () => `<script>${safeJs}</script>`);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, finalHtml, 'utf8');

const sizeKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built ${outPath} (${sizeKb} KiB)`);
