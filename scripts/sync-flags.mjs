import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const countriesPath = path.join(projectRoot, 'src', 'data', 'countries.ts');
const flagIconsRoot = path.join(projectRoot, 'node_modules', 'flag-icons', 'flags');
const out4x3Dir = path.join(projectRoot, 'public', 'flags', '4x3');
const out1x1Dir = path.join(projectRoot, 'public', 'flags', '1x1');

const source = fs.readFileSync(countriesPath, 'utf8');
const codeMatches = [...source.matchAll(/code:\s*'([a-z]{2})'/g)].map((m) => m[1]);
const uniqueCodes = [...new Set(codeMatches)];

if (uniqueCodes.length !== 197) {
  console.error(`Expected 197 unique country codes in countries.ts, found ${uniqueCodes.length}`);
  process.exit(1);
}

if (!fs.existsSync(flagIconsRoot)) {
  console.error(`Missing flag-icons directory at ${flagIconsRoot}. Run npm install first.`);
  process.exit(1);
}

fs.mkdirSync(out4x3Dir, { recursive: true });
fs.mkdirSync(out1x1Dir, { recursive: true });

const missing = [];
for (const code of uniqueCodes) {
  const src4x3 = path.join(flagIconsRoot, '4x3', `${code}.svg`);
  const dst4x3 = path.join(out4x3Dir, `${code}.svg`);
  if (!fs.existsSync(src4x3)) {
    missing.push(`4x3/${code}.svg`);
  } else {
    fs.copyFileSync(src4x3, dst4x3);
  }
}

for (const squareCode of ['ch', 'va']) {
  const src1x1 = path.join(flagIconsRoot, '1x1', `${squareCode}.svg`);
  const dst1x1 = path.join(out1x1Dir, `${squareCode}.svg`);
  if (!fs.existsSync(src1x1)) {
    missing.push(`1x1/${squareCode}.svg`);
  } else {
    fs.copyFileSync(src1x1, dst1x1);
  }
}

if (missing.length > 0) {
  console.error(`Missing SVG assets in flag-icons: ${missing.join(', ')}`);
  process.exit(1);
}

console.log(`Synced ${uniqueCodes.length} 4x3 flags + 2 square (1x1) flags to public/flags.`);
