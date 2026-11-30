// Builds the single-file game: inlines src/engine.js into src/shell.html -> index.html
// Usage: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const shell = readFileSync(new URL('./src/shell.html', import.meta.url), 'utf8');
const engine = readFileSync(new URL('./src/engine.js', import.meta.url), 'utf8');
if (!shell.includes('/*ENGINE*/')) throw new Error('src/shell.html is missing the /*ENGINE*/ placeholder');
writeFileSync(new URL('./index.html', import.meta.url), shell.replace('/*ENGINE*/', () => engine));
console.log('Built index.html');
