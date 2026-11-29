import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';
import type { RoadType } from '../data/roadTypes';
import { isTileBuildable, UtilityType, ZoneType, type WorldData } from '../data/world';
import type { BuildingSnapshot } from '../sim/buildingSim';
import { TICKS_PER_DAY } from '../sim/economySim';
import type { RoadGraphSnapshot } from '../sim/roadGraph';
import type { TerraformMode } from '../sim/terrainGen';
import { canPlaceUtility } from '../sim/utilitySim';
import type { InspectedBuilding } from '../ui/BuildingInspector';
import { BuildingRenderer } from './BuildingRenderer';
import { RoadRenderer } from './RoadRenderer';
import {
  RoadTool,
  type ActiveToolMode,
  type RoadDrawMode,
  type RoadPreviewState,
} from './RoadTool';
import { RTSCameraController } from './RTSCameraController';
import { TerrainRenderer, type MapOverlayMode } from './TerrainRenderer';
import { TilePicker } from './TilePicker';
import { UtilityRenderer } from './UtilityRenderer';

export interface RenderStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  tileValid: boolean;
  tileX: number;
  tileY: number;
  tileBuildable: boolean;
  brushSize: number;
}

const SKY_DAWN = new THREE.Color(0xf6c29f);
const SKY_DAY = new THREE.Color(0xcfe4f7);
const SKY_DUSK = new THREE.Color(0xe69f7a);
const SKY_NIGHT = new THREE.Color(0x1b2840);

const DIR_DAWN = new THREE.Color(0xffd6a5);
const DIR_DAY = new THREE.Color(0xfff5e4);
const DIR_DUSK = new THREE.Color(0xffa970);
const DIR_NIGHT = new THREE.Color(0x7ea6e0);

const HEMI_DAY = new THREE.Color(0xd9eeff);
const HEMI_NIGHT = new THREE.Color(0x3a5278);

export class SceneManager {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraController: RTSCameraController;
  private readonly terrainRenderer: TerrainRenderer;
  private readonly roadRenderer: RoadRenderer;
  private readonly buildingRenderer: BuildingRenderer;
  private readonly utilityRenderer: UtilityRenderer;
  private readonly tilePicker: TilePicker;
  private readonly roadTool: RoadTool;
  private readonly onResizeBound: () => void;
  private readonly onFrameBound: (now: number) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  private hemiLight!: THREE.HemisphereLight;
  private dirLight!: THREE.DirectionalLight;
  private readonly skyColor = new THREE.Color(0xcfe4f7);
  private simTick = 0;
  private simSpeed = 1;
  private tickProgress = 0;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private lastSampleTime = 0;
  private frameCount = 0;
  private currentFps = 0;
  private currentFrameMs = 16.7;
  private statsCallback: ((stats: RenderStats) => void) | null = null;
  private actionErrorCallback: ((message: string) => void) | null = null;
  private roadPreviewCallback: ((state: RoadPreviewState) => void) | null = null;
  private terrainPreviewCallback: ((valid: boolean, elev: number, brushSize: number) => void) | null = null;
  private terraformCallback: ((tileX: number, tileY: number, brushSize: number, mode: TerraformMode, meters: number) => void) | null = null;
  private zonePreviewCallback: ((valid: boolean, zoneable: boolean, brushSize: number) => void) | null = null;
  private paintZoneCallback: ((tileX: number, tileY: number, brushSize: number, zoneType: ZoneType, highDensity: boolean) => void) | null = null;
  private utilityPreviewCallback: ((valid: boolean, canPlace: boolean, reason?: 'unbuildable' | 'occupied' | 'needs_water') => void) | null = null;
  private placeUtilityCallback: ((tileX: number, tileY: number, utilityType: UtilityType) => void) | null = null;
  private removeUtilityCallback: ((tileX: number, tileY: number) => void) | null = null;
  private inspectBuildingCallback: ((info: InspectedBuilding | null) => void) | null = null;
  private worldData: WorldData | null = null;
  private buildingSnapshot: BuildingSnapshot | null = null;
  private terrainToolActive = false;
  private zoneToolActive = false;
  private utilityToolActive = false;
  private terraformMode: TerraformMode = 'raise';
  private terraformMeters = 1.0;
  private zoneType: ZoneType = ZoneType.Residential;
  private zoneHighDensity = false;
  private utilityType: UtilityType = UtilityType.PowerPlant;
  private isBrushDragging = false;
  private lastDragTileX = -1;
  private lastDragTileY = -1;
  private readonly reusableStats: RenderStats = {
    fps: 0,
    frameMs: 16.7,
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
    this.buildingRenderer = new BuildingRenderer(this.scene);
    this.utilityRenderer = new UtilityRenderer(this.scene);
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
        this.isBrushDragging = false;
        this.lastDragTileX = -1;
        this.lastDragTileY = -1;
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
    this.hemiLight = new THREE.HemisphereLight(0xd9eeff, 0x5d7052, 0.78);
    this.hemiLight.position.set(0, 50, 0);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
    this.dirLight.position.set(65, 95, 45);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;

    const halfExtent = (MAP_SIZE * TILE_SIZE) * 0.55;
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 360;
    this.dirLight.shadow.camera.left = -halfExtent;
    this.dirLight.shadow.camera.right = halfExtent;
    this.dirLight.shadow.camera.top = halfExtent;
    this.dirLight.shadow.camera.bottom = -halfExtent;
    this.dirLight.shadow.bias = -0.0005;

    this.scene.add(this.dirLight);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.utilityToolActive && e.button === 0) {
      this.tilePicker.update();
      if (this.tilePicker.state.valid) {
        const tx = this.tilePicker.state.tileX;
        const ty = this.tilePicker.state.tileY;
        if (this.utilityType === UtilityType.None) {
          this.removeUtilityCallback?.(tx, ty);
        } else {
          if (this.worldData) {
            const check = canPlaceUtility(this.worldData, tx, ty, this.utilityType);
            if (!check.ok) {
              const msg = check.reason === 'needs_water'
                ? 'Must be placed within 2 tiles of water!'
                : check.reason === 'occupied'
                  ? 'Tile is already occupied!'
                  : 'Cannot build on water!';
              this.actionErrorCallback?.(msg);
              return;
            }
          }
          this.placeUtilityCallback?.(tx, ty, this.utilityType);
        }
      }
      return;
    }

    if ((this.terrainToolActive || this.zoneToolActive) && e.button === 0) {
      this.isBrushDragging = true;
      this.tilePicker.update();
      if (this.tilePicker.state.valid) {
        this.lastDragTileX = this.tilePicker.state.tileX;
        this.lastDragTileY = this.tilePicker.state.tileY;
        if (this.terrainToolActive) {
          this.terraformCallback?.(
            this.tilePicker.state.tileX,
            this.tilePicker.state.tileY,
            this.tilePicker.state.brushSize,
            this.terraformMode,
            this.terraformMeters,
          );
        } else {
          this.paintZoneCallback?.(
            this.tilePicker.state.tileX,
            this.tilePicker.state.tileY,
            this.tilePicker.state.brushSize,
            this.zoneType,
            this.zoneHighDensity,
          );
        }
      }
      return;
    }

    if (!this.roadTool.isActive()) {
      if (e.button === 0 && this.inspectBuildingCallback && this.worldData && this.buildingSnapshot) {
        this.tilePicker.update();
        if (this.tilePicker.state.valid) {
          const tx = this.tilePicker.state.tileX;
          const ty = this.tilePicker.state.tileY;
          const bid = this.worldData.buildingId[ty * this.worldData.width + tx]!;
          if (bid >= 0 && this.buildingSnapshot.active[bid] === 1) {
            this.inspectBuildingCallback({
              tileX: this.buildingSnapshot.tileX[bid]!,
              tileY: this.buildingSnapshot.tileY[bid]!,
              zone: this.buildingSnapshot.zone[bid]! as ZoneType,
              level: this.buildingSnapshot.level[bid]!,
              lotSize: this.buildingSnapshot.size[bid]!,
              style: this.buildingSnapshot.style[bid]!,
              abandoned: this.buildingSnapshot.abandoned[bid] === 1,
            });
          } else {
            this.inspectBuildingCallback(null);
          }
        }
      }
      return;
    }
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
    this.buildingRenderer.setWorld(world);
    this.utilityRenderer.rebuildFromWorld(world);
    this.tilePicker.setWorld(world);
    this.roadTool.setWorld(world);
  }

  public setOverlayMode(mode: MapOverlayMode): void {
    this.terrainRenderer.setOverlayMode(mode);
  }

  public setUtilityType(type: UtilityType): void {
    this.utilityType = type;
  }

  public setUtilityCallbacks(callbacks: {
    onPlaceUtility?: (tileX: number, tileY: number, utilityType: UtilityType) => void;
    onRemoveUtility?: (tileX: number, tileY: number) => void;
    onUtilityPreview?: (valid: boolean, canPlace: boolean, reason?: 'unbuildable' | 'occupied' | 'needs_water') => void;
  }): void {
    this.placeUtilityCallback = callbacks.onPlaceUtility ?? null;
    this.removeUtilityCallback = callbacks.onRemoveUtility ?? null;
    this.utilityPreviewCallback = callbacks.onUtilityPreview ?? null;
  }

  public applyBuildingSnapshot(snapshot: BuildingSnapshot): void {
    this.buildingSnapshot = snapshot;
    this.buildingRenderer.applySnapshot(snapshot);
  }

  public setInspectBuildingCallback(cb: (info: InspectedBuilding | null) => void): void {
    this.inspectBuildingCallback = cb;
  }

  public applyRoadGraphSnapshot(snapshot: RoadGraphSnapshot): void {
    this.roadRenderer.setRoadGraphSnapshot(snapshot);
    this.roadTool.setRoadGraphSnapshot(snapshot);
  }

  public setToolMode(mode: ActiveToolMode): void {
    this.terrainToolActive = mode === 'terrain';
    this.zoneToolActive = mode === 'zone';
    this.utilityToolActive = mode === 'utility';
    this.isBrushDragging = false;
    this.roadTool.setToolMode(mode);
    this.roadPreviewCallback?.(this.roadTool.state);
  }

  public setZoneType(zoneType: ZoneType): void {
    this.zoneType = zoneType;
  }

  public setZoneDensity(highDensity: boolean): void {
    this.zoneHighDensity = highDensity;
  }

  public setPaintZoneCallback(
    cb: (tileX: number, tileY: number, brushSize: number, zoneType: ZoneType, highDensity: boolean) => void,
  ): void {
    this.paintZoneCallback = cb;
  }

  public setZonePreviewCallback(cb: (valid: boolean, zoneable: boolean, brushSize: number) => void): void {
    this.zonePreviewCallback = cb;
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

  public setSimClock(tick: number, speed: number): void {
    this.simTick = tick;
    this.simSpeed = speed;
    this.tickProgress = 0;
  }

  public getDayPhaseLabel(): string {
    const phase = ((this.simTick % TICKS_PER_DAY) / TICKS_PER_DAY);
    if (phase < 0.2) return 'Dawn';
    if (phase < 0.65) return 'Day';
    if (phase < 0.8) return 'Dusk';
    return 'Night';
  }

  public setActionErrorCallback(cb: (message: string) => void): void {
    this.actionErrorCallback = cb;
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

  private updateDayNightCycle(dt: number): void {
    if (this.simSpeed > 0) {
      this.tickProgress = Math.min(1, this.tickProgress + dt * 5 * this.simSpeed);
    }
    const phase = ((this.simTick + this.tickProgress) % TICKS_PER_DAY) / TICKS_PER_DAY;

    if (phase < 0.2) {
      // Dawn: Night -> Dawn -> Day
      const t = phase / 0.2;
      this.skyColor.copy(SKY_NIGHT).lerp(SKY_DAWN, Math.min(1, t * 2));
      if (t > 0.5) this.skyColor.lerp(SKY_DAY, (t - 0.5) * 2);
      this.dirLight.color.copy(DIR_NIGHT).lerp(DIR_DAWN, Math.min(1, t * 2));
      if (t > 0.5) this.dirLight.color.lerp(DIR_DAY, (t - 0.5) * 2);
      this.hemiLight.color.copy(HEMI_NIGHT).lerp(HEMI_DAY, t);
      this.dirLight.intensity = 0.4 + 0.95 * t;
      this.hemiLight.intensity = 0.36 + 0.42 * t;
    } else if (phase < 0.65) {
      // Full Day
      this.skyColor.copy(SKY_DAY);
      this.dirLight.color.copy(DIR_DAY);
      this.hemiLight.color.copy(HEMI_DAY);
      this.dirLight.intensity = 1.35;
      this.hemiLight.intensity = 0.78;
    } else if (phase < 0.8) {
      // Dusk: Day -> Dusk -> Night
      const t = (phase - 0.65) / 0.15;
      this.skyColor.copy(SKY_DAY).lerp(SKY_DUSK, Math.min(1, t * 2));
      if (t > 0.5) this.skyColor.lerp(SKY_NIGHT, (t - 0.5) * 2);
      this.dirLight.color.copy(DIR_DAY).lerp(DIR_DUSK, Math.min(1, t * 2));
      if (t > 0.5) this.dirLight.color.lerp(DIR_NIGHT, (t - 0.5) * 2);
      this.hemiLight.color.copy(HEMI_DAY).lerp(HEMI_NIGHT, t);
      this.dirLight.intensity = 1.35 - 0.95 * t;
      this.hemiLight.intensity = 0.78 - 0.42 * t;
    } else {
      // Night
      this.skyColor.copy(SKY_NIGHT);
      this.dirLight.color.copy(DIR_NIGHT);
      this.hemiLight.color.copy(HEMI_NIGHT);
      this.dirLight.intensity = 0.4;
      this.hemiLight.intensity = 0.36;
    }

    (this.scene.background as THREE.Color).copy(this.skyColor);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.skyColor);
    }
  }

  private loop(now: number): void {
    this.rafId = requestAnimationFrame(this.onFrameBound);

    const dt = (now - this.lastFrameTime) * 0.001;
    this.lastFrameTime = now;

    this.updateDayNightCycle(dt);
    this.cameraController.update(dt);
    this.tilePicker.update();
    this.buildingRenderer.update(dt);

    if (this.terrainToolActive) {
      const pick = this.tilePicker.state;
      let elev = 0;
      if (pick.valid && this.worldData) {
        elev = this.worldData.terrainHeight[pick.tileY * this.worldData.width + pick.tileX]!;
      }
      this.terrainPreviewCallback?.(pick.valid, elev, pick.brushSize);

      if (
        this.isBrushDragging &&
        pick.valid &&
        (pick.tileX !== this.lastDragTileX || pick.tileY !== this.lastDragTileY)
      ) {
        this.lastDragTileX = pick.tileX;
        this.lastDragTileY = pick.tileY;
        this.terraformCallback?.(
          pick.tileX,
          pick.tileY,
          pick.brushSize,
          this.terraformMode,
          this.terraformMeters,
        );
      }
    } else if (this.zoneToolActive) {
      const pick = this.tilePicker.state;
      let zoneable = false;
      if (pick.valid && this.worldData) {
        const idx = pick.tileY * this.worldData.width + pick.tileX;
        const dist = this.worldData.roadDist[idx]!;
        zoneable = isTileBuildable(this.worldData, pick.tileX, pick.tileY) &&
          this.worldData.road[idx] === 0 &&
          dist >= 1 &&
          dist <= 4;
      }
      this.zonePreviewCallback?.(pick.valid, zoneable, pick.brushSize);

      if (
        this.isBrushDragging &&
        pick.valid &&
        (pick.tileX !== this.lastDragTileX || pick.tileY !== this.lastDragTileY)
      ) {
        this.lastDragTileX = pick.tileX;
        this.lastDragTileY = pick.tileY;
        this.paintZoneCallback?.(
          pick.tileX,
          pick.tileY,
          pick.brushSize,
          this.zoneType,
          this.zoneHighDensity,
        );
      }
    } else if (this.utilityToolActive) {
      const pick = this.tilePicker.state;
      if (pick.valid && this.worldData && this.utilityType !== UtilityType.None) {
        const res = canPlaceUtility(this.worldData, pick.tileX, pick.tileY, this.utilityType);
        this.utilityPreviewCallback?.(true, res.ok, res.reason);
      } else {
        this.utilityPreviewCallback?.(pick.valid, true);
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
      this.currentFrameMs = elapsed / Math.max(this.frameCount, 1);
      this.frameCount = 0;
      this.lastSampleTime = now;
    }

    if (this.statsCallback && (elapsed >= 250 || tileChanged)) {
      this.reusableStats.fps = this.currentFps;
      this.reusableStats.frameMs = this.currentFrameMs;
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
    this.utilityRenderer.dispose();
    this.buildingRenderer.dispose();
    this.roadRenderer.dispose();
    this.tilePicker.dispose();
    this.cameraController.dispose();
    this.terrainRenderer.dispose();
    this.renderer.dispose();
  }
}
