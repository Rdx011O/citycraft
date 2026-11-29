import type { SaveSlotSummary } from '../data/saveFormat';
import { formatGameDate } from '../sim/economySim';

export interface SaveLoadCallbacks {
  onSaveSlot?: (slotName: string) => void;
  onLoadSlot?: (slotName: string) => void;
  onDeleteSlot?: (slotName: string) => void;
  onNewGame?: (seed: number) => void;
  onRefreshSlots?: () => void;
}

export class SaveLoadModal {
  private readonly root: HTMLDivElement;
  private readonly slotInput: HTMLInputElement;
  private readonly seedInput: HTMLInputElement;
  private readonly listEl: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly callbacks: SaveLoadCallbacks;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: SaveLoadCallbacks = {},
  ) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'modal-card save-modal hidden';

    const header = document.createElement('div');
    header.className = 'inspector-header';
    const title = document.createElement('div');
    title.className = 'inspector-title';
    title.textContent = 'Save / Load / New City';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'inspector-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.hide());
    header.appendChild(title);
    header.appendChild(closeBtn);
    this.root.appendChild(header);

    // Save current city row
    const saveRow = document.createElement('div');
    saveRow.className = 'save-row';
    this.slotInput = document.createElement('input');
    this.slotInput.type = 'text';
    this.slotInput.className = 'save-input';
    this.slotInput.placeholder = 'Slot name (e.g. my-city)';
    this.slotInput.value = 'city-1';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ctrl-btn active';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => {
      const name = this.slotInput.value.trim();
      if (name) callbacks.onSaveSlot?.(name);
    });
    saveRow.appendChild(this.slotInput);
    saveRow.appendChild(saveBtn);
    this.root.appendChild(saveRow);

    // Saved slots list
    this.listEl = document.createElement('div');
    this.listEl.className = 'save-list';
    this.root.appendChild(this.listEl);

    // New game section
    const newRow = document.createElement('div');
    newRow.className = 'save-row';
    const seedLbl = document.createElement('span');
    seedLbl.className = 'sub-label';
    seedLbl.textContent = 'New Seed:';
    this.seedInput = document.createElement('input');
    this.seedInput.type = 'number';
    this.seedInput.className = 'seed-input';
    this.seedInput.value = String(Math.floor(Math.random() * 100000));

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'ctrl-btn';
    newBtn.textContent = 'New City';
    newBtn.addEventListener('click', () => {
      const parsed = Number.parseInt(this.seedInput.value, 10);
      callbacks.onNewGame?.(Number.isFinite(parsed) ? parsed : 1337);
      this.hide();
    });
    newRow.appendChild(seedLbl);
    newRow.appendChild(this.seedInput);
    newRow.appendChild(newBtn);
    this.root.appendChild(newRow);

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'save-status';
    this.root.appendChild(this.statusEl);

    parent.appendChild(this.root);
  }

  public toggle(): void {
    const opening = this.root.classList.contains('hidden');
    this.root.classList.toggle('hidden');
    if (opening) {
      this.statusEl.textContent = '';
      this.callbacks.onRefreshSlots?.();
    }
  }

  public hide(): void {
    this.root.classList.add('hidden');
  }

  public setStatus(msg: string, isError = false): void {
    this.statusEl.textContent = msg;
    this.statusEl.classList.toggle('error', isError);
  }

  public renderSlots(slots: SaveSlotSummary[]): void {
    this.listEl.innerHTML = '';
    if (slots.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'save-empty';
      empty.textContent = 'No saved cities yet.';
      this.listEl.appendChild(empty);
      return;
    }

    for (const slot of slots) {
      const row = document.createElement('div');
      row.className = 'save-slot-row';

      const info = document.createElement('div');
      info.className = 'save-slot-info';
      info.textContent = `${slot.name} • ${formatGameDate(slot.day)} • Pop ${slot.population} • $${slot.money.toLocaleString()}`;

      const btns = document.createElement('div');
      btns.className = 'save-slot-btns';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'ctrl-btn';
      loadBtn.textContent = 'Load';
      loadBtn.addEventListener('click', () => this.callbacks.onLoadSlot?.(slot.name));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ctrl-btn';
      delBtn.textContent = 'Del';
      delBtn.addEventListener('click', () => this.callbacks.onDeleteSlot?.(slot.name));

      btns.appendChild(loadBtn);
      btns.appendChild(delBtn);
      row.appendChild(info);
      row.appendChild(btns);
      this.listEl.appendChild(row);
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
