import type { CityMetrics } from '../sim/buildingSim';
import type { UtilityStats } from '../sim/utilitySim';

export class RciMeter {
  private readonly root: HTMLDivElement;
  private readonly popSpan: HTMLSpanElement;
  private readonly jobsSpan: HTMLSpanElement;
  private readonly unempSpan: HTMLSpanElement;
  private readonly goodsSpan: HTMLSpanElement;
  private readonly powerSpan: HTMLSpanElement;
  private readonly waterSpan: HTMLSpanElement;
  private readonly sewageSpan: HTMLSpanElement;
  private readonly barR: HTMLDivElement;
  private readonly barC: HTMLDivElement;
  private readonly barI: HTMLDivElement;

  constructor(parent: HTMLElement = document.body) {
    this.root = document.createElement('div');
    this.root.className = 'rci-panel';

    const statsCol = document.createElement('div');
    statsCol.className = 'rci-stats';

    const popRow = document.createElement('div');
    popRow.textContent = 'Pop: ';
    this.popSpan = document.createElement('span');
    this.popSpan.textContent = '0';
    popRow.appendChild(this.popSpan);

    const jobsRow = document.createElement('div');
    jobsRow.textContent = 'Jobs: ';
    this.jobsSpan = document.createElement('span');
    this.jobsSpan.textContent = '0';
    jobsRow.appendChild(this.jobsSpan);

    const unempRow = document.createElement('div');
    unempRow.textContent = 'Unemp: ';
    this.unempSpan = document.createElement('span');
    this.unempSpan.textContent = '0%';
    unempRow.appendChild(this.unempSpan);

    const goodsRow = document.createElement('div');
    goodsRow.textContent = 'Goods: ';
    this.goodsSpan = document.createElement('span');
    this.goodsSpan.textContent = '0/0';
    goodsRow.appendChild(this.goodsSpan);

    const powerRow = document.createElement('div');
    powerRow.textContent = 'Power: ';
    this.powerSpan = document.createElement('span');
    this.powerSpan.textContent = '0/0 MW';
    powerRow.appendChild(this.powerSpan);

    const waterRow = document.createElement('div');
    waterRow.textContent = 'Water: ';
    this.waterSpan = document.createElement('span');
    this.waterSpan.textContent = '0/0';
    waterRow.appendChild(this.waterSpan);

    const sewageRow = document.createElement('div');
    sewageRow.textContent = 'Sewage: ';
    this.sewageSpan = document.createElement('span');
    this.sewageSpan.textContent = '0/0';
    sewageRow.appendChild(this.sewageSpan);

    statsCol.appendChild(popRow);
    statsCol.appendChild(jobsRow);
    statsCol.appendChild(unempRow);
    statsCol.appendChild(goodsRow);
    statsCol.appendChild(powerRow);
    statsCol.appendChild(waterRow);
    statsCol.appendChild(sewageRow);

    const meter = document.createElement('div');
    meter.className = 'rci-bars';

    this.barR = this.createBarColumn(meter, 'R', 'rci-fill-r');
    this.barC = this.createBarColumn(meter, 'C', 'rci-fill-c');
    this.barI = this.createBarColumn(meter, 'I', 'rci-fill-i');

    this.root.appendChild(meter);
    this.root.appendChild(statsCol);
    parent.appendChild(this.root);
  }

  private createBarColumn(parent: HTMLElement, label: string, fillClass: string): HTMLDivElement {
    const col = document.createElement('div');
    col.className = 'rci-col';

    const track = document.createElement('div');
    track.className = 'rci-track';

    const mid = document.createElement('div');
    mid.className = 'rci-midline';

    const fill = document.createElement('div');
    fill.className = `rci-fill ${fillClass}`;

    track.appendChild(mid);
    track.appendChild(fill);

    const lbl = document.createElement('div');
    lbl.className = 'rci-label';
    lbl.textContent = label;

    col.appendChild(track);
    col.appendChild(lbl);
    parent.appendChild(col);
    return fill;
  }

  private updateBar(fill: HTMLDivElement, demand: number): void {
    const clamped = Math.max(-1, Math.min(1, demand));
    const pct = Math.abs(clamped) * 50;
    fill.style.height = `${pct}%`;
    if (clamped >= 0) {
      fill.style.bottom = '50%';
      fill.style.top = 'auto';
    } else {
      fill.style.top = '50%';
      fill.style.bottom = 'auto';
    }
  }

  public update(metrics: CityMetrics, utilityStats?: UtilityStats): void {
    this.popSpan.textContent = String(metrics.population);
    this.jobsSpan.textContent = String(metrics.jobs);
    this.unempSpan.textContent = `${metrics.unemploymentPct}%`;
    this.goodsSpan.textContent = `${metrics.goodsProduced}/${metrics.goodsDemanded}`;
    if (utilityStats) {
      this.powerSpan.textContent = `${utilityStats.powerDemand}/${utilityStats.powerCapacity} MW`;
      this.waterSpan.textContent = `${utilityStats.waterDemand}/${utilityStats.waterCapacity}`;
      this.sewageSpan.textContent = `${utilityStats.sewageDemand}/${utilityStats.sewageCapacity}`;
    }
    this.updateBar(this.barR, metrics.demandR);
    this.updateBar(this.barC, metrics.demandC);
    this.updateBar(this.barI, metrics.demandI);
  }

  public dispose(): void {
    this.root.remove();
  }
}
