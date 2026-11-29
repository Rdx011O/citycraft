import type { SimSpeed } from '../data/protocol';
import type { RenderStats } from '../render/SceneManager';

export interface OverlayCallbacks {
  onBrushChange?: (size: number) => void;
  onSpeedChange?: (speed: SimSpeed) => void;
  onSeedChange?: (seed: number) => void;
}

export class StatsOverlay {
  private readonly root: HTMLDivElement;
  private readonly fpsSpan: HTMLSpanElement;
  private readonly drawsSpan: HTMLSpanElement;
  private readonly tileSpan: HTMLSpanElement;
  private readonly tickSpan: HTMLSpanElement;
  private readonly roadsSpan: HTMLSpanElement;
  private readonly buildingsSpan: HTMLSpanElement;
  private readonly seedInput: HTMLInputElement;
  private readonly brushButtons: HTMLButtonElement[] = [];
  private readonly speedButtons = new Map<SimSpeed, HTMLButtonElement>();
  private activeBrush = 1;
  private activeSpeed: SimSpeed = 1;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: OverlayCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'stats-overlay';

    const fpsRow = document.createElement('div');
    fpsRow.textContent = 'FPS: ';
    this.fpsSpan = document.createElement('span');
    this.fpsSpan.textContent = '--';
    fpsRow.appendChild(this.fpsSpan);

    const drawsRow = document.createElement('div');
    drawsRow.textContent = 'Draw calls: ';
    this.drawsSpan = document.createElement('span');
    this.drawsSpan.textContent = '--';
    drawsRow.appendChild(this.drawsSpan);

    const tileRow = document.createElement('div');
    tileRow.textContent = 'Tile: ';
    this.tileSpan = document.createElement('span');
    this.tileSpan.textContent = '--';
    tileRow.appendChild(this.tileSpan);

    const tickRow = document.createElement('div');
    tickRow.textContent = 'Sim tick: ';
    this.tickSpan = document.createElement('span');
    this.tickSpan.textContent = '0';
    tickRow.appendChild(this.tickSpan);

    const roadsRow = document.createElement('div');
    roadsRow.textContent = 'Roads: ';
    this.roadsSpan = document.createElement('span');
    this.roadsSpan.textContent = '0N / 0E';
    roadsRow.appendChild(this.roadsSpan);

    const bldRow = document.createElement('div');
    bldRow.textContent = 'Buildings: ';
    this.buildingsSpan = document.createElement('span');
    this.buildingsSpan.textContent = '0';
    bldRow.appendChild(this.buildingsSpan);

    // Speed controls: Pause, 1x, 2x, 3x
    const speedRow = document.createElement('div');
    speedRow.className = 'control-row';
    const speedLabel = document.createElement('span');
    speedLabel.textContent = 'Speed: ';
    speedRow.appendChild(speedLabel);

    const speeds: Array<{ value: SimSpeed; label: string }> = [
      { value: 0, label: 'Pause' },
      { value: 1, label: '1x' },
      { value: 2, label: '2x' },
      { value: 3, label: '3x' },
    ];
    for (const s of speeds) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = s.value === 1 ? 'ctrl-btn active' : 'ctrl-btn';
      btn.textContent = s.label;
      btn.addEventListener('click', () => {
        this.setSpeed(s.value);
        callbacks.onSpeedChange?.(s.value);
      });
      this.speedButtons.set(s.value, btn);
      speedRow.appendChild(btn);
    }

    // Brush size controls: 1-5
    const brushRow = document.createElement('div');
    brushRow.className = 'control-row';
    const brushLabel = document.createElement('span');
    brushLabel.textContent = 'Brush: ';
    brushRow.appendChild(brushLabel);

    for (let size = 1; size <= 5; size++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = size === 1 ? 'brush-btn active' : 'brush-btn';
      btn.textContent = String(size);
      btn.addEventListener('click', () => {
        this.setActiveBrush(size);
        callbacks.onBrushChange?.(size);
      });
      this.brushButtons.push(btn);
      brushRow.appendChild(btn);
    }

    // Seed controls
    const seedRow = document.createElement('div');
    seedRow.className = 'control-row';
    const seedLabel = document.createElement('span');
    seedLabel.textContent = 'Seed: ';
    seedRow.appendChild(seedLabel);

    this.seedInput = document.createElement('input');
    this.seedInput.type = 'number';
    this.seedInput.className = 'seed-input';
    this.seedInput.value = '1337';
    this.seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const parsed = Number.parseInt(this.seedInput.value, 10);
        if (Number.isFinite(parsed)) {
          callbacks.onSeedChange?.(parsed);
        }
      }
    });
    seedRow.appendChild(this.seedInput);

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'ctrl-btn';
    applyBtn.textContent = 'Set';
    applyBtn.addEventListener('click', () => {
      const parsed = Number.parseInt(this.seedInput.value, 10);
      if (Number.isFinite(parsed)) {
        callbacks.onSeedChange?.(parsed);
      }
    });
    seedRow.appendChild(applyBtn);

    const randBtn = document.createElement('button');
    randBtn.type = 'button';
    randBtn.className = 'ctrl-btn';
    randBtn.textContent = 'Rand';
    randBtn.addEventListener('click', () => {
      const nextSeed = Math.floor(Math.random() * 100000);
      this.seedInput.value = String(nextSeed);
      callbacks.onSeedChange?.(nextSeed);
    });
    seedRow.appendChild(randBtn);

    this.root.appendChild(fpsRow);
    this.root.appendChild(drawsRow);
    this.root.appendChild(tileRow);
    this.root.appendChild(tickRow);
    this.root.appendChild(roadsRow);
    this.root.appendChild(bldRow);
    this.root.appendChild(speedRow);
    this.root.appendChild(brushRow);
    this.root.appendChild(seedRow);
    parent.appendChild(this.root);
  }

  public setActiveBrush(size: number): void {
    if (size === this.activeBrush) return;
    this.activeBrush = size;
    for (let i = 0; i < this.brushButtons.length; i++) {
      const btn = this.brushButtons[i];
      if (!btn) continue;
      btn.classList.toggle('active', i + 1 === size);
    }
  }

  public setSpeed(speed: SimSpeed): void {
    if (speed === this.activeSpeed) return;
    this.activeSpeed = speed;
    for (const [val, btn] of this.speedButtons) {
      btn.classList.toggle('active', val === speed);
    }
  }

  public setTick(tick: number): void {
    this.tickSpan.textContent = String(tick);
  }

  public setRoadCounts(nodes: number, edges: number): void {
    this.roadsSpan.textContent = `${nodes}N / ${edges}E`;
  }

  public setBuildingCount(count: number): void {
    this.buildingsSpan.textContent = String(count);
  }

  public setSeed(seed: number): void {
    this.seedInput.value = String(seed);
  }

  public update(stats: RenderStats): void {
    this.fpsSpan.textContent = `${stats.fps} (${stats.frameMs.toFixed(1)} ms)`;
    this.drawsSpan.textContent = String(stats.drawCalls);
    if (!stats.tileValid) {
      this.tileSpan.textContent = '--';
    } else {
      this.tileSpan.textContent = stats.tileBuildable
        ? `(${stats.tileX}, ${stats.tileY})`
        : `(${stats.tileX}, ${stats.tileY}) [water]`;
    }
    this.setActiveBrush(stats.brushSize);
  }

  public dispose(): void {
    this.root.remove();
  }
}
