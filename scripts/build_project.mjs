// THE FIELDWORK PROJECT, extended (2026-12-01, Fieldwork 0.210.0; experiment 235).
//
// Starts from the project file as last exported from a live run (2026-11-19) and adds, with Fieldwork's own modules:
//   - in "How hot was the ground in each municipality?": the ground through 2024 as a map played period by period,
//     each municipality's median as a map, and the four charts that draw every row;
//   - a sixth workflow, "Is the ground cooler where the land is higher?": Copernicus DEM read over the same 92
//     municipalities, beside each one's median ground temperature, drawn as two numbers against each other;
//   - the project's notes from notes/project-notes.json: the fifteen lost in the re-export of 2026-11-11, restored, and
//     three on Terra and Aqua.
// Every workflow is run headless by executeWorkflow before the file is written. The satellite files are read live.
//
// node scripts/build_project.mjs <a Fieldwork checkout, built>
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
const {searchCatalog, bboxOf, defaultKept} = await from('satellite-catalog.js');
const {productFor} = await from('satellite-products.js');
const {suggestedSettings} = await from('chart-points.js');

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const project = bundle.project.id;
const byKey = n => bundle.workflows.find(w => w.key === `${project}/w${n}`).document;
let next = 0;
const id = type => `${type}-${1797100000000 + (next++) * 1000}`;
const edge = (w, a, b, port) => w.edges.push({id: `e-${1797100000000 + (next++) * 1000}`, from: a, to: b, port});
const add = (w, type, x, y, params) => { const n = {type, id: id(type), x, y, params}; w.nodes.push(n); return n; };

// THE GROUND TEMPERATURE WORKFLOW: two maps and four charts, all from Sample a raster's 8,188 rows.
const lst = byKey(3);
const area = lst.nodes.find(n => n.type === 'study_area'), sample = lst.nodes.find(n => n.type === 'sample_raster');
const terra = add(lst, 'select_rows', 940, 260, {label: 'Terra only', keyColumn: 'platform', values: ['terra']});
edge(lst, sample.id, terra.id, 'records');
const frames = add(lst, 'join_table_to_area', 1240, 260, {label: 'Each period on its municipality', keyField: 'municipio', normalisation: 'exact', frameField: 'period_start'});
edge(lst, terra.id, frames.id, 'records'); edge(lst, area.id, frames.id, 'area');
const map1 = add(lst, 'map_output', 1540, 260, {label: 'Ground temperature through 2024, Terra', frameCaption: '8-day period from'});
edge(lst, frames.id, map1.id, 'polygons');
const median = add(lst, 'group_table', 1240, 480, {label: 'Median for each municipality, Terra', by: ['municipio'], aggregate: 'median', excludeMissing: true});
edge(lst, terra.id, median.id, 'records');
const joinMedian = add(lst, 'join_table_to_area', 1540, 480, {label: 'Median on each municipality', keyField: 'municipio', normalisation: 'exact'});
edge(lst, median.id, joinMedian.id, 'records'); edge(lst, area.id, joinMedian.id, 'area');
const map2 = add(lst, 'map_output', 1840, 480, {label: 'Median ground temperature, Terra, 2024'});
edge(lst, joinMedian.id, map2.id, 'polygons');

// THE FOUR CHARTS, their columns as Configure… fills them for this table: the settings are read off the run's table.
const probe = structuredClone(lst); syncProjectManifest(probe, true);
const firstRun = await executeWorkflow(probe, async () => readiness([area.id]));
const table = firstRun.tables[sample.id];
const charts = [
  ['dots', 'Every value through 2024', 'Daytime ground temperature in the 92 municipalities, every 8-day value of 2024'],
  ['strip', 'The range of each municipality', 'The range of each municipality\'s daytime ground temperature, 2024'],
  ['heatmap', 'Each municipality, period by period', 'Daytime ground temperature by municipality and 8-day period, 2024'],
  ['xy', 'Terra against Aqua', 'Terra against Aqua: each municipality and 8-day period of 2024 read by both']];
charts.forEach(([form, label, chartTitle], i) => {
  const c = add(lst, 'chart_output', 940 + 300 * i, 700, {label, chartTitle, figure: form, renderer: 'vega-lite', points: suggestedSettings(table, form)});
  edge(lst, sample.id, c.id, 'records');
});

// ELEVATION BESIDE GROUND TEMPERATURE: a sixth workflow, its own question.
const elevation = structuredClone(lst);
elevation.name = 'Is the ground cooler where the land is higher?';
elevation.workflowKey = `${project}/w6`;
const keep = new Set([area.id, sample.id, terra.id, median.id, ...lst.nodes.filter(n => n.type === 'find_satellite_products' || n.type === 'search_satellite_catalog').map(n => n.id)]);
elevation.nodes = elevation.nodes.filter(n => keep.has(n.id));
elevation.edges = elevation.edges.filter(e => keep.has(e.from) && keep.has(e.to));
delete elevation.manifest;
const product = productFor('elevation', 'pc-cop-dem-glo-90');
const found = add(elevation, 'find_satellite_products', 40, 620, {label: 'Elevation', question: 'How high is the land?', topic: 'elevation', route: 'pc-cop-dem-glo-90'});
const search = await searchCatalog(product, bboxOf(area.params.geometry), '', '');
const dem = add(elevation, 'search_satellite_catalog', 340, 620, {label: 'Copernicus DEM over the state', from: '', until: '', search, kept: defaultKept(search.items)});
edge(elevation, found.id, dem.id, 'product'); edge(elevation, area.id, dem.id, 'area');
const heights = add(elevation, 'sample_raster', 640, 620, {label: 'Height of each municipality', attribute: 'elevation_m', valueUnit: 'm', over: 'areas',
  source: 'satellite-files', layer: 'surface', qualityRule: 'all-cells', placeColumn: 'municipio'});
edge(elevation, area.id, heights.id, 'area'); edge(elevation, dem.id, heights.id, 'files');
const relate = add(elevation, 'relate_table', 1540, 260, {label: 'Height beside median ground temperature', on: 'municipio', bring: 'elevation_m'});
edge(elevation, median.id, relate.id, 'records'); edge(elevation, heights.id, relate.id, 'related');
// CASES PER 100,000 BESIDE EACH POINT (the practitioner, 2026-12-01: "Can we make this graph color its points by mean
// number of cases?", then cases per 100,000 chosen, since a mean of cases mostly measures how many people live there).
// Workflow 2's steps to its Rate, copied, and the rate related onto the height and temperature of each municipality.
const incidence = byKey(2), upToRate = new Set();
{ const rate = incidence.nodes.find(n => n.type === 'rate'); const walk = id => { if (upToRate.has(id)) return; upToRate.add(id);
    for (const e of incidence.edges) if (e.to === id) walk(e.from); }; walk(rate.id); }
for (const n of incidence.nodes) if (upToRate.has(n.id)) elevation.nodes.push({...structuredClone(n), y: n.y + 900});
for (const e of incidence.edges) if (upToRate.has(e.from) && upToRate.has(e.to)) elevation.edges.push(structuredClone(e));
const rateNode = incidence.nodes.find(n => n.type === 'rate');
const withRate = add(elevation, 'relate_table', 1840, 260, {label: 'Cases per 100,000 beside each', on: 'municipio', rightOn: 'group',
  bring: 'per 100,000 people', bringAs: 'cases_per_100000'});
edge(elevation, relate.id, withRate.id, 'records'); edge(elevation, rateNode.id, withRate.id, 'related');
const scatter = add(elevation, 'chart_output', 2140, 260, {label: 'Height against median ground temperature', figure: 'xy', renderer: 'vega-lite',
  points: {x: 'elevation_m', shadeBy: 'cases_per_100000', pickBy: 'municipio'}, xAxisTitle: 'Mean surface height, m (Copernicus DEM)',
  chartTitle: 'Height against median daytime ground temperature, shaded by dengue cases per 100,000, 2024'});
edge(elevation, withRate.id, scatter.id, 'records');
bundle.workflows.push({key: elevation.workflowKey, document: elevation});
bundle.project.workflows.push(elevation.workflowKey);

// THE PROJECT'S NOTES.
const notes = JSON.parse(readFileSync(join(root, 'notes', 'project-notes.json'), 'utf8'));
bundle.project.notes = notes.notes;

// THE TABLES THIS EXAMPLE FETCHES are fetched for the check run only, into a copy: the project keeps where each came
// from and its digest, not its rows, as Fieldwork saves it.
const {fetchRemoteTable} = await from('remote-table.js');
const {tableFromFetched} = await from('data-table-ui.js');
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

// EVERY WORKFLOW RUN before the file is written; a step that cannot compute stops the build, naming it.
function readiness(areas) { return areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'})); }
// ONLY=6 runs the sixth workflow alone, to see a failure without the sixteen-year one; the file is then not written.
const only = process.env.ONLY;
for (const w of bundle.workflows) {
  syncProjectManifest(w.document, true);
  validateWorkflow(w.document);
  if (only && !w.key.endsWith(`/w${only}`)) continue;
  const t0 = Date.now();
  const run = await executeWorkflow(await withRows(w.document), async () => readiness(w.document.nodes.filter(n => n.type === 'study_area').map(n => n.id)));
  const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
  if (failed) throw new Error(`${w.document.name}: ${failed}`);
  console.log(`ran in ${Date.now() - t0} ms: ${w.document.name}`);
  for (const r of run.receipts) if (r.method && /chart_output|join_table|group_table|relate_table|sample_raster/.test(r.nodeId) && (w.key.endsWith('w3') || w.key.endsWith('w6')))
    console.log(`  ${r.nodeId}: ${r.method.slice(0, 260)}`);
}
if (only) { console.log('ONLY set: the file was not written.'); process.exit(0); }
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${bundle.project.notes.length} notes, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
