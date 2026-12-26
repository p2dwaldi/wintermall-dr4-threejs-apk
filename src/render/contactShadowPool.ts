import * as THREE from "three";

/**
 * Wave 23 (Luna): Single-Draw-Call Instanced Contact Shadow Pool (max 128 instances, Zero-GC).
 * Grounds Hank, Ana, ALL active Zombies/Bosses, and ALL Vehicles at y = originY + 0.014
 * with a soft 128x128 radial decal so zero feet or tires ever appear floating.
 */
export class ContactShadowPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly maxInstances: number;
  private count = 0;
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat = new THREE.Matrix4();
  private readonly _yAxis = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, maxInstances = 128) {
    this.maxInstances = maxInstances;

    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Wave 30 (Nora Veto #2): Stronger grounded foot contact-shadow core (0.74 center, smooth Gaussian falloff)
      const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      grad.addColorStop(0.0, "rgba(6, 8, 14, 0.74)");
      grad.addColorStop(0.36, "rgba(6, 8, 14, 0.50)");
      grad.addColorStop(0.68, "rgba(6, 8, 14, 0.18)");
      grad.addColorStop(1.0, "rgba(6, 8, 14, 0.0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(2.0, 2.0);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, maxInstances);
    this.mesh.name = "Wave23_ContactShadowPool";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  public beginFrame(): void {
    this.count = 0;
  }

  /**
   * Add a grounded contact shadow disc (circular if rx === rz, or rectangular ellipse for vehicles).
   */
  public addDisc(x: number, floorY: number, z: number, radiusX: number, radiusZ = radiusX, yaw = 0): void {
    if (this.count >= this.maxInstances) return;
    this._pos.set(x, floorY + 0.014, z);
    if (yaw !== 0) {
      this._quat.setFromAxisAngle(this._yAxis, yaw);
    } else {
      this._quat.identity();
    }
    this._scale.set(radiusX, 1, radiusZ);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.mesh.setMatrixAt(this.count, this._mat);
    this.count++;
  }

  public endFrame(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
