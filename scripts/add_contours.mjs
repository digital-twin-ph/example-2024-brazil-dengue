// CONTOUR LINES OVER THE STATE (2026-12-09, Fieldwork 0.223.0, experiment 250). The sixth workflow already finds the
// Copernicus DEM over Rio de Janeiro state to give each municipality its height. Here the same files are read into one
// raster by Raster input, traced into contour lines every 100 m, every fifth thicker, and drawn on a Map over the state.
//
// Changes fieldwork-project.json.gz as it stands; run once. The satellite files are read live. ONLY=1 runs it and
// prints without writing.
//
// node scripts/add_contours.mjs <a Fieldwork checkout, built>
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
const {CONTOUR_SHAPE, CONTOUR_TOLERANCE_M} = await from('contour-lines.js');

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const entry = bundle.workflows.find(w => w.key === `${bundle.project.id}/w6`);
const six = structuredClone(entry.document);
if (six.nodes.some(n => n.type === 'contour_lines')) throw new Error('The contours are already in the sixth workflow.');

const area = six.nodes.find(n => n.type === 'study_area');
const search = six.nodes.find(n => n.type === 'search_satellite_catalog' && n.params.search?.collection === 'cop-dem-glo-90');
if (!search) throw new Error('No search for the Copernicus DEM in the sixth workflow.');

let next = 0;
const stamp = () => 1798400000000 + (next++) * 1000;
const edge = (a, b, port) => six.edges.push({id: `e-${stamp()}`, from: a, to: b, port});
const add = (type, x, y, params) => { const n = {type, id: `${type}-${stamp()}`, x, y, params}; six.nodes.push(n); return n; };
// Below the height branch, under the DEM search.
const y = search.y + 220;
const raster = add('raster_input', search.x + 300, y, {label: 'Copernicus DEM as one raster', source: 'satellite-files', layer: 'surface'});
edge(area.id, raster.id, 'area'); edge(search.id, raster.id, 'files');
const contours = add('contour_lines', search.x + 600, y, {label: 'Contour lines', interval: 100, base: 0, majorEvery: 5,
  shape: CONTOUR_SHAPE, toleranceM: CONTOUR_TOLERANCE_M});
edge(raster.id, contours.id, 'raster');
const map = add('map_output', search.x + 900, y, {label: 'Contour lines over the state'});
edge(area.id, map.id, 'area'); edge(contours.id, map.id, 'lines');

syncProjectManifest(six, true);
validateWorkflow(six);
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
// THE NEW BRANCH IS RUN ON ITS OWN: the map and every step before it.
const branch = new Set();
const back = nid => { if (branch.has(nid)) return; branch.add(nid); for (const e of six.edges) if (e.to === nid) back(e.from); };
back(map.id);
const alone = {...structuredClone(six), nodes: six.nodes.filter(n => branch.has(n.id)), edges: six.edges.filter(e => branch.has(e.from) && branch.has(e.to))};
delete alone.manifest;
const t0 = Date.now();
const run = await executeWorkflow(alone, async () => readiness([area.id]));
const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
if (failed) throw new Error(`${six.name}: ${failed}`);
console.log(`ran in ${Date.now() - t0} ms: ${six.name}, the ${branch.size} steps of the new branch`);
for (const r of run.receipts) if ([raster.id, contours.id].includes(r.nodeId)) console.log(`  ${r.nodeId}: ${r.method}`);
if (process.env.ONLY) { console.log('ONLY set: the file was not written.'); process.exit(0); }
entry.document = six;
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
