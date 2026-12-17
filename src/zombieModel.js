import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let promise = null;

// Load the baked zombie GLB once and normalize it: 1.8 m tall, feet at y=0,
// centered on x/z. Returns the template root; per-zombie clones share its
// geometry (materials are cloned per zombie so hit flashes stay local).
export function loadZombieModel() {
  if (!promise) {
    promise = new GLTFLoader().loadAsync('assets/zombie.glb').then((gltf) => {
      const root = gltf.scene;
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const s = 1.8 / Math.max(size.y, 1e-6);
      const center = box.getCenter(new THREE.Vector3());
      root.scale.setScalar(s);
      root.position.set(-center.x * s, -box.min.y * s, -center.z * s);
      root.updateMatrixWorld(true);
      return root;
    });
    // allow a retry after a failed load
    promise.catch(() => { promise = null; });
  }
  return promise;
}