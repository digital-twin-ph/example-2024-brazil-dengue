// A SEVENTH WORKFLOW, "Is the ground hotter than its height explains, in clusters?" (2026-12-08, Fieldwork 0.222.0;
// experiment 247). The sixth workflow's height beside each municipality's median ground temperature, the temperature
// regressed on height with each municipality given its residual, joined to the 92 municipalities, and Spatial
// autocorrelation over the temperature itself and over its residual: are municipalities alike their neighbours beyond
// what height explains?
//
// Adds to fieldwork-project.json.gz as it stands; run once. The satellite files are read live, as build_project.mjs
// reads them. ONLY=1 runs it and prints without writing.
//
// node scripts/add_autocorrelation.mjs <a Fieldwork checkout, built>
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync, gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {join, dirname} from 'node:path';

const [fieldwork] = process.argv.slice(2);
const from = path => import(pathToFileURL(join(fieldwork, 'build', path)).href);
const root = join(dirname(new URL(import.meta.url).pathname), '..');
const {executeWorkflow, validateWorkflow} = await from('core.js');
const {syncProjectManifest} = await from('project-manifest.js');

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const project = bundle.project.id;
if (bundle.workflows.some(w => w.key === `${project}/w7`)) throw new Error('The seventh workflow is already in the project.');
const six = bundle.workflows.find(w => w.key === `${project}/w6`).document;
let next = 0;
const id = type => `${type}-${1798100000000 + (next++) * 1000}`;
const edge = (w, a, b, port) => w.edges.push({id: `e-${1798100000000 + (next++) * 1000}`, from: a, to: b, port});
const add = (w, type, x, y, params) => { const n = {type, id: id(type), x, y, params}; w.nodes.push(n); return n; };

// The sixth workflow's steps up to height beside median temperature; the rate and the chart are left behind.
const relate = six.nodes.find(n => n.type === 'relate_table' && n.params.bring === 'elevation_m');
const upTo = new Set();
const walk = nid => { if (upTo.has(nid)) return; upTo.add(nid); for (const e of six.edges) if (e.to === nid) walk(e.from); };
walk(relate.id);
const seven = structuredClone(six);
seven.name = 'Is the ground hotter than its height explains, in clusters?';
seven.workflowKey = `${project}/w7`;
seven.nodes = seven.nodes.filter(n => upTo.has(n.id));
seven.edges = seven.edges.filter(e => upTo.has(e.from) && upTo.has(e.to));
delete seven.manifest;
const area = seven.nodes.find(n => n.type === 'study_area');

// Sample a raster names its column after the product's band; the sixth workflow's run, 2026-12-08, gave this.
const VALUE = process.env.VALUE ?? 'LST_Day_1km';
const model = add(seven, 'regression', 1840, 260, {label: 'Ground temperature on height', family: 'linear', outcome: VALUE,
  exposure: {column: 'elevation_m', as: 'numeric'}, adjust: [], errors: 'wald', gives: 'rows'});
edge(seven, relate.id, model.id, 'records');
// Two joins, one column each: Join a table to the study area carries one value column onto the areas.
const joinedT = add(seven, 'join_table_to_area', 2140, 100, {label: 'Each municipality with its temperature', keyField: 'municipio', normalisation: 'exact', valueColumn: VALUE});
edge(seven, model.id, joinedT.id, 'records'); edge(seven, area.id, joinedT.id, 'area');
const joined = add(seven, 'join_table_to_area', 2140, 420, {label: 'Each municipality with its residual', keyField: 'municipio', normalisation: 'exact', valueColumn: 'residual'});
edge(seven, model.id, joined.id, 'records'); edge(seven, area.id, joined.id, 'area');
const raw = add(seven, 'spatial_autocorrelation', 2440, 100, {label: 'Ground temperature against its neighbours', measure: 'value',
  valueField: VALUE, shuffles: 999, seed: 20241231});
edge(seven, joinedT.id, raw.id, 'polygons');
const resid = add(seven, 'spatial_autocorrelation', 2440, 420, {label: 'What height leaves, against its neighbours', measure: 'value',
  valueField: 'residual', shuffles: 999, seed: 20241231});
edge(seven, joined.id, resid.id, 'polygons');
const map1 = add(seven, 'map_output', 2740, 100, {label: 'Ground temperature: alike neighbours'});
edge(seven, raw.id, map1.id, 'polygons');
const map2 = add(seven, 'map_output', 2740, 420, {label: 'Once height is accounted for: alike neighbours'});
edge(seven, resid.id, map2.id, 'polygons');

syncProjectManifest(seven, true);
validateWorkflow(seven);
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
const t0 = Date.now();
const run = await executeWorkflow(structuredClone(seven), async () => readiness([area.id]));
const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
if (failed) throw new Error(`${seven.name}: ${failed}`);
console.log(`ran in ${Date.now() - t0} ms: ${seven.name}`);
for (const r of run.receipts) if (r.method && /regression|join_table|spatial_autocorrelation/.test(r.nodeId)) console.log(`  ${r.nodeId}: ${r.method}`);
if (process.env.ONLY) {
  const t = run.tables?.[relate.id];
  if (t) console.log('relate table:', JSON.stringify({keys: t.keys, valueField: t.valueField, wide: t.wide, first: t.rows.slice(0, 3)}));
  console.log('ONLY set: the file was not written.'); process.exit(0);
}
bundle.workflows.push({key: seven.workflowKey, document: seven});
bundle.project.workflows.push(seven.workflowKey);
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
