import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';
import { TileFlag, type WorldData } from '../data/world';

const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const MIN_BRUSH = 1;
const MAX_BRUSH = 5;

export interface TilePickResult {
  valid: boolean;
  tileX: number;
  tileY: number;
  buildable: boolean;
  brushSize: number;
}

/**
 * Raycasts the pointer onto the chunked terrain (with y=0 fallback), converts
 * hits to integer tile coordinates [0, MAP_SIZE - 1], and renders a single-mesh
 * brush highlight hovering cleanly above the terrain.
 */
export class TilePicker {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;
  private readonly terrainGroup: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();
  private readonly intersections: THREE.Intersection[] = [];

  private readonly highlightMesh: THREE.Mesh;
  private readonly brushUniform: { value: number };
  private readonly fillColorUniform: { value: THREE.Color };
  private readonly colorBuildable = new THREE.Color(0x38bdf8);
  private readonly colorBlocked = new THREE.Color(0xef4444);

  private world: WorldData | null = null;
  private brushSize = 1;
  private hasPointer = false;
  private pointerX = 0;
  private pointerY = 0;

  public readonly state: TilePickResult = {
    valid: false,
    tileX: -1,
    tileY: -1,
    buildable: false,
    brushSize: 1,
  };

  private readonly onPointerMoveBound: (e: MouseEvent) => void;
  private readonly onPointerLeaveBound: () => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    scene: THREE.Scene,
    terrainGroup: THREE.Group,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.terrainGroup = terrainGroup;

    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);

    this.brushUniform = { value: this.brushSize };
    this.fillColorUniform = { value: this.colorBuildable.clone() };

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uBrushSize: this.brushUniform,
        uFillColor: this.fillColorUniform,
        uBorderColor: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uBrushSize;
        uniform vec3 uFillColor;
        uniform vec3 uBorderColor;

        void main() {
          vec2 edgeDist = min(vUv, 1.0 - vUv) * uBrushSize;
          float outerBorder = 1.0 - smoothstep(0.04, 0.08, min(edgeDist.x, edgeDist.y));

          vec2 tileUv = fract(vUv * uBrushSize);
          vec2 innerDist = min(tileUv, 1.0 - tileUv);
          float innerGrid = (1.0 - smoothstep(0.02, 0.05, min(innerDist.x, innerDist.y))) * step(1.5, uBrushSize);

          vec3 color = mix(uFillColor, uBorderColor, max(outerBorder, innerGrid * 0.55));
          float alpha = max(0.3, max(outerBorder * 0.85, innerGrid * 0.45));
          gl_FragColor = vec4(color, alpha);
        }
      `,
    });

    this.highlightMesh = new THREE.Mesh(geometry, material);
    this.highlightMesh.name = 'TileHoverHighlight';
    this.highlightMesh.visible = false;
    this.highlightMesh.renderOrder = 3;
    scene.add(this.highlightMesh);

    this.onPointerMoveBound = (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.hasPointer = true;
    };
    this.onPointerLeaveBound = () => {
      this.hasPointer = false;
      this.state.valid = false;
      this.highlightMesh.visible = false;
    };

    domElement.addEventListener('mousemove', this.onPointerMoveBound);
    domElement.addEventListener('mouseleave', this.onPointerLeaveBound);
  }

  public setWorld(world: WorldData): void {
    this.world = world;
  }

  public setBrushSize(size: number): void {
    this.brushSize = THREE.MathUtils.clamp(Math.round(size), MIN_BRUSH, MAX_BRUSH);
    this.brushUniform.value = this.brushSize;
    this.state.brushSize = this.brushSize;
  }

  public getBrushSize(): number {
    return this.brushSize;
  }

  public update(): void {
    if (!this.hasPointer) {
      this.state.valid = false;
      this.highlightMesh.visible = false;
      return;
    }

    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.ndc.set(
      ((this.pointerX - rect.left) / rect.width) * 2 - 1,
      -((this.pointerY - rect.top) / rect.height) * 2 + 1,
    );

    this.raycaster.setFromCamera(this.ndc, this.camera);

    let hasHit = false;
    if (this.terrainGroup.children.length > 0) {
      this.intersections.length = 0;
      this.raycaster.intersectObjects(this.terrainGroup.children, false, this.intersections);
      if (this.intersections.length > 0) {
        this.hitPoint.copy(this.intersections[0]!.point);
        hasHit = true;
      }
    }

    if (!hasHit) {
      const planeHit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint);
      if (!planeHit) {
        this.state.valid = false;
        this.highlightMesh.visible = false;
        return;
      }
    }

    const tileX = Math.floor((this.hitPoint.x + HALF_MAP) / TILE_SIZE);
    const tileY = Math.floor((this.hitPoint.z + HALF_MAP) / TILE_SIZE);

    if (tileX < 0 || tileX >= MAP_SIZE || tileY < 0 || tileY >= MAP_SIZE) {
      this.state.valid = false;
      this.state.tileX = -1;
      this.state.tileY = -1;
      this.highlightMesh.visible = false;
      return;
    }

    this.state.valid = true;
    this.state.tileX = tileX;
    this.state.tileY = tileY;

    const halfBrushOffset = Math.floor((this.brushSize - 1) * 0.5);
    const minTileX = THREE.MathUtils.clamp(tileX - halfBrushOffset, 0, MAP_SIZE - this.brushSize);
    const minTileY = THREE.MathUtils.clamp(tileY - halfBrushOffset, 0, MAP_SIZE - this.brushSize);

    let maxH = 0;
    let allBuildable = true;
    if (this.world) {
      maxH = this.world.waterLevel;
      for (let dy = 0; dy < this.brushSize; dy++) {
        for (let dx = 0; dx < this.brushSize; dx++) {
          const idx = (minTileY + dy) * this.world.width + (minTileX + dx);
          const h = this.world.terrainHeight[idx]!;
          if (h > maxH) maxH = h;
          if ((this.world.flags[idx]! & TileFlag.Buildable) === 0) {
            allBuildable = false;
          }
        }
      }
    }

    this.state.buildable = allBuildable;
    this.fillColorUniform.value.copy(allBuildable ? this.colorBuildable : this.colorBlocked);

    const worldWidth = this.brushSize * TILE_SIZE;
    const centerX = -HALF_MAP + (minTileX + this.brushSize * 0.5) * TILE_SIZE;
    const centerZ = -HALF_MAP + (minTileY + this.brushSize * 0.5) * TILE_SIZE;

    this.highlightMesh.position.set(centerX, maxH + 0.12, centerZ);
    this.highlightMesh.scale.set(worldWidth, 1, worldWidth);
    this.highlightMesh.visible = true;
  }

  public dispose(): void {
    this.domElement.removeEventListener('mousemove', this.onPointerMoveBound);
    this.domElement.removeEventListener('mouseleave', this.onPointerLeaveBound);
    this.highlightMesh.geometry.dispose();
    (this.highlightMesh.material as THREE.Material).dispose();
  }
}
