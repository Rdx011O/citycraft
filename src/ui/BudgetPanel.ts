import { LOAN_STEP, MAX_LOAN, type EconomyState } from '../sim/economySim';

export interface BudgetCallbacks {
  onTaxChange?: (taxR: number, taxC: number, taxI: number) => void;
  onTakeLoan?: () => void;
  onRepayLoan?: () => void;
}

export class BudgetPanel {
  private readonly root: HTMLDivElement;
  private readonly sliderR: HTMLInputElement;
  private readonly sliderC: HTMLInputElement;
  private readonly sliderI: HTMLInputElement;
  private readonly valR: HTMLSpanElement;
  private readonly valC: HTMLSpanElement;
  private readonly valI: HTMLSpanElement;
  private readonly summaryEl: HTMLDivElement;
  private readonly loanEl: HTMLDivElement;

  constructor(
    parent: HTMLElement = document.body,
    callbacks: BudgetCallbacks = {},
  ) {
    this.root = document.createElement('div');
    this.root.className = 'modal-card hidden';

    const header = document.createElement('div');
    header.className = 'inspector-header';
    const title = document.createElement('div');
    title.className = 'inspector-title';
    title.textContent = 'City Budget & Taxes';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'inspector-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.hide());
    header.appendChild(title);
    header.appendChild(closeBtn);
    this.root.appendChild(header);

    const emitTaxes = () => {
      const r = Number(this.sliderR.value);
      const c = Number(this.sliderC.value);
      const i = Number(this.sliderI.value);
      this.valR.textContent = `${r}%`;
      this.valC.textContent = `${c}%`;
      this.valI.textContent = `${i}%`;
      callbacks.onTaxChange?.(r, c, i);
    };

    const makeSlider = (label: string) => {
      const row = document.createElement('div');
      row.className = 'budget-slider-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '25';
      input.value = '9';
      const val = document.createElement('span');
      val.textContent = '9%';
      input.addEventListener('input', emitTaxes);
      row.appendChild(lbl);
      row.appendChild(input);
      row.appendChild(val);
      this.root.appendChild(row);
      return { input, val };
    };

    const r = makeSlider('Res Tax');
    const c = makeSlider('Com Tax');
    const i = makeSlider('Ind Tax');
    this.sliderR = r.input; this.valR = r.val;
    this.sliderC = c.input; this.valC = c.val;
    this.sliderI = i.input; this.valI = i.val;

    this.summaryEl = document.createElement('div');
    this.summaryEl.className = 'budget-summary';
    this.root.appendChild(this.summaryEl);

    this.loanEl = document.createElement('div');
    this.loanEl.className = 'budget-loan-row';
    this.root.appendChild(this.loanEl);

    const loanBtns = document.createElement('div');
    loanBtns.className = 'budget-loan-btns';

    const takeBtn = document.createElement('button');
    takeBtn.type = 'button';
    takeBtn.className = 'ctrl-btn';
    takeBtn.textContent = `Take $${LOAN_STEP.toLocaleString()}`;
    takeBtn.addEventListener('click', () => callbacks.onTakeLoan?.());

    const repayBtn = document.createElement('button');
    repayBtn.type = 'button';
    repayBtn.className = 'ctrl-btn';
    repayBtn.textContent = `Repay $${LOAN_STEP.toLocaleString()}`;
    repayBtn.addEventListener('click', () => callbacks.onRepayLoan?.());

    loanBtns.appendChild(takeBtn);
    loanBtns.appendChild(repayBtn);
    this.root.appendChild(loanBtns);

    parent.appendChild(this.root);
  }

  public toggle(): void {
    this.root.classList.toggle('hidden');
  }

  public hide(): void {
    this.root.classList.add('hidden');
  }

  public update(economy: EconomyState): void {
    this.sliderR.value = String(economy.taxR);
    this.sliderC.value = String(economy.taxC);
    this.sliderI.value = String(economy.taxI);
    this.valR.textContent = `${economy.taxR}%`;
    this.valC.textContent = `${economy.taxC}%`;
    this.valI.textContent = `${economy.taxI}%`;

    const totalInc = economy.lastIncomeR + economy.lastIncomeC + economy.lastIncomeI;
    const totalExp = economy.lastRoadUpkeep + economy.lastUtilityUpkeep + economy.lastLoanInterest;

    this.summaryEl.innerHTML =
      `<div>Income/day: +$${totalInc} (R:${economy.lastIncomeR} C:${economy.lastIncomeC} I:${economy.lastIncomeI})</div>` +
      `<div>Upkeep/day: -$${totalExp} (Rd:${economy.lastRoadUpkeep} Ut:${economy.lastUtilityUpkeep} Int:${economy.lastLoanInterest})</div>` +
      `<div><strong>Net/day: ${economy.lastNet >= 0 ? '+' : '-'}$${Math.abs(economy.lastNet)}</strong></div>`;

    this.loanEl.textContent = `Loan: $${economy.loan.toLocaleString()} / $${MAX_LOAN.toLocaleString()}`;
  }

  public dispose(): void {
    this.root.remove();
  }
}
