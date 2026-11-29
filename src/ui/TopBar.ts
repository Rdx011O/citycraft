import { formatGameDate, type EconomyState } from '../sim/economySim';

export interface TopBarCallbacks {
  onToggleBudget?: () => void;
  onToggleSaveLoad?: () => void;
}

export class TopBar {
  private readonly root: HTMLDivElement;
  private readonly moneySpan: HTMLSpanElement;
  private readonly netSpan: HTMLSpanElement;
  private readonly popSpan: HTMLSpanElement;
  private readonly dateSpan: HTMLSpanElement;
  private readonly bankruptBadge: HTMLSpanElement;
  private readonly toastEl: HTMLDivElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: TopBarCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'topbar';

    const moneyWrap = document.createElement('div');
    moneyWrap.className = 'topbar-item';
    this.moneySpan = document.createElement('span');
    this.moneySpan.className = 'topbar-money';
    this.moneySpan.textContent = '$10,000';
    this.netSpan = document.createElement('span');
    this.netSpan.className = 'topbar-net';
    this.netSpan.textContent = '(+$0/d)';
    moneyWrap.appendChild(this.moneySpan);
    moneyWrap.appendChild(this.netSpan);

    this.bankruptBadge = document.createElement('span');
    this.bankruptBadge.className = 'bankrupt-badge hidden';
    this.bankruptBadge.textContent = 'BANKRUPT';

    const popWrap = document.createElement('div');
    popWrap.className = 'topbar-item';
    popWrap.textContent = 'Pop: ';
    this.popSpan = document.createElement('span');
    this.popSpan.textContent = '0';
    popWrap.appendChild(this.popSpan);

    const dateWrap = document.createElement('div');
    dateWrap.className = 'topbar-item';
    this.dateSpan = document.createElement('span');
    this.dateSpan.textContent = 'Y1 M1 D1';
    dateWrap.appendChild(this.dateSpan);

    const budgetBtn = document.createElement('button');
    budgetBtn.type = 'button';
    budgetBtn.className = 'ctrl-btn';
    budgetBtn.textContent = 'Budget';
    budgetBtn.addEventListener('click', () => callbacks.onToggleBudget?.());

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ctrl-btn';
    saveBtn.textContent = 'Save / Load';
    saveBtn.addEventListener('click', () => callbacks.onToggleSaveLoad?.());

    this.root.appendChild(moneyWrap);
    this.root.appendChild(this.bankruptBadge);
    this.root.appendChild(popWrap);
    this.root.appendChild(dateWrap);
    this.root.appendChild(budgetBtn);
    this.root.appendChild(saveBtn);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'topbar-toast hidden';

    parent.appendChild(this.root);
    parent.appendChild(this.toastEl);
  }

  public update(economy: EconomyState, population: number, dayPhaseLabel?: string): void {
    this.moneySpan.textContent = `$${economy.money.toLocaleString()}`;
    this.moneySpan.classList.toggle('negative', economy.money < 0);

    const sign = economy.lastNet >= 0 ? '+' : '-';
    this.netSpan.textContent = `(${sign}$${Math.abs(economy.lastNet)}/d)`;
    this.netSpan.classList.toggle('negative', economy.lastNet < 0);

    this.bankruptBadge.classList.toggle('hidden', !economy.bankrupt);
    this.popSpan.textContent = population.toLocaleString();
    const dateStr = formatGameDate(economy.day);
    this.dateSpan.textContent = dayPhaseLabel ? `${dateStr} • ${dayPhaseLabel}` : dateStr;
  }

  public showAlert(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 2600);
  }

  public dispose(): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.root.remove();
    this.toastEl.remove();
  }
}
