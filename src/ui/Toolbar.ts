import { RoadType } from '../data/roadTypes';
import { UtilityType, ZoneType } from '../data/world';
import type { ActiveToolMode, RoadDrawMode, RoadPreviewState } from '../render/RoadTool';
import type { MapOverlayMode } from '../render/TerrainRenderer';
import type { TerraformMode } from '../sim/terrainGen';
import { UTILITY_COSTS } from '../sim/utilitySim';

export interface ToolbarCallbacks {
  onToolModeChange?: (mode: ActiveToolMode) => void;
  onDrawModeChange?: (mode: RoadDrawMode) => void;
  onRoadTypeChange?: (type: RoadType) => void;
  onTerraformModeChange?: (mode: TerraformMode) => void;
  onTerraformMetersChange?: (meters: number) => void;
  onZoneTypeChange?: (zoneType: ZoneType) => void;
  onZoneDensityChange?: (highDensity: boolean) => void;
  onUtilityTypeChange?: (utilityType: UtilityType) => void;
  onOverlayChange?: (overlay: MapOverlayMode) => void;
}

export class Toolbar {
  private readonly root: HTMLDivElement;
  private readonly roadSubBar: HTMLDivElement;
  private readonly terrainSubBar: HTMLDivElement;
  private readonly zoneSubBar: HTMLDivElement;
  private readonly utilitySubBar: HTMLDivElement;
  private readonly previewPill: HTMLDivElement;
  private readonly metersLabel: HTMLSpanElement;
  private readonly metersInput: HTMLInputElement;

  private readonly toolButtons = new Map<ActiveToolMode, HTMLButtonElement>();
  private readonly drawModeButtons = new Map<RoadDrawMode, HTMLButtonElement>();
  private readonly roadTypeButtons = new Map<RoadType, HTMLButtonElement>();
  private readonly terraformButtons = new Map<TerraformMode, HTMLButtonElement>();
  private readonly zoneButtons = new Map<ZoneType, HTMLButtonElement>();
  private readonly densityButtons = new Map<boolean, HTMLButtonElement>();
  private readonly utilityButtons = new Map<UtilityType, HTMLButtonElement>();
  private readonly overlayButtons = new Map<MapOverlayMode, HTMLButtonElement>();

  private activeTool: ActiveToolMode = 'none';
  private terraformMode: TerraformMode = 'raise';
  private terraformMeters = 1.0;
  private zoneType: ZoneType = ZoneType.Residential;
  private zoneHighDensity = false;
  private utilityType: UtilityType = UtilityType.PowerPlant;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: ToolbarCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'toolbar';

    this.previewPill = document.createElement('div');
    this.previewPill.className = 'road-preview-pill hidden';

    // Sub-bar for Road tool options
    this.roadSubBar = document.createElement('div');
    this.roadSubBar.className = 'toolbar-subbar hidden';

    const drawModes: Array<{ id: RoadDrawMode; label: string; tip: string }> = [
      { id: 'straight', label: 'Straight', tip: '2-click straight road' },
      { id: 'curve', label: 'Curve', tip: '3-click quadratic Bezier curve' },
    ];
    for (const dm of drawModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = dm.id === 'straight' ? 'sub-btn active' : 'sub-btn';
      btn.textContent = dm.label;
      btn.dataset.tip = dm.tip;
      btn.addEventListener('click', () => {
        for (const [k, b] of this.drawModeButtons) b.classList.toggle('active', k === dm.id);
        callbacks.onDrawModeChange?.(dm.id);
      });
      this.drawModeButtons.set(dm.id, btn);
      this.roadSubBar.appendChild(btn);
    }

    const sep = document.createElement('span');
    sep.className = 'sub-sep';
    this.roadSubBar.appendChild(sep);

    const roadTypes: Array<{ id: RoadType; label: string; tip: string }> = [
      { id: RoadType.Street, label: 'Street ($10/t)', tip: '2-lane local street ($10/tile)' },
      { id: RoadType.Avenue, label: 'Avenue ($22/t)', tip: 'Wide 4-lane avenue ($22/tile)' },
      { id: RoadType.Highway, label: 'Highway ($40/t)', tip: 'High-speed highway ($40/tile)' },
    ];
    for (const rt of roadTypes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = rt.id === RoadType.Street ? 'sub-btn active' : 'sub-btn';
      btn.textContent = rt.label;
      btn.dataset.tip = rt.tip;
      btn.addEventListener('click', () => {
        for (const [k, b] of this.roadTypeButtons) b.classList.toggle('active', k === rt.id);
        callbacks.onRoadTypeChange?.(rt.id);
      });
      this.roadTypeButtons.set(rt.id, btn);
      this.roadSubBar.appendChild(btn);
    }

    // Sub-bar for Terrain brush
    this.terrainSubBar = document.createElement('div');
    this.terrainSubBar.className = 'toolbar-subbar hidden';

    const terraformModes: Array<{ id: TerraformMode; label: string; tip: string }> = [
      { id: 'raise', label: 'Raise', tip: 'Elevate land by Step (m) ($15)' },
      { id: 'dig', label: 'Dig', tip: 'Lower land by Step (m) ($15)' },
      { id: 'flatten', label: 'Flatten', tip: 'Level land to exact Level (m) ($15)' },
    ];
    for (const tm of terraformModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = tm.id === 'raise' ? 'sub-btn active' : 'sub-btn';
      btn.textContent = tm.label;
      btn.dataset.tip = tm.tip;
      btn.addEventListener('click', () => {
        this.terraformMode = tm.id;
        for (const [k, b] of this.terraformButtons) b.classList.toggle('active', k === tm.id);
        this.metersLabel.textContent = tm.id === 'flatten' ? 'Level (m):' : 'Step (m):';
        callbacks.onTerraformModeChange?.(tm.id);
      });
      this.terraformButtons.set(tm.id, btn);
      this.terrainSubBar.appendChild(btn);
    }

    const sep2 = document.createElement('span');
    sep2.className = 'sub-sep';
    this.terrainSubBar.appendChild(sep2);

    this.metersLabel = document.createElement('span');
    this.metersLabel.className = 'sub-label';
    this.metersLabel.textContent = 'Step (m):';
    this.terrainSubBar.appendChild(this.metersLabel);

    this.metersInput = document.createElement('input');
    this.metersInput.type = 'number';
    this.metersInput.className = 'meters-input';
    this.metersInput.step = '0.5';
    this.metersInput.min = '-8';
    this.metersInput.max = '25';
    this.metersInput.value = '1';
    this.metersInput.addEventListener('input', () => {
      const val = Number.parseFloat(this.metersInput.value);
      if (Number.isFinite(val)) {
        this.terraformMeters = val;
        callbacks.onTerraformMetersChange?.(val);
      }
    });
    this.terrainSubBar.appendChild(this.metersInput);

    // Sub-bar for Zone tool
    this.zoneSubBar = document.createElement('div');
    this.zoneSubBar.className = 'toolbar-subbar hidden';

    const zones: Array<{ id: ZoneType; label: string; dotColor?: string; tip: string }> = [
      { id: ZoneType.Residential, label: 'Residential', dotColor: '#22c55e', tip: 'Paint housing (free, near roads)' },
      { id: ZoneType.Commercial, label: 'Commercial', dotColor: '#3b82f6', tip: 'Paint shops & offices (free, near roads)' },
      { id: ZoneType.Industrial, label: 'Industrial', dotColor: '#eab308', tip: 'Paint factories & goods (free, near roads)' },
      { id: ZoneType.None, label: 'Erase', tip: 'Clear zones & demolish buildings' },
    ];
    for (const z of zones) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = z.id === ZoneType.Residential ? 'sub-btn active' : 'sub-btn';
      btn.dataset.tip = z.tip;
      if (z.dotColor) {
        const dot = document.createElement('span');
        dot.className = 'zone-dot';
        dot.style.backgroundColor = z.dotColor;
        btn.appendChild(dot);
      }
      btn.appendChild(document.createTextNode(z.label));
      btn.addEventListener('click', () => {
        this.zoneType = z.id;
        for (const [k, b] of this.zoneButtons) b.classList.toggle('active', k === z.id);
        callbacks.onZoneTypeChange?.(z.id);
      });
      this.zoneButtons.set(z.id, btn);
      this.zoneSubBar.appendChild(btn);
    }

    const sep3 = document.createElement('span');
    sep3.className = 'sub-sep';
    this.zoneSubBar.appendChild(sep3);

    const densities: Array<{ high: boolean; label: string; tip: string }> = [
      { high: false, label: 'Low', tip: 'Low-density 1x1 lots' },
      { high: true, label: 'High', tip: 'High-density 2x2 apartments & towers' },
    ];
    for (const d of densities) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = !d.high ? 'sub-btn active' : 'sub-btn';
      btn.textContent = d.label;
      btn.dataset.tip = d.tip;
      btn.addEventListener('click', () => {
        this.zoneHighDensity = d.high;
        for (const [k, b] of this.densityButtons) b.classList.toggle('active', k === d.high);
        callbacks.onZoneDensityChange?.(d.high);
      });
      this.densityButtons.set(d.high, btn);
      this.zoneSubBar.appendChild(btn);
    }

    // Sub-bar for Utilities tool
    this.utilitySubBar = document.createElement('div');
    this.utilitySubBar.className = 'toolbar-subbar hidden';

    const utilities: Array<{ id: UtilityType; label: string; tip: string }> = [
      { id: UtilityType.PowerPlant, label: 'Power Plant ($250)', tip: '120 MW capacity ($25/day upkeep)' },
      { id: UtilityType.WaterPump, label: 'Water Pump ($180)', tip: '140 water, must be near water ($15/day)' },
      { id: UtilityType.SewageOutlet, label: 'Sewage ($160)', tip: '140 sewage, must be near water ($12/day)' },
      { id: UtilityType.None, label: 'Remove', tip: 'Remove a utility building' },
    ];
    for (const u of utilities) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = u.id === UtilityType.PowerPlant ? 'sub-btn active' : 'sub-btn';
      btn.textContent = u.label;
      btn.dataset.tip = u.tip;
      btn.addEventListener('click', () => {
        this.utilityType = u.id;
        for (const [k, b] of this.utilityButtons) b.classList.toggle('active', k === u.id);
        callbacks.onUtilityTypeChange?.(u.id);
      });
      this.utilityButtons.set(u.id, btn);
      this.utilitySubBar.appendChild(btn);
    }

    // Grouped main bar: [Build] | [Edit] | [Overlays]
    const bar = document.createElement('div');
    bar.className = 'toolbar-bar';

    const buildTools: Array<{ id: ActiveToolMode; label: string; tip: string }> = [
      { id: 'road', label: 'Road (R)', tip: 'Draw straight or curved roads [R]' },
      { id: 'zone', label: 'Zone (Z)', tip: 'Paint R/C/I zones near roads [Z]' },
      { id: 'utility', label: 'Utilities (U)', tip: 'Place power, water & sewage [U]' },
    ];
    const editTools: Array<{ id: ActiveToolMode; label: string; tip: string }> = [
      { id: 'upgrade', label: 'Upgrade (G)', tip: 'Upgrade Street to Avenue ($50) [G]' },
      { id: 'bulldoze', label: 'Bulldoze (B)', tip: 'Remove road segments [B]' },
      { id: 'terrain', label: 'Terrain (T)', tip: 'Raise, dig, or flatten land ($15) [T]' },
    ];

    const addGroup = (
      groupLabel: string,
      items: Array<{ id: ActiveToolMode; label: string; tip: string }>,
    ) => {
      const grp = document.createElement('div');
      grp.className = 'toolbar-group';
      const lbl = document.createElement('span');
      lbl.className = 'toolbar-group-label';
      lbl.textContent = groupLabel;
      grp.appendChild(lbl);

      for (const t of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toolbar-btn';
        btn.textContent = t.label;
        btn.dataset.tip = t.tip;
        btn.addEventListener('click', () => {
          const next: ActiveToolMode = this.activeTool === t.id ? 'none' : t.id;
          this.setToolMode(next);
          callbacks.onToolModeChange?.(next);
        });
        this.toolButtons.set(t.id, btn);
        grp.appendChild(btn);
      }
      bar.appendChild(grp);
    };

    addGroup('Build', buildTools);

    const sepBar1 = document.createElement('span');
    sepBar1.className = 'sub-sep';
    bar.appendChild(sepBar1);

    addGroup('Edit', editTools);

    const sepBar2 = document.createElement('span');
    sepBar2.className = 'sub-sep';
    bar.appendChild(sepBar2);

    const overlayGrp = document.createElement('div');
    overlayGrp.className = 'toolbar-group';
    const ovLbl = document.createElement('span');
    ovLbl.className = 'toolbar-group-label';
    ovLbl.textContent = 'View';
    overlayGrp.appendChild(ovLbl);

    const overlays: Array<{ id: MapOverlayMode; label: string; tip: string }> = [
      { id: 'none', label: 'Map (M)', tip: 'Standard terrain & zone view [M]' },
      { id: 'power', label: 'Power (P)', tip: 'Power grid coverage overlay [P]' },
      { id: 'water', label: 'Water (V)', tip: 'Water & sewage coverage overlay [V]' },
    ];
    for (const ov of overlays) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = ov.id === 'none' ? 'sub-btn active' : 'sub-btn';
      btn.textContent = ov.label;
      btn.dataset.tip = ov.tip;
      btn.addEventListener('click', () => {
        this.setOverlayMode(ov.id);
        callbacks.onOverlayChange?.(ov.id);
      });
      this.overlayButtons.set(ov.id, btn);
      overlayGrp.appendChild(btn);
    }
    bar.appendChild(overlayGrp);

    this.root.appendChild(this.previewPill);
    this.root.appendChild(this.roadSubBar);
    this.root.appendChild(this.terrainSubBar);
    this.root.appendChild(this.zoneSubBar);
    this.root.appendChild(this.utilitySubBar);
    this.root.appendChild(bar);
    parent.appendChild(this.root);
  }

  public setToolMode(mode: ActiveToolMode): void {
    this.activeTool = mode;
    for (const [k, btn] of this.toolButtons) {
      btn.classList.toggle('active', k === mode);
    }
    this.roadSubBar.classList.toggle('hidden', mode !== 'road');
    this.terrainSubBar.classList.toggle('hidden', mode !== 'terrain');
    this.zoneSubBar.classList.toggle('hidden', mode !== 'zone');
    this.utilitySubBar.classList.toggle('hidden', mode !== 'utility');
    this.previewPill.classList.toggle('hidden', mode === 'none');
  }

  public getToolMode(): ActiveToolMode {
    return this.activeTool;
  }

  public setOverlayMode(mode: MapOverlayMode): void {
    for (const [k, b] of this.overlayButtons) {
      b.classList.toggle('active', k === mode);
    }
  }

  public updateUtilityPreview(
    tileValid: boolean,
    canPlace: boolean,
    reason?: 'unbuildable' | 'occupied' | 'needs_water',
  ): void {
    if (this.activeTool !== 'utility') return;
    this.previewPill.classList.remove('hidden');

    if (this.utilityType === UtilityType.None) {
      this.previewPill.classList.remove('invalid');
      this.previewPill.textContent = 'Click a utility building to remove it';
      return;
    }

    const name = this.utilityType === UtilityType.PowerPlant
      ? 'Power Plant'
      : this.utilityType === UtilityType.WaterPump
        ? 'Water Pump'
        : 'Sewage Outlet';
    const cost = UTILITY_COSTS[this.utilityType] ?? 0;

    if (tileValid && !canPlace) {
      this.previewPill.classList.add('invalid');
      if (reason === 'needs_water') {
        this.previewPill.textContent = `${name} — Must be placed near water`;
      } else if (reason === 'occupied') {
        this.previewPill.textContent = `${name} — Tile occupied`;
      } else {
        this.previewPill.textContent = `${name} — Cannot build on water`;
      }
    } else {
      this.previewPill.classList.remove('invalid');
      this.previewPill.textContent = `Place ${name} ($${cost})`;
    }
  }

  public updateTerrainPreview(tileValid: boolean, elevation: number, brushSize: number): void {
    if (this.activeTool !== 'terrain') return;
    this.previewPill.classList.remove('hidden', 'invalid');
    const actionText = this.terraformMode === 'raise'
      ? `Raise +${Math.abs(this.terraformMeters).toFixed(1)}m`
      : this.terraformMode === 'dig'
        ? `Dig -${Math.abs(this.terraformMeters).toFixed(1)}m`
        : `Flatten to ${this.terraformMeters.toFixed(1)}m`;
    const elevText = tileValid ? `Tile elev: ${elevation.toFixed(1)}m` : 'Hover terrain';
    this.previewPill.textContent = `${actionText} | ${elevText} | Brush ${brushSize}x${brushSize} | $15`;
  }

  public updateZonePreview(tileValid: boolean, zoneable: boolean, brushSize: number): void {
    if (this.activeTool !== 'zone') return;
    this.previewPill.classList.remove('hidden');

    if (this.zoneType === ZoneType.None) {
      this.previewPill.classList.remove('invalid');
      this.previewPill.textContent = `Erase Zone | Brush ${brushSize}x${brushSize}`;
      return;
    }

    const name = this.zoneType === ZoneType.Residential
      ? 'Residential'
      : this.zoneType === ZoneType.Commercial
        ? 'Commercial'
        : 'Industrial';
    const dens = this.zoneHighDensity ? 'High' : 'Low';

    if (tileValid && !zoneable) {
      this.previewPill.classList.add('invalid');
      this.previewPill.textContent = `${name} (${dens}) — Needs road within 4 tiles`;
    } else {
      this.previewPill.classList.remove('invalid');
      this.previewPill.textContent = `Paint ${name} (${dens}) | Brush ${brushSize}x${brushSize}`;
    }
  }

  public updatePreview(state: RoadPreviewState): void {
    if (state.toolMode === 'terrain' || state.toolMode === 'zone' || state.toolMode === 'utility') return;
    if (state.toolMode === 'none') {
      this.previewPill.classList.add('hidden');
      return;
    }

    this.previewPill.classList.remove('hidden');

    if (state.toolMode === 'bulldoze') {
      if (state.reason === 'no_target') {
        this.previewPill.textContent = 'Bulldoze: Hover a road to remove';
        this.previewPill.classList.remove('invalid');
      } else {
        this.previewPill.textContent = `Click to remove road (${state.length.toFixed(1)} tiles)`;
        this.previewPill.classList.add('invalid');
      }
      return;
    }

    if (state.toolMode === 'upgrade') {
      if (state.reason === 'no_target') {
        this.previewPill.textContent = 'Upgrade: Hover a Street to upgrade to Avenue ($50)';
        this.previewPill.classList.remove('invalid');
      } else if (state.reason === 'max_tier') {
        this.previewPill.textContent = 'Already Avenue / Highway';
        this.previewPill.classList.add('invalid');
      } else {
        this.previewPill.textContent = `Upgrade to Avenue | Cost: $50`;
        this.previewPill.classList.remove('invalid');
      }
      return;
    }

    if (state.stage === 0) {
      this.previewPill.textContent = state.drawMode === 'curve'
        ? 'Curve: Click start point'
        : 'Straight: Click start point';
      this.previewPill.classList.remove('invalid');
      return;
    }

    if (state.drawMode === 'curve' && state.stage === 1) {
      this.previewPill.textContent = 'Curve: Click control point (bend)';
      this.previewPill.classList.remove('invalid');
      return;
    }

    if (state.reason === 'water') {
      this.previewPill.textContent = `Blocked: Water | Cost: $${state.cost}`;
      this.previewPill.classList.add('invalid');
    } else if (state.reason === 'steep') {
      this.previewPill.textContent = `Blocked: Too steep | Cost: $${state.cost}`;
      this.previewPill.classList.add('invalid');
    } else if (state.reason === 'too_short') {
      this.previewPill.textContent = 'Move cursor to extend road...';
      this.previewPill.classList.remove('invalid');
    } else {
      this.previewPill.textContent = `Road: ${state.length.toFixed(1)} tiles | Cost: $${state.cost}`;
      this.previewPill.classList.remove('invalid');
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
