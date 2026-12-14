// Exports every models/*.irsm to public/models/*.glb using the IronSmith CLI.
// Usage: npm run models            (all models)
//        npm run models -- blob    (just models/blob.irsm)
// Each model can set its mesh detail with a line `// export-res: N`
// (cells across its longest side); RES=N overrides it for every model.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, basename } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const srcDir = join(root, 'models');
const outDir = join(root, 'public', 'models');
const only = process.argv.slice(2);
const resFor = (file) => {
  if (process.env.RES) return process.env.RES;
  const m = readFileSync(file, 'utf8').match(/\/\/\s*export-res:\s*(\d+)/);
  return m ? m[1] : '64';
};

const files = readdirSync(srcDir)
  .filter((f) => f.endsWith('.irsm'))
  .filter((f) => only.length === 0 || only.includes(basename(f, '.irsm')));

let failed = 0;
for (const f of files) {
  const out = join(outDir, basename(f, '.irsm') + '.glb');
  const r = spawnSync('ironsmith', ['export', join(srcDir, f), '-o', out, '--res', resFor(join(srcDir, f))], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) failed++;
}
// Shrink what was just exported (16-bit positions, 8-bit normals; see compact-glb.mjs).
const exported = files.map((f) => join(outDir, basename(f, '.irsm') + '.glb'));
spawnSync('node', [join(root, 'scripts', 'compact-glb.mjs'), ...exported], { stdio: 'inherit' });
process.exit(failed ? 1 : 0);
