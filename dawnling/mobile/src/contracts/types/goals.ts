// Spec 7.1, "goals".
import type { Grams, LocalDay } from './primitives';

// ---------- goals ----------
export type GoalMode = 'getting_ready' | 'alcohol_free' | 'break' | 'cut_back' | 'tracking';
export type Goal =
  | { mode: 'getting_ready' }
  | { mode: 'alcohol_free' }
  | { mode: 'break'; lengthDays: 7 | 14 | 30 | 90; startDay: LocalDay; endsOn: LocalDay }
  | { mode: 'cut_back'; weeklyBudgetGrams: Grams; dryDaysPerWeek: number; perOccasionCapGrams: Grams | null; weekStartsOn: 0 | 1 }
  | { mode: 'tracking' };
