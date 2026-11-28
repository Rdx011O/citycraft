import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';
import type { RoadType } from '../data/roadTypes';
import type { WorldData } from '../data/world';
import type { RoadGraphSnapshot } from '../sim/roadGraph';
import type { TerraformMode } from '../sim/terrainGen';
import { RoadRenderer } from './RoadRenderer';
import {
  RoadTool,
  type ActiveToolMode,
  type RoadDrawMode,
  type RoadPreviewState,
} from './RoadTool';
import { RTSCameraController } from './RTSCameraController';
import { TerrainRenderer } from './TerrainRenderer';
import { TilePicker } from './TilePicker';

export interface RenderStats {
  fps: number;
  drawCalls: number;
  tileValid: boolean;
  tileX: number;
  tileY: number;
  tileBuildable: boolean;
  brushSize: number;
}

export class SceneManager {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraController: RTSCameraController;
  private readonly terrainRenderer: TerrainRenderer;
  private readonly roadRenderer: RoadRenderer;
  private readonly tilePicker: TilePicker;
  private readonly roadTool: RoadTool;
  private readonly onResizeBound: () => void;
  private readonly onFrameBound: (now: number) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private lastSampleTime = 0;
  private frameCount = 0;
  private currentFps = 0;
  private statsCallback: ((stats: RenderStats) => void) | null = null;
  private roadPreviewCallback: ((state: RoadPreviewState) => void) | null = null;
  private terrainPreviewCallback: ((valid: boolean, elev: number, brushSize: number) => void) | null = null;
  private terraformCallback: ((tileX: number, tileY: number, brushSize: number, mode: TerraformMode, meters: number) => void) | null = null;
  private worldData: WorldData | null = null;
  private terrainToolActive = false;
  private terraformMode: TerraformMode = 'raise';
  private terraformMeters = 1.0;
  private isTerrainDragging = false;
  private lastTerraformTileX = -1;
  private lastTerraformTileY = -1;
  private readonly reusableStats: RenderStats = {
    fps: 0,
    drawCalls: 0,
    tileValid: false,
    tileX: -1,
    tileY: -1,
    tileBuildable: false,
    brushSize: 1,
  };

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcfe4f7);
    this.scene.fog = new THREE.Fog(0xcfe4f7, 220, 520);

    const aspect = container.clientWidth / Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 700);

    this.setupLights();
    this.terrainRenderer = new TerrainRenderer(this.scene);
    this.roadRenderer = new RoadRenderer(this.scene);
    this.cameraController = new RTSCameraController(this.camera, this.renderer.domElement);
    this.tilePicker = new TilePicker(
      this.camera,
      this.renderer.domElement,
      this.scene,
      this.terrainRenderer.terrainGroup,
    );
    this.roadTool = new RoadTool(this.scene);

    this.onResizeBound = () => this.handleResize(container);
    this.onFrameBound = (now: number) => this.loop(now);
    this.onMouseDownBound = (e: MouseEvent) => this.handleMouseDown(e);
    this.onMouseUpBound = (e: MouseEvent) => {
      if (e.button === 0) {
        this.isTerrainDragging = false;
        this.lastTerraformTileX = -1;
        this.lastTerraformTileY = -1;
      }
    };
    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && this.roadTool.isActive()) {
        this.roadTool.cancelStage();
        this.roadPreviewCallback?.(this.roadTool.state);
      }
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
  }

  private setupLights(): void {
    const hemiLight = new THREE.HemisphereLight(0xd9eeff, 0x5d7052, 0.78);
    hemiLight.position.set(0, 50, 0);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
    dirLight.position.set(65, 95, 45);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;

    const halfExtent = (MAP_SIZE * TILE_SIZE) * 0.55;
    dirLight.shadow.camera.near = 10;
    dirLight.shadow.camera.far = 360;
    dirLight.shadow.camera.left = -halfExtent;
    dirLight.shadow.camera.right = halfExtent;
    dirLight.shadow.camera.top = halfExtent;
    dirLight.shadow.camera.bottom = -halfExtent;
    dirLight.shadow.bias = -0.0005;

    this.scene.add(dirLight);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.terrainToolActive && e.button === 0) {
      this.isTerrainDragging = true;
      this.tilePicker.update();
      if (this.tilePicker.state.valid) {
        this.lastTerraformTileX = this.tilePicker.state.tileX;
        this.lastTerraformTileY = this.tilePicker.state.tileY;
        this.terraformCallback?.(
          this.tilePicker.state.tileX,
          this.tilePicker.state.tileY,
          this.tilePicker.state.brushSize,
          this.terraformMode,
          this.terraformMeters,
        );
      }
      return;
    }

    if (!this.roadTool.isActive()) return;
    if (e.button === 2) {
      this.roadTool.cancelStage();
      this.roadPreviewCallback?.(this.roadTool.state);
      return;
    }
    if (e.button === 0) {
      this.tilePicker.update();
      this.roadTool.handleClick(
        this.tilePicker.state.valid,
        this.tilePicker.hitPoint.x,
        this.tilePicker.hitPoint.z,
      );
      this.roadPreviewCallback?.(this.roadTool.state);
    }
  }

  private handleResize(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = Math.max(container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public applyWorldSnapshot(world: WorldData): void {
    this.worldData = world;
    this.terrainRenderer.rebuildFromWorld(world);
    this.roadRenderer.setWorld(world);
    this.tilePicker.setWorld(world);
    this.roadTool.setWorld(world);
  }

  public applyRoadGraphSnapshot(snapshot: RoadGraphSnapshot): void {
    this.roadRenderer.setRoadGraphSnapshot(snapshot);
    this.roadTool.setRoadGraphSnapshot(snapshot);
  }

  public setToolMode(mode: ActiveToolMode): void {
    this.terrainToolActive = mode === 'terrain';
    this.isTerrainDragging = false;
    this.roadTool.setToolMode(mode);
    this.roadPreviewCallback?.(this.roadTool.state);
  }

  public setTerraformMode(mode: TerraformMode): void {
    this.terraformMode = mode;
  }

  public setTerraformMeters(meters: number): void {
    this.terraformMeters = meters;
  }

  public setTerraformCallback(
    cb: (tileX: number, tileY: number, brushSize: number, mode: TerraformMode, meters: number) => void,
  ): void {
    this.terraformCallback = cb;
  }

  public setTerrainPreviewCallback(cb: (valid: boolean, elev: number, brushSize: number) => void): void {
    this.terrainPreviewCallback = cb;
  }

  public setDrawMode(mode: RoadDrawMode): void {
    this.roadTool.setDrawMode(mode);
    this.roadPreviewCallback?.(this.roadTool.state);
  }

  public setRoadType(type: RoadType): void {
    this.roadTool.setRoadType(type);
    this.roadPreviewCallback?.(this.roadTool.state);
  }

  public setRoadToolCallbacks(callbacks: {
    onBuildRoadChain?: (points: Array<{ x: number; y: number }>, roadType: RoadType) => void;
    onRemoveEdge?: (edgeId: number) => void;
    onUpgradeEdge?: (edgeId: number, targetType: RoadType) => void;
  }): void {
    this.roadTool.setCallbacks(callbacks);
  }

  public setRoadPreviewCallback(cb: (state: RoadPreviewState) => void): void {
    this.roadPreviewCallback = cb;
  }

  public setBrushSize(size: number): void {
    this.tilePicker.setBrushSize(size);
  }

  public setStatsCallback(cb: (stats: RenderStats) => void): void {
    this.statsCallback = cb;
  }

  public start(): void {
    if (this.rafId !== null) return;
    const now = performance.now();
    this.lastFrameTime = now;
    this.lastSampleTime = now;
    this.frameCount = 0;
    this.rafId = requestAnimationFrame(this.onFrameBound);
  }

  private loop(now: number): void {
    this.rafId = requestAnimationFrame(this.onFrameBound);

    const dt = (now - this.lastFrameTime) * 0.001;
    this.lastFrameTime = now;

    this.cameraController.update(dt);
    this.tilePicker.update();

    if (this.terrainToolActive) {
      const pick = this.tilePicker.state;
      let elev = 0;
      if (pick.valid && this.worldData) {
        elev = this.worldData.terrainHeight[pick.tileY * this.worldData.width + pick.tileX]!;
      }
      this.terrainPreviewCallback?.(pick.valid, elev, pick.brushSize);

      if (
        this.isTerrainDragging &&
        pick.valid &&
        (pick.tileX !== this.lastTerraformTileX || pick.tileY !== this.lastTerraformTileY)
      ) {
        this.lastTerraformTileX = pick.tileX;
        this.lastTerraformTileY = pick.tileY;
        this.terraformCallback?.(
          pick.tileX,
          pick.tileY,
          pick.brushSize,
          this.terraformMode,
          this.terraformMeters,
        );
      }
    } else if (this.roadTool.isActive()) {
      this.roadTool.updateCursor(
        this.tilePicker.state.valid,
        this.tilePicker.hitPoint.x,
        this.tilePicker.hitPoint.z,
      );
      this.roadPreviewCallback?.(this.roadTool.state);
    }

    this.renderer.render(this.scene, this.camera);

    this.frameCount += 1;
    const elapsed = now - this.lastSampleTime;
    const pick = this.tilePicker.state;
    const tileChanged =
      pick.valid !== this.reusableStats.tileValid ||
      pick.tileX !== this.reusableStats.tileX ||
      pick.tileY !== this.reusableStats.tileY ||
      pick.buildable !== this.reusableStats.tileBuildable ||
      pick.brushSize !== this.reusableStats.brushSize;

    if (elapsed >= 250) {
      this.currentFps = Math.round((this.frameCount * 1000) / elapsed);
      this.frameCount = 0;
      this.lastSampleTime = now;
    }

    if (this.statsCallback && (elapsed >= 250 || tileChanged)) {
      this.reusableStats.fps = this.currentFps;
      this.reusableStats.drawCalls = this.renderer.info.render.calls;
      this.reusableStats.tileValid = pick.valid;
      this.reusableStats.tileX = pick.tileX;
      this.reusableStats.tileY = pick.tileY;
      this.reusableStats.tileBuildable = pick.buildable;
      this.reusableStats.brushSize = pick.brushSize;
      this.statsCallback(this.reusableStats);
    }
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    this.roadTool.dispose();
    this.roadRenderer.dispose();
    this.tilePicker.dispose();
    this.cameraController.dispose();
    this.terrainRenderer.dispose();
    this.renderer.dispose();
  }
}
