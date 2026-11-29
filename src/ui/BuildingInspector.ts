import { ZoneType } from '../data/world';

export interface InspectedBuilding {
  tileX: number;
  tileY: number;
  zone: ZoneType;
  level: number;
  lotSize: number;
  style: number;
  abandoned: boolean;
}

const RES_NAMES = [
  ['Oak Cottage', 'Maple Bungalow'],
  ['Cedar Townhouse', 'Birch Duplex'],
  ['Oakridge Apartments', 'Skyview Residences'],
];

const COM_NAMES = [
  ['Corner Market', 'Harbor Cafe'],
  ['Metro Offices', 'Central Plaza'],
  ['Apex Tower', 'Crown Financial'],
];

const IND_NAMES = [
  ['Ironworks Shop', 'Timber Depot'],
  ['Foundry Hall', 'Grain Silos'],
  ['Titan Manufacturing', 'Logistics Hub'],
];

const POP_BY_LEVEL = [0, 6, 18, 42];
const COM_JOBS_BY_LEVEL = [0, 4, 14, 32];
const IND_JOBS_BY_LEVEL = [0, 6, 16, 36];

export class BuildingInspector {
  private readonly root: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;
  private current: InspectedBuilding | null = null;

  constructor(
    parent: HTMLElement = document.body,
    onDemolish?: (tileX: number, tileY: number) => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'inspector-card hidden';

    const header = document.createElement('div');
    header.className = 'inspector-header';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'inspector-title';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'inspector-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.hide());

    header.appendChild(this.titleEl);
    header.appendChild(closeBtn);

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'inspector-sub';

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'inspector-stats';

    const actions = document.createElement('div');
    actions.className = 'inspector-actions';

    const demolishBtn = document.createElement('button');
    demolishBtn.type = 'button';
    demolishBtn.className = 'inspector-demolish';
    demolishBtn.textContent = 'Demolish';
    demolishBtn.addEventListener('click', () => {
      if (!this.current) return;
      onDemolish?.(this.current.tileX, this.current.tileY);
      this.hide();
    });
    actions.appendChild(demolishBtn);

    this.root.appendChild(header);
    this.root.appendChild(this.subtitleEl);
    this.root.appendChild(this.statsEl);
    this.root.appendChild(actions);
    parent.appendChild(this.root);
  }

  public show(info: InspectedBuilding): void {
    this.current = info;
    const lvlIdx = Math.max(1, Math.min(3, info.level)) - 1;
    const stIdx = info.style & 1;

    let name = 'Building';
    let zoneLabel = 'Zone';
    let capacityLabel = '';
    const mult = info.lotSize === 2 ? 2 : 1;

    if (info.zone === ZoneType.Residential) {
      name = RES_NAMES[lvlIdx]![stIdx]!;
      zoneLabel = 'Residential';
      capacityLabel = `Residents: ${POP_BY_LEVEL[info.level]! * mult}`;
    } else if (info.zone === ZoneType.Commercial) {
      name = COM_NAMES[lvlIdx]![stIdx]!;
      zoneLabel = 'Commercial';
      capacityLabel = `Jobs: ${COM_JOBS_BY_LEVEL[info.level]! * mult}`;
    } else if (info.zone === ZoneType.Industrial) {
      name = IND_NAMES[lvlIdx]![stIdx]!;
      zoneLabel = 'Industrial';
      capacityLabel = `Jobs: ${IND_JOBS_BY_LEVEL[info.level]! * mult}`;
    }

    this.titleEl.textContent = name;
    this.subtitleEl.textContent = `${zoneLabel} • Level ${info.level} • ${info.lotSize}×${info.lotSize} Lot`;
    this.statsEl.innerHTML =
      `<div>Status: <strong>${info.abandoned ? 'Abandoned (No Road)' : 'Active'}</strong></div>` +
      `<div>${capacityLabel}</div>` +
      `<div>Tile: (${info.tileX}, ${info.tileY})</div>`;

    this.root.classList.remove('hidden');
  }

  public hide(): void {
    this.current = null;
    this.root.classList.add('hidden');
  }

  public dispose(): void {
    this.root.remove();
  }
}
