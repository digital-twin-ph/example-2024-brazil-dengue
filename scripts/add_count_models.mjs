// POISSON, SCALED POISSON AND NEGATIVE BINOMIAL, SIDE BY SIDE (2026-12-20, Fieldwork 0.235, Regression 0.17.0). The
// fourth workflow fits one Poisson model per shift with intervals scaled for overdispersion. Beside it, the same models
// twice more: Poisson with its intervals unscaled, as if the weekly counts varied no more than Poisson allows, and
// negative binomial, which models the extra variation and states it as alpha and k = 1 / alpha. Each feeds its own
// table, so the three can be read against each other.
//
// Changes fieldwork-project.json.gz as it stands; run once. The satellite files are read live. ONLY=1 runs it and
// prints without writing.
//
// node scripts/add_count_models.mjs <a Fieldwork checkout, built>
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
// The cases table is kept in the project by its address and digest, not its rows, as Fieldwork saves it: read for the run.
const withRows = async w => { const c = structuredClone(w); for (const n of c.nodes) { const q = n.params;
  if (n.type !== 'table_input' || !q.remote || q.data?.rows?.length) continue;
  const read = await tableFromFetched(await fetchRemoteTable(q.remote), {keys: q.keys, valueField: q.valueField, unit: q.unit,
    ...(q.wide ? {wide: q.wide} : {}), primaryKey: q.data.primaryKey, secondaryKeys: q.data.secondaryKeys});
  q.data = {...read.data, ...(q.data.source ? {source: q.data.source} : {})}; } return c; };

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const entry = bundle.workflows.find(w => w.key === `${bundle.project.id}/w4`);
const four = structuredClone(entry.document);
const models = four.nodes.filter(n => n.type === 'regression');
if (models.length !== 1) throw new Error(`Expected the fourth workflow's one Regression, found ${models.length}.`);
const scaled = models[0];
if (scaled.params.errors !== 'overdispersed') throw new Error('The fourth workflow\'s Regression no longer scales its intervals.');
const lags = four.edges.find(e => e.to === scaled.id && e.port === 'records');
if (!lags) throw new Error('No table feeds the fourth workflow\'s Regression.');

let next = 0;
const stamp = () => 1799000000000 + (next++) * 1000;
const edge = (a, b, port) => four.edges.push({id: `e-${stamp()}`, from: a, to: b, port});
const add = (type, x, y, params) => { const n = {type, id: `${type}-${stamp()}`, x, y, params}; four.nodes.push(n); return n; };
// Below the lag chart's branch, in the same columns as the scaled model and its table.
const same = structuredClone(scaled.params);
const plain = add('regression', scaled.x, 520, {...same, label: 'Poisson, intervals unscaled', errors: 'wald'});
const negbin = add('regression', scaled.x, 760, {...same, label: 'Negative binomial', family: 'negbin', errors: 'wald'});
edge(lags.from, plain.id, 'records'); edge(lags.from, negbin.id, 'records');
const plainTable = add('table_output', scaled.x + 300, 520, {label: 'Every Poisson model, intervals unscaled', inputMode: 'table'});
const negbinTable = add('table_output', scaled.x + 300, 760, {label: 'Every negative binomial model, by shift', inputMode: 'table'});
edge(plain.id, plainTable.id, 'table'); edge(negbin.id, negbinTable.id, 'table');

syncProjectManifest(four, true);
validateWorkflow(four);
// THE THREE MODELS ARE RUN TOGETHER, with every step before them, so their numbers are the same weeks' and can be compared.
const branch = new Set();
const back = nid => { if (branch.has(nid)) return; branch.add(nid); for (const e of four.edges) if (e.to === nid) back(e.from); };
for (const n of [scaled, plainTable, negbinTable]) back(n.id);
const alone = {...structuredClone(four), nodes: four.nodes.filter(n => branch.has(n.id)), edges: four.edges.filter(e => branch.has(e.from) && branch.has(e.to))};
delete alone.manifest;
const areas = four.nodes.filter(n => n.type === 'study_area').map(n => n.id);
const readiness = () => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
const t0 = Date.now();
const run = await executeWorkflow(await withRows(alone), async () => readiness());
const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
if (failed) throw new Error(`${four.name}: ${failed}`);
console.log(`ran in ${Date.now() - t0} ms: ${four.name}, the ${branch.size} steps of the three models`);
for (const n of [scaled, plain, negbin]) {
  const r = run.receipts.find(r => r.nodeId === n.id);
  console.log(`\n${n.params.label}:\n  ${r?.method ?? 'no receipt'}`);
}
if (process.env.ONLY) { console.log('ONLY set: the file was not written.'); process.exit(0); }
entry.document = four;
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
