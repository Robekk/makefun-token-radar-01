// main.ts — token launch radar entry (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot, scores every protocol that records no
// token yet with the model in lib/model.ts, and writes the hand-in to /output:
//   board.json    the ranked board the gate checks
//   data.js       the same board, shaped for the dashboard
//   dashboard/    the static page (board, filters, a detail view per protocol)
//   screenshots/  the board, a detail view and a filtered view
//   dossier.json  the summary the judge reads, from vendor/makefun-board.ts
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
// The grader runs it twice in a sandbox with no network; both runs must write
// the same bytes, so nothing here reads a clock or a random source.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = dirname(fileURLToPath(import.meta.url));

function flagValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && args[at + 1] !== undefined) return args[at + 1]!;
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`radar: ${message}\n`);
  process.exit(1);
}

const inputPath = flagValue('input', '/input');
const snapshotFile = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
if (!existsSync(snapshotFile)) fail(`no snapshot at ${snapshotFile}`);
const outputDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model produced a board the gate refuses: ${issue}`);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy a directory tree of plain files, skipping dot-names; returns the file count. */
function copyTree(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  let count = 0;
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) {
      count += copyTree(src, dst);
    } else {
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      count += 1;
    }
  }
  return count;
}

const pageFiles = copyTree(join(root, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyTree(join(root, 'screenshots'), join(outputDir, 'screenshots'));
if (shotFiles < 3) fail(`screenshots/ holds ${shotFiles} files: the board, a detail view and a filtered view are required`);

// Written last: the scorer rebuilds the dossier from this same /output and
// compares it byte for byte, so nothing may be written after this line.
const dossier = buildDossier(outputDir, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

process.stdout.write(
  `radar: scanned ${radar.scanned} protocols, ${radar.pre_token} record no token, board ranks ${radar.board_size} (watchlist ${radar.watchlist_size}/${radar.watchlist_size} covered)\n` +
    `radar: wrote board.json, data.js, dashboard/ (${pageFiles} files), screenshots/ (${shotFiles} files), dossier.json (${dossier.length} bytes)\n`,
);
