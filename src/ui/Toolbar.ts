import { RoadType } from '../data/roadTypes';
import type { ActiveToolMode, RoadDrawMode, RoadPreviewState } from '../render/RoadTool';
import type { TerraformMode } from '../sim/terrainGen';

export interface ToolbarCallbacks {
  onToolModeChange?: (mode: ActiveToolMode) => void;
  onDrawModeChange?: (mode: RoadDrawMode) => void;
  onRoadTypeChange?: (type: RoadType) => void;
  onTerraformModeChange?: (mode: TerraformMode) => void;
  onTerraformMetersChange?: (meters: number) => void;
}

export class Toolbar {
  private readonly root: HTMLDivElement;
  private readonly roadSubBar: HTMLDivElement;
  private readonly terrainSubBar: HTMLDivElement;
  private readonly previewPill: HTMLDivElement;
  private readonly metersLabel: HTMLSpanElement;
  private readonly metersInput: HTMLInputElement;

  private readonly toolButtons = new Map<ActiveToolMode, HTMLButtonElement>();
  private readonly drawModeButtons = new Map<RoadDrawMode, HTMLButtonElement>();
  private readonly roadTypeButtons = new Map<RoadType, HTMLButtonElement>();
  private readonly terraformButtons = new Map<TerraformMode, HTMLButtonElement>();

  private activeTool: ActiveToolMode = 'none';
  private terraformMode: TerraformMode = 'raise';
  private terraformMeters = 1.0;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: ToolbarCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'toolbar';

    this.previewPill = document.createElement('div');
    this.previewPill.className = 'road-preview-pill hidden';

    // Sub-bar for Road tool options (Straight/Curve + Street/Avenue/Highway)
    this.roadSubBar = document.createElement('div');
    this.roadSubBar.className = 'toolbar-subbar hidden';

    const drawModes: Array<{ id: RoadDrawMode; label: string }> = [
      { id: 'straight', label: 'Straight' },
      { id: 'curve', label: 'Curve' },
    ];
    for (const dm of drawModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = dm.id === 'straight' ? 'sub-btn active' : 'sub-btn';
      btn.textContent = dm.label;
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

    const roadTypes: Array<{ id: RoadType; label: string }> = [
      { id: RoadType.Street, label: 'Street' },
      { id: RoadType.Avenue, label: 'Avenue' },
      { id: RoadType.Highway, label: 'Highway' },
    ];
    for (const rt of roadTypes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = rt.id === RoadType.Street ? 'sub-btn active' : 'sub-btn';
      btn.textContent = rt.label;
      btn.addEventListener('click', () => {
        for (const [k, b] of this.roadTypeButtons) b.classList.toggle('active', k === rt.id);
        callbacks.onRoadTypeChange?.(rt.id);
      });
      this.roadTypeButtons.set(rt.id, btn);
      this.roadSubBar.appendChild(btn);
    }

    // Sub-bar for Terrain brush (Raise / Dig / Flatten + Meters input)
    this.terrainSubBar = document.createElement('div');
    this.terrainSubBar.className = 'toolbar-subbar hidden';

    const terraformModes: Array<{ id: TerraformMode; label: string }> = [
      { id: 'raise', label: 'Raise' },
      { id: 'dig', label: 'Dig' },
      { id: 'flatten', label: 'Flatten' },
    ];
    for (const tm of terraformModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = tm.id === 'raise' ? 'sub-btn active' : 'sub-btn';
      btn.textContent = tm.label;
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

    // Main bar: Road | Upgrade | Bulldoze | Terrain
    const bar = document.createElement('div');
    bar.className = 'toolbar-bar';

    const tools: Array<{ id: ActiveToolMode; label: string }> = [
      { id: 'road', label: 'Road' },
      { id: 'upgrade', label: 'Upgrade' },
      { id: 'bulldoze', label: 'Bulldoze' },
      { id: 'terrain', label: 'Terrain' },
    ];
    for (const t of tools) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toolbar-btn';
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        const next: ActiveToolMode = this.activeTool === t.id ? 'none' : t.id;
        this.setToolMode(next);
        callbacks.onToolModeChange?.(next);
      });
      this.toolButtons.set(t.id, btn);
      bar.appendChild(btn);
    }

    this.root.appendChild(this.previewPill);
    this.root.appendChild(this.roadSubBar);
    this.root.appendChild(this.terrainSubBar);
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
    this.previewPill.classList.toggle('hidden', mode === 'none');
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
    this.previewPill.textContent = `${actionText} | ${elevText} | Brush ${brushSize}x${brushSize}`;
  }

  public updatePreview(state: RoadPreviewState): void {
    if (state.toolMode === 'terrain') return;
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
        this.previewPill.textContent = 'Upgrade: Hover a Street to upgrade to Avenue';
        this.previewPill.classList.remove('invalid');
      } else if (state.reason === 'max_tier') {
        this.previewPill.textContent = 'Already Avenue / Highway';
        this.previewPill.classList.add('invalid');
      } else {
        this.previewPill.textContent = `Upgrade to Avenue | Cost: $${state.cost}`;
        this.previewPill.classList.remove('invalid');
      }
      return;
    }

    // Road build mode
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
