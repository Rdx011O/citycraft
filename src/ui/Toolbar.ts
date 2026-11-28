import { RoadType } from '../data/roadTypes';
import type { ActiveToolMode, RoadDrawMode, RoadPreviewState } from '../render/RoadTool';

export interface ToolbarCallbacks {
  onToolModeChange?: (mode: ActiveToolMode) => void;
  onDrawModeChange?: (mode: RoadDrawMode) => void;
  onRoadTypeChange?: (type: RoadType) => void;
}

export class Toolbar {
  private readonly root: HTMLDivElement;
  private readonly subBar: HTMLDivElement;
  private readonly previewPill: HTMLDivElement;

  private readonly toolButtons = new Map<ActiveToolMode, HTMLButtonElement>();
  private readonly drawModeButtons = new Map<RoadDrawMode, HTMLButtonElement>();
  private readonly roadTypeButtons = new Map<RoadType, HTMLButtonElement>();

  private activeTool: ActiveToolMode = 'none';

  constructor(
    parent: HTMLElement = document.body,
    callbacks: ToolbarCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'toolbar';

    this.previewPill = document.createElement('div');
    this.previewPill.className = 'road-preview-pill hidden';

    // Sub-bar for Road tool options (Straight/Curve + Street/Avenue/Highway)
    this.subBar = document.createElement('div');
    this.subBar.className = 'toolbar-subbar hidden';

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
      this.subBar.appendChild(btn);
    }

    const sep = document.createElement('span');
    sep.className = 'sub-sep';
    this.subBar.appendChild(sep);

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
      this.subBar.appendChild(btn);
    }

    // Main bar: Road | Upgrade | Bulldoze
    const bar = document.createElement('div');
    bar.className = 'toolbar-bar';

    const tools: Array<{ id: ActiveToolMode; label: string }> = [
      { id: 'road', label: 'Road' },
      { id: 'upgrade', label: 'Upgrade' },
      { id: 'bulldoze', label: 'Bulldoze' },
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
    this.root.appendChild(this.subBar);
    this.root.appendChild(bar);
    parent.appendChild(this.root);
  }

  public setToolMode(mode: ActiveToolMode): void {
    this.activeTool = mode;
    for (const [k, btn] of this.toolButtons) {
      btn.classList.toggle('active', k === mode);
    }
    this.subBar.classList.toggle('hidden', mode !== 'road');
    this.previewPill.classList.toggle('hidden', mode === 'none');
  }

  public updatePreview(state: RoadPreviewState): void {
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
