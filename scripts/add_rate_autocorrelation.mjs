// DENGUE CASES PER PERSON, AGAINST THEIR NEIGHBOURS (2026-12-09, Fieldwork 0.223.0). The practitioner, asked of the
// seventh workflow: "can that spatial autocorrelation workflow add case rate to it?" The second workflow's 2024 cases
// and population, each totalled by municipality, joined to the 92 municipalities one after the other, the cases and
// then the population onto the same polygons, and Spatial autocorrelation as a rate: each municipality's rate standardised first
// (Assunção and Reis), so a small municipality's few cases do not show as a cluster beside Rio de Janeiro's millions.
//
// Changes fieldwork-project.json.gz as it stands; run once. The table the project links to is fetched, and the
// satellite files are read live, as build_project.mjs reads them. ONLY=1 runs it and prints without writing.
//
// node scripts/add_rate_autocorrelation.mjs <a Fieldwork checkout, built>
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
const withRows = async w => { const c = structuredClone(w); for (const n of c.nodes) { const q = n.params;
  if (n.type !== 'table_input' || !q.remote || q.data?.rows?.length) continue;
  const read = await tableFromFetched(await fetchRemoteTable(q.remote), {keys: q.keys, valueField: q.valueField, unit: q.unit,
    ...(q.wide ? {wide: q.wide} : {}), primaryKey: q.data.primaryKey, secondaryKeys: q.data.secondaryKeys});
  q.data = {...read.data, ...(q.data.source ? {source: q.data.source} : {})}; } return c; };

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const project = bundle.project.id;
const two = bundle.workflows.find(w => w.key === `${project}/w2`).document;
const entry = bundle.workflows.find(w => w.key === `${project}/w7`);
const seven = structuredClone(entry.document);
if (seven.nodes.some(n => n.type === 'spatial_autocorrelation' && n.params.measure === 'rate')) throw new Error('The rate is already in the seventh workflow.');

// The second workflow's steps up to the cases and the population, each totalled by municipality, as they are there,
// placed below the seventh's. Join a table to the study area carries a table's values, and beside the cases in
// Relate's table the population is a key, so each total is joined from its own table.
const relate = two.nodes.find(n => n.type === 'relate_table' && n.params.bring === 'pop');
const totalOf = port => two.edges.find(e => e.to === relate.id && e.port === port).from;
const casesTotal = totalOf('records'), popTotal = totalOf('related');
const upTo = new Set();
const walk = nid => { if (upTo.has(nid)) return; upTo.add(nid); for (const e of two.edges) if (e.to === nid) walk(e.from); };
walk(casesTotal); walk(popTotal);
const top = Math.max(...seven.nodes.map(n => n.y)) + 320, left = Math.min(...two.nodes.filter(n => upTo.has(n.id)).map(n => n.x));
const lowest = Math.min(...two.nodes.filter(n => upTo.has(n.id)).map(n => n.y));
for (const n of two.nodes) if (upTo.has(n.id)) {
  if (seven.nodes.some(m => m.id === n.id)) throw new Error(`${n.id} is already in the seventh workflow.`);
  seven.nodes.push({...structuredClone(n), x: n.x - left, y: n.y - lowest + top});
}
for (const e of two.edges) if (upTo.has(e.from) && upTo.has(e.to)) seven.edges.push(structuredClone(e));

let next = 0;
const id = type => `${type}-${1798300000000 + (next++) * 1000}`;
const edge = (a, b, port) => seven.edges.push({id: `e-${1798300000000 + (next++) * 1000}`, from: a, to: b, port});
const add = (type, x, y, params) => { const n = {type, id: id(type), x, y, params}; seven.nodes.push(n); return n; };
const area = seven.nodes.find(n => n.type === 'study_area');
const x = Math.max(...seven.nodes.filter(n => n.y >= top).map(n => n.x)) + 300;
// Two joins, one column each: the second is joined onto the first's polygons, which keep the cases.
const cases = add('join_table_to_area', x, top, {label: 'Each municipality with its cases', keyField: 'municipio', normalisation: 'exact',
  valueColumn: 'casos'});
edge(casesTotal, cases.id, 'records'); edge(area.id, cases.id, 'area');
const people = add('join_table_to_area', x + 300, top, {label: 'And its population', keyField: 'municipio', normalisation: 'exact', valueColumn: 'pop'});
edge(popTotal, people.id, 'records'); edge(cases.id, people.id, 'polygons');
const rate = add('spatial_autocorrelation', x + 600, top, {label: 'Dengue per person against its neighbours', measure: 'rate',
  eventsField: cases.params.valueColumn, populationField: 'pop', shuffles: 999, seed: 20241231});
edge(people.id, rate.id, 'polygons');
const map = add('map_output', x + 900, top, {label: 'Dengue per person, 2024: alike neighbours'});
edge(rate.id, map.id, 'polygons');

syncProjectManifest(seven, true);
validateWorkflow(seven);
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
// THE NEW BRANCH IS RUN ON ITS OWN: the map and every step before it. The satellite steps are unchanged, and read
// live they were refused with HTTP 429 on 2026-12-09, as Brazil's satellite workflow was the same day.
const branch = new Set();
const back = nid => { if (branch.has(nid)) return; branch.add(nid); for (const e of seven.edges) if (e.to === nid) back(e.from); };
back(map.id);
const alone = {...structuredClone(seven), nodes: seven.nodes.filter(n => branch.has(n.id)), edges: seven.edges.filter(e => branch.has(e.from) && branch.has(e.to))};
delete alone.manifest;
const t0 = Date.now();
const run = await executeWorkflow(await withRows(alone), async () => readiness([area.id]));
const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
if (failed) throw new Error(`${seven.name}: ${failed}`);
console.log(`ran in ${Date.now() - t0} ms: ${seven.name}, the ${branch.size} steps of the new branch`);
for (const r of run.receipts) if (r.method && [cases.id, people.id, rate.id].includes(r.nodeId)) console.log(`  ${r.nodeId}: ${r.method}`);
for (const r of run.receipts) if (r.nodeId === rate.id) console.log(`  facts: ${r.facts}`);
if (process.env.ONLY) { console.log('ONLY set: the file was not written.'); process.exit(0); }
entry.document = seven;
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
