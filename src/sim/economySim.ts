import { getRoadSpec } from '../data/roadTypes';
import type { RoadGraph } from './roadGraph';
import type { UtilityStats } from './utilitySim';

export const TICKS_PER_DAY = 25;
export const DEFAULT_STARTING_MONEY = 10000;
export const LOAN_STEP = 5000;
export const MAX_LOAN = 25000;
export const DAILY_LOAN_INTEREST = 0.012;

export interface EconomyState {
  money: number;
  day: number;
  taxR: number; // 0..25 (%)
  taxC: number;
  taxI: number;
  loan: number;
  bankrupt: boolean;
  lastIncomeR: number;
  lastIncomeC: number;
  lastIncomeI: number;
  lastRoadUpkeep: number;
  lastUtilityUpkeep: number;
  lastLoanInterest: number;
  lastNet: number;
}

export function formatGameDate(day: number): string {
  const zeroBased = Math.max(0, day - 1);
  const year = Math.floor(zeroBased / 360) + 1;
  const month = Math.floor((zeroBased % 360) / 30) + 1;
  const d = (zeroBased % 30) + 1;
  return `Y${year} M${month} D${d}`;
}

/**
 * Daily city economy: taxes, road/utility upkeep, loans, and bankruptcy.
 * Zero Three.js dependencies.
 */
export class EconomySim {
  public readonly state: EconomyState = {
    money: DEFAULT_STARTING_MONEY,
    day: 1,
    taxR: 9,
    taxC: 9,
    taxI: 9,
    loan: 0,
    bankrupt: false,
    lastIncomeR: 0,
    lastIncomeC: 0,
    lastIncomeI: 0,
    lastRoadUpkeep: 0,
    lastUtilityUpkeep: 0,
    lastLoanInterest: 0,
    lastNet: 0,
  };

  public reset(startingMoney = DEFAULT_STARTING_MONEY): void {
    this.state.money = startingMoney;
    this.state.day = 1;
    this.state.taxR = 9;
    this.state.taxC = 9;
    this.state.taxI = 9;
    this.state.loan = 0;
    this.state.bankrupt = startingMoney < 0;
    this.state.lastIncomeR = 0;
    this.state.lastIncomeC = 0;
    this.state.lastIncomeI = 0;
    this.state.lastRoadUpkeep = 0;
    this.state.lastUtilityUpkeep = 0;
    this.state.lastLoanInterest = 0;
    this.state.lastNet = 0;
  }

  public canAfford(cost: number): boolean {
    if (this.state.bankrupt) return false;
    return this.state.money >= cost;
  }

  public spend(cost: number): boolean {
    if (this.state.bankrupt) return false;
    if (this.state.money < cost) return false;
    this.state.money = Math.round(this.state.money - cost);
    this.state.bankrupt = this.state.money < 0;
    return true;
  }

  public setTaxRates(taxR: number, taxC: number, taxI: number): void {
    this.state.taxR = Math.max(0, Math.min(25, Math.round(taxR)));
    this.state.taxC = Math.max(0, Math.min(25, Math.round(taxC)));
    this.state.taxI = Math.max(0, Math.min(25, Math.round(taxI)));
  }

  public takeLoan(amount = LOAN_STEP): boolean {
    if (this.state.loan + amount > MAX_LOAN) return false;
    this.state.loan += amount;
    this.state.money += amount;
    this.state.bankrupt = this.state.money < 0;
    return true;
  }

  public repayLoan(amount = LOAN_STEP): boolean {
    const repay = Math.min(amount, this.state.loan);
    if (repay <= 0 || this.state.money < repay) return false;
    this.state.loan -= repay;
    this.state.money -= repay;
    this.state.bankrupt = this.state.money < 0;
    return true;
  }

  /**
   * Tallies daily tax income and road/utility/loan expenses.
   */
  public stepDay(
    population: number,
    commercialJobs: number,
    industrialJobs: number,
    roadGraph: RoadGraph,
    utilityStats: UtilityStats,
  ): void {
    this.state.day += 1;

    const incR = Math.round(population * (this.state.taxR / 100) * 2.8);
    const incC = Math.round(commercialJobs * (this.state.taxC / 100) * 4.2);
    const incI = Math.round(industrialJobs * (this.state.taxI / 100) * 3.8);

    let roadCost = 0;
    for (let i = 0; i < roadGraph.edgeHighWater; i++) {
      if (roadGraph.edgeActive[i] === 0) continue;
      const spec = getRoadSpec(roadGraph.edgeType[i]!);
      roadCost += roadGraph.edgeLength[i]! * (spec.costPerTile * 0.03);
    }
    const roadUpkeep = Math.round(roadCost);

    const utilityUpkeep = Math.round(
      (utilityStats.powerCapacity / 120) * 25 +
      (utilityStats.waterCapacity / 140) * 15 +
      (utilityStats.sewageCapacity / 140) * 12,
    );

    const loanInterest = Math.round(this.state.loan * DAILY_LOAN_INTEREST);

    const net = incR + incC + incI - roadUpkeep - utilityUpkeep - loanInterest;

    this.state.lastIncomeR = incR;
    this.state.lastIncomeC = incC;
    this.state.lastIncomeI = incI;
    this.state.lastRoadUpkeep = roadUpkeep;
    this.state.lastUtilityUpkeep = utilityUpkeep;
    this.state.lastLoanInterest = loanInterest;
    this.state.lastNet = net;

    this.state.money = Math.round(this.state.money + net);
    this.state.bankrupt = this.state.money < 0;
  }
}
