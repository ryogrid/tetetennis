// The walls behind the players, as at the US and Australian Open: painted, padded
// panels that the ball comes back from. Sizes mirror logic/physics/walls.mbt.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const WALL = { z: 18.7, x: 10.1, height: 3.0 };

// Panels, seams, the line at the foot and two word marks. The middle stays plain:
// that is where the ball and the opponent are read.
function wallTexture(name) {
  const W = 2048, H = 304; // about 100 px per metre
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const m = W / (WALL.x * 2);
  const paint = x.createLinearGradient(0, 0, 0, H);
  paint.addColorStop(0, '#174a7e');
  paint.addColorStop(1, '#103760');
  x.fillStyle = paint;
  x.fillRect(0, 0, W, H);
  for (let i = 1; i < 10; i++) { // seams between the panels, lit on one edge
    const at = Math.round(i * 2.02 * m);
    x.fillStyle = 'rgba(4,14,28,.55)';
    x.fillRect(at - 2, 0, 3, H);
    x.fillStyle = 'rgba(160,200,240,.14)';
    x.fillRect(at + 1, 0, 2, H);
  }
  x.fillStyle = 'rgba(3,10,20,.45)'; // the padding ends above the ground
  x.fillRect(0, H - 0.22 * m, W, 0.05 * m);
  x.fillStyle = '#c9d6e2';
  x.fillRect(0, H - 0.09 * m, W, 0.09 * m);
  x.fillStyle = '#8fa3b8';
  x.fillRect(0, 0, W, 0.06 * m);
  x.font = `800 ${Math.round(0.95 * m)}px sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = 'rgba(214,228,243,.42)';
  for (const at of [0.2, 0.8]) x.fillText(name, W * at, H * 0.46, W * 0.27);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Both end walls as one mesh. They face the court only, so a camera behind sees through. */
export function buildWalls() {
  const texture = wallTexture('TETETENNIS');
  const face = (z, turn) => new THREE.PlaneGeometry(WALL.x * 2, WALL.height)
    .rotateY(turn).translate(0, WALL.height / 2, z);
  const geo = mergeGeometries([face(-WALL.z, 0), face(WALL.z, Math.PI)]);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
    map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.12, // the near one turns away from the sun
  }));
  mesh.userData.textures = [texture];
  return mesh;
}
