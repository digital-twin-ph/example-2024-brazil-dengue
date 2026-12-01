// TERRA'S FILES ONLY, WHERE ONLY TERRA IS KEPT (2026-12-01, Fieldwork 0.211.0).
//
// The practitioner, 2026-12-01, on "Across sixteen years, did warmer ground weeks earlier go with more cases?":
// "This workflow is still slow." Its Sample a raster read 2,891 MODIS files, 1,448 from Terra and 1,443 from Aqua, and
// the step after it, Select rows by value, keeps Terra's rows only: every Aqua file was read and set aside. So were
// 90 of the 180 files in "Did warmer ground weeks earlier go with more cases?" and in "Is the ground cooler where the
// land is higher?". Each file's rows are read on their own, so Terra's rows are the same whether Aqua's were read.
//
// In those three workflows, Search a satellite catalog keeps Terra's items only. "How hot was the ground in each
// municipality?" keeps both, since its chart sets Terra against Aqua. Select rows by value stays, saying which satellite
// the workflow uses. The three are then run headless, and the file is written only if each finishes.
//
// node scripts/keep_terra_files.mjs <a Fieldwork checkout, built>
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

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const platformOf = item => item.platform ?? item.properties?.platform ?? (/MOD/.test(item.id) ? 'terra' : /MYD/.test(item.id) ? 'aqua' : '');

const changed = [];
for (const w of bundle.workflows) {
  const doc = w.document, by = Object.fromEntries(doc.nodes.map(n => [n.id, n]));
  for (const sample of doc.nodes.filter(n => n.type === 'sample_raster')) {
    const after = doc.edges.filter(e => e.from === sample.id).map(e => by[e.to]);
    const onlyTerra = after.length > 0 && after.every(n => n.type === 'select_rows' && n.params.keyColumn === 'platform'
      && n.params.values.length === 1 && n.params.values[0] === 'terra');
    if (!onlyTerra) continue;
    const search = by[doc.edges.find(e => e.to === sample.id && e.port === 'files').from];
    const items = new Map(search.params.search.items.map(i => [i.id, i]));
    const before = search.params.kept.length;
    search.params.kept = search.params.kept.filter(id => platformOf(items.get(id)) === 'terra');
    console.log(`${doc.name}: ${before} files kept, now ${search.params.kept.length}, Terra's`);
    changed.push(w);
  }
}

// THE TABLES THIS EXAMPLE FETCHES, for the check run only, as build_project.mjs fetches them.
const fetched = new Map();
async function withRows(document) {
  const copy = structuredClone(document);
  for (const node of copy.nodes) {
    if (node.type !== 'table_input' || !node.params.remote || node.params.data?.rows?.length) continue;
    const url = node.params.remote.url;
    if (!fetched.has(url)) fetched.set(url, await fetchRemoteTable(node.params.remote));
    const p = node.params;
    const read = await tableFromFetched(fetched.get(url), {keys: p.keys, valueField: p.valueField, unit: p.unit, ...(p.wide ? {wide: p.wide} : {}),
      primaryKey: p.data.primaryKey, secondaryKeys: p.data.secondaryKeys});
    node.params.data = {...read.data, ...(p.data.source ? {source: p.data.source} : {})};
  }
  return copy;
}
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
for (const w of changed) {
  syncProjectManifest(w.document, true);
  validateWorkflow(w.document);
  const t0 = Date.now();
  const run = await executeWorkflow(await withRows(w.document), async () => readiness(w.document.nodes.filter(n => n.type === 'study_area').map(n => n.id)));
  const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
  if (failed) throw new Error(`${w.document.name}: ${failed}`);
  const sample = w.document.nodes.find(n => n.type === 'sample_raster' && n.params.source === 'satellite-files' && n.params.layer !== 'surface');
  console.log(`ran in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${w.document.name}; sampled rows ${run.tables[sample.id]?.rows.length}`);
}
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(JSON.stringify(bundle)));
console.log('wrote fieldwork-project.json.gz');
