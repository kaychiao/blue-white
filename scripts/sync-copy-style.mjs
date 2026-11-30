import {readFile,writeFile} from 'node:fs/promises';
const style=await readFile(new URL('../content/style.md',import.meta.url),'utf8');
await writeFile(new URL('../lib/copy/style.mjs',import.meta.url),'// Synced from content/style.md by scripts/sync-copy-style.mjs.\nexport default '+JSON.stringify(style)+';\n');
