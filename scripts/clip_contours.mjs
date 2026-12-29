// THE CONTOURS KEPT TO THE STATE (2026-12-29, Fieldwork 0.238.0). add_contours.mjs traced the Copernicus DEM read into
// one raster, and Raster input reads the files that cover the state's box: the lines ran over the whole rectangle, sea
// and neighbouring states included. A Clip raster step, fed the study area, now sits between the raster and Contour
// lines, so only cells the state's outline holds or touches are traced (Clip raster's default, all touched).
//
// Changes fieldwork-project.json.gz as it stands; run once. The satellite files are read live. ONLY=1 runs it and
// prints without writing. The manual's playback (manual.json) is changed by hand beside it.
//
// node scripts/clip_contours.mjs <a Fieldwork checkout, built>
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
const {hydrateWorkflow} = await from('project.js');

const bundle = JSON.parse(gunzipSync(readFileSync(join(root, 'fieldwork-project.json.gz'))));
const entry = bundle.workflows.find(w => w.key === `${bundle.project.id}/w6`);
const six = structuredClone(entry.document);
if (six.nodes.some(n => n.type === 'clip_raster')) throw new Error('The sixth workflow already clips a raster.');

const area = six.nodes.find(n => n.type === 'study_area');
const raster = six.nodes.find(n => n.type === 'raster_input' && n.params.source === 'satellite-files');
const contours = six.nodes.find(n => n.type === 'contour_lines');
const map = six.nodes.find(n => n.type === 'map_output' && six.edges.some(e => e.from === contours.id && e.to === n.id));
const into = six.edges.find(e => e.from === raster.id && e.to === contours.id && e.port === 'raster');
if (!area || !raster || !contours || !map || !into) throw new Error('The sixth workflow is not as add_contours.mjs left it.');

let next = 0;
const stamp = () => 1798500000000 + (next++) * 1000;
const edge = (a, b, port) => six.edges.push({id: `e-${stamp()}`, from: a, to: b, port});
// The clip takes the contours' place on the canvas; the contours move one column right, into an empty row.
const clip = {type: 'clip_raster', id: `clip_raster-${stamp()}`, x: contours.x, y: contours.y,
  params: {label: 'The DEM within the state', method: 'all-touched', marginPixels: 0}};
six.nodes.push(clip);
contours.x += 300; contours.y = 400;
six.edges.splice(six.edges.indexOf(into), 1);
edge(area.id, clip.id, 'area'); edge(raster.id, clip.id, 'raster'); edge(clip.id, contours.id, 'raster');

// The bundle keeps the study area's outline in its payloads, by areaRef; the steps are checked and run with it filled
// in, and the manifest, which describes the filled-in workflow as the application holds it, is taken from that copy.
const full = hydrateWorkflow(six, bundle.payloads, true);
syncProjectManifest(full, true);
six.manifest = full.manifest;
validateWorkflow(full);
const readiness = areas => areas.map(a => ({subject: `urn:fieldwork:area:${a}`, predicate: 'urn:fieldwork:readyForSpatialAnalysis', object: 'true'}));
// THE BRANCH IS RUN ON ITS OWN: the map and every step before it.
const branch = new Set();
const back = nid => { if (branch.has(nid)) return; branch.add(nid); for (const e of six.edges) if (e.to === nid) back(e.from); };
back(map.id);
const alone = {...structuredClone(full), nodes: full.nodes.filter(n => branch.has(n.id)), edges: full.edges.filter(e => branch.has(e.from) && branch.has(e.to))};
delete alone.manifest;
const t0 = Date.now();
const run = await executeWorkflow(alone, async () => readiness([area.id]));
const failed = run.unfinished?.length ? run.unfinished.map(u => `${u.nodeId}: ${u.message}`).join('; ') : '';
if (failed) throw new Error(`${six.name}: ${failed}`);
console.log(`ran in ${Date.now() - t0} ms: ${six.name}, the ${branch.size} steps of the branch`);
for (const r of run.receipts) if ([raster.id, clip.id, contours.id].includes(r.nodeId)) console.log(`  ${r.nodeId}: ${r.method}`);
if (process.env.ONLY) { console.log('ONLY set: the file was not written.'); process.exit(0); }
entry.document = six;
bundle.exportedAt = new Date().toISOString();
bundle.project.changedAt = bundle.exportedAt;
const text = JSON.stringify(bundle);
writeFileSync(join(root, 'fieldwork-project.json.gz'), gzipSync(text));
console.log(`wrote fieldwork-project.json.gz: ${bundle.workflows.length} workflows, ${(text.length / 1e6).toFixed(1)} MB as JSON`);
