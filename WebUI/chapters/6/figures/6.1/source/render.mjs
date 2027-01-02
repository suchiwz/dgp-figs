// Use the book's actual model resolver, camera, presets, light rig and Cycles
// scene. The print layer is 8 times the original 710 by 252 layout grid.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {defaults, formats, modelFor, settings} from '../../../../../studio/projects.js';
import {originalFrame, outputSize} from '../../../../../studio/framing.js';
import {rotateByQuat, updateViewQuatFromOrbit} from '../../../../../../vendor/USTC-DGP/WebUI/ui/mesh_viewer_math.js';

const root = fileURLToPath(new URL('../../../../../../', import.meta.url));
const scene = defaults(formats.indexOf('6.1'));
const {pan, yaw, pitch, distance} = scene.camera;
const viewer = {
  orbitYaw: yaw, orbitPitch: pitch, cameraPan: pan, cameraDistance: distance,
  rotateByQuat(v, q) { return rotateByQuat(this, v, q); }
};
updateViewQuatFromOrbit(viewer);
const proof = process.argv.includes('--proof');
const paper = process.argv.includes('--paper') && createRequire(import.meta.url)('sharp');
const out = resolve(process.argv[2] || '.');
mkdirSync(out, {recursive: true});
const {w, h, aspect, frame} = outputSize(originalFrame(scene), proof ? 2130 : 5680);
const view = settings(scene, viewer, aspect, frame);
for (const o of view.objects) o.model = modelFor(scene, o).path;
Object.assign(view, {width: w, height: h, preview: proof, device: process.env.CYCLES_DEVICE || 'AUTO'});
const temp = mkdtempSync(join(tmpdir(), 'dgp-6-1-'));
try {
  const config = join(temp, 'view.json');
  writeFileSync(config, JSON.stringify(view).replace(/[^\x00-\x7f]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
  const dest = join(out, proof ? 'proof' : 'fig_6_1_surface_reconstruction_satin');
  const layer = paper ? join(temp, 'cycles') : dest;
  const result = spawnSync(process.env.BLENDER_PATH || 'blender', [
    '-b', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1',
    '-P', join(root, 'scripts/studio/project.py'), '--', join(root, 'WebUI'), layer, config
  ], {stdio: 'inherit', windowsHide: true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Blender failed with status ' + result.status);
  if (paper) {
    await paper(layer + '.png').toColourspace('srgb').flatten({background: scene.global.bg})
      .withMetadata({density: 900}).png().toFile(dest + '.png');
  }
} finally {
  rmSync(temp, {recursive: true, force: true});
}
