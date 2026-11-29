#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildGoetheList, parseAlphabeticalList } from './goethe-list-parser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  console.error('Usage: node tools/pdf-to-list.mjs <goethe-wortliste.pdf> <A1|A2|B1> [output.json] [--inspect]');
  console.error('Requires the Poppler `pdftotext` command. Outputs are restricted to ./imports/.');
}

function showRawSample(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((line) => line.trim()).slice(0, 30);
  console.log('\n=== RAW EXTRACTED TEXT: FIRST 30 NON-EMPTY LINES ===');
  lines.forEach((line, index) => console.log(`${String(index + 1).padStart(2, '0')}: ${line}`));
  console.log('=== END RAW SAMPLE ===\n');
}

function randomSample(words, count = 30) {
  const copy = [...words];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function convertPdf({ inputPath, level, outputPath, inspectOnly = false }) {
  if (!['A1', 'A2', 'B1'].includes(level)) throw new Error('Level must be A1, A2, or B1.');
  const extracted = spawnSync('pdftotext', ['-layout', inputPath, '-'], { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024 });
  if (extracted.error) throw new Error(`Cannot run pdftotext. Install Poppler first (macOS: brew install poppler; Debian/Ubuntu: sudo apt install poppler-utils). ${extracted.error.message}`);
  if (extracted.status !== 0 || !extracted.stdout.trim()) throw new Error(`pdftotext failed: ${extracted.stderr || 'no text extracted'}`);

  // The inspection pass stops after the raw sample so it can be checked before parsing.
  showRawSample(extracted.stdout);
  if (inspectOnly) return { inspected: true, rawText: extracted.stdout };
  const { words, failed, candidateLines } = parseAlphabeticalList(extracted.stdout, level);
  const failRate = candidateLines ? failed.length / candidateLines : 1;
  const counts = words.reduce((acc, word) => { const key = word.pos || 'unclear'; acc[key] = (acc[key] || 0) + 1; return acc; }, {});
  console.log(`Total entries: ${words.length}`);
  console.log(`Entries per POS: ${JSON.stringify(counts)}`);
  console.log(`Entries with article: ${words.filter((word) => word.article).length}`);
  console.log(`Candidate lines not parsed: ${failed.length}/${candidateLines} (${(failRate * 100).toFixed(2)}%)`);
  if (failed.length) console.log(`Unparsed lines:\n${failed.map((line) => `  - ${line}`).join('\n')}`);
  console.log('\n=== 30 RANDOM PARSED ENTRIES FOR REVIEW ===');
  randomSample(words).forEach((word, index) => console.log(`${index + 1}. ${JSON.stringify(word)}`));
  console.log('=== END PARSED SAMPLE ===\n');

  if (failRate > 0.03) throw new Error('More than 3% of candidate entries failed parsing. No output was written; review the PDF text and parser first.');
  if (!words.length) throw new Error('No entries were parsed. No output was written.');

  const resolvedOutput = path.resolve(outputPath || path.join(ROOT, 'imports', `goethe-${level.toLowerCase()}.json`));
  const importRoot = path.resolve(ROOT, 'imports') + path.sep;
  if (!resolvedOutput.startsWith(importRoot)) throw new Error(`Output must be inside ${path.join(ROOT, 'imports')}/`);
  mkdirSync(path.dirname(resolvedOutput), { recursive: true });
  writeFileSync(resolvedOutput, `${JSON.stringify(buildGoetheList(level, words), null, 2)}\n`, 'utf8');
  console.log(`Wrote ${words.length} entries to ${resolvedOutput}`);
  return { words, failed, candidateLines, outputPath: resolvedOutput };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const inputPath = args[0];
  const level = args[1];
  const inspectOnly = args.includes('--inspect');
  const outputPath = args.slice(2).find((arg) => !arg.startsWith('--'));
  if (!inputPath || !level) { usage(); process.exitCode = 2; }
  else {
    try { convertPdf({ inputPath, level: level.toUpperCase(), outputPath, inspectOnly }); }
    catch (error) { console.error(`Conversion stopped: ${error.message}`); process.exitCode = 1; }
  }
}
