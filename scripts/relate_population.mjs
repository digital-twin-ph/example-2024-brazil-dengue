// EACH MUNICIPALITY'S POPULATION BROUGHT BESIDE ITS CASES BY RELATE, NOT STACKED BY APPEND ROWS (2026-12-09, Fieldwork
// 0.222.0; a second review of Fieldwork's PR #39). Two workflows stacked the cases table and the population table with
// Append rows, and Rate read each municipality's cases and population as one record because the two files shared its
// key. Append rows now keeps the records of two files apart, as stacking means; pairing columns by a key is a join, and
// Relate a column from another table does it, saying what did not match.
//
// Changes fieldwork-project.json.gz as it stands; run once. "Where was incidence highest?" is run headless; the sixth
// workflow's Append rows and Rate are the same steps on the same table, and its satellite files are read live only
// with LIVE=1. ONLY=1 runs it and prints without writing.
//
// node scripts/relate_population.mjs <a Fieldwork checkout, built>
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync, gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {join, dirname} from 'node:path';

const [fieldwork] = process.argv.slice(2);
if (!fieldwork) throw new Error('Give the path of a built Fieldwork checkout.');
const from = path => import(pathToFileURL(join(fieldwork, 'build', path)).href);
const root = join(dirname(new URL(import.meta.url).pathname), '..');
const {executeWorkflow, validateWorkflow} = await from('core.js');
const {syncProjectManifest} = await from('project-manifest.js');
const {fetchRemoteTable} = await from('remote-table.js');
const {tableFromFetched} = await from('data-table-ui.js');
// A table the project keeps as a link is fetched for the run, as Fieldwork fetches it; the file keeps the link.
const fetched = async w => { for (const n of w.nodes) { const q = n.params;
  if (n.type !== 'table_input' || !q.remote || q.data?.rows?.length) continue;
  const read = await tableFromFetched(await fetchRemoteTable(q.remote), {keys: q.keys, valueField: q.valueField, unit: q.unit,
    ...(q.wide ? {wide: q.wide} : {}), primaryKey: q.data.primaryKey, secondaryKeys: q.data.secondaryKeys});
  q.data = {...read.data, ...(q.data.source ? {source: q.data.source} : {})}; } return w; };

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
let changed = 0;
for (const {document: w} of bundle.workflows) {
  const append = w.nodes.find(n => n.type === 'append_rows');
  if (!append) continue;
  const into = w.edges.filter(e => e.to === append.id);
  const second = into.find(e => e.port === 'records_2');
  if (!second || !w.edges.some(e => e.from === append.id && w.nodes.find(n => n.id === e.to)?.type === 'rate')) continue;
  append.type = 'relate_table';
  append.params = {label: 'Population beside the cases', on: 'municipio', bring: 'pop'};
  second.port = 'related';
  // A TABLE OUTPUT OF THE POPULATION, where the workflow had nothing to show before Relate: the manual runs once
  // there, so Relate's dialog has the tables to offer pop from, as the other workflows' manuals do.
  if (!w.nodes.some(n => n.type === 'table_output')) {
    const population = w.nodes.find(n => n.id === second.from);
    const shown = {type: 'table_output', id: 'table_output-1798200000000', x: population.x + 300, y: population.y + 130,
      params: {label: 'Population by municipality, 2024'}};
    w.nodes.push(shown);
    w.edges.push({id: 'e-1798200001000', from: population.id, to: shown.id, port: 'table'});
  }
  syncProjectManifest(w, true);
  validateWorkflow(w);
  changed++;
  const live = w.nodes.some(n => n.type === 'search_satellite_catalog');
  if (live && !process.env.LIVE) { console.log(`changed, not run (satellite files; LIVE=1 to run): ${w.name}`); continue; }
  const run = await executeWorkflow(await fetched(structuredClone(w)), async () => readiness(w.nodes.filter(n => n.type === 'study_area').map(n => n.id)));
  const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
  if (failed) throw new Error(`${w.name}: ${failed}`);
  const rate = run.receipts.find(r => r.nodeId.startsWith('rate-'));
  console.log(`changed and run: ${w.name}\n  ${rate?.method ?? ''}`);
}
if (changed !== 2) throw new Error(`Expected two workflows to change, found ${changed}.`);
if (process.env.ONLY) { console.log('ONLY set: the file was not written.'); process.exit(0); }
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
