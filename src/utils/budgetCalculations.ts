import {
  Trip,
  Itinerary,
  Expense,
  ExpenseCategory,
  DayCostBreakdown,
  DayItinerary,
} from '../types';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Transport',
  'Accommodation',
  'Food',
  'Activities',
  'Shopping',
  'Other',
];

export interface DayAttractionPriceItem {
  name: string;
  category?: string;
  cost: number;
  priceLabel: string;
  isPriceUnavailable: boolean;
}

export interface DayBudgetPlanItem {
  dayNumber: number;
  date: string;
  formattedDate: string;
  theme: string;
  estimatedTotal: number;
  hasDetailedBreakdown: boolean;
  breakdown: DayCostBreakdown | null;
  actualLoggedTotal: number;
  loggedCount: number;
  attractions: DayAttractionPriceItem[];
  unavailablePriceCount: number;
}

export interface CategoryBudgetComparison {
  key: 'transport' | 'accommodation' | 'food' | 'activities' | 'shoppingAndMisc';
  label: string;
  estimated: number | null; // null when itinerary data is unavailable (never fabricated)
  actual: number;
  color: string;
  bgClass: string;
  borderClass: string;
}

export interface ItineraryBudgetPlan {
  destination: string;
  totalDays: number;
  totalEstimatedExpenditure: number;
  perPersonEstimatedExpenditure: number;
  estimatedRemainingBudget: number;
  categoryTotals: DayCostBreakdown;
  unavailablePriceCount: number;
  dayPlans: DayBudgetPlanItem[];
}

export interface ComputedBudgetMetrics {
  totalPlannedBudget: number;
  hasPlannedBudget: boolean;
  travelers: number;
  tripDaysCount: number;
  perPersonPlannedBudget: number;
  dailyPlannedBudget: number;
  totalActualSpending: number;
  remainingBalance: number;
  budgetUtilizedPercent: number;
  isOverBudget: boolean;
  categoryActual: Record<ExpenseCategory, number>;
  categoryComparison: CategoryBudgetComparison[];
  itineraryPlan: ItineraryBudgetPlan | null;
}

export function sanitizePositiveAmount(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

export function calculateTripDaysCount(
  startDate?: string,
  endDate?: string,
  fallbackItineraryDays = 0
): number {
  if (startDate && endDate) {
    const startMs = new Date(`${startDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${endDate}T00:00:00Z`).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      return Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    }
  }
  return fallbackItineraryDays > 0 ? fallbackItineraryDays : 0;
}

export function formatBudgetPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0%';
  const rounded = Math.round(percent * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function deriveDayEstimatedCost(day: DayItinerary): number {
  if (day.costBreakdown) {
    const sum =
      sanitizePositiveAmount(day.costBreakdown.transport) +
      sanitizePositiveAmount(day.costBreakdown.accommodation) +
      sanitizePositiveAmount(day.costBreakdown.food) +
      sanitizePositiveAmount(day.costBreakdown.entranceFees) +
      sanitizePositiveAmount(day.costBreakdown.other);
    if (sum > 0 || !Number.isFinite(day.estimatedCost)) {
      return sum;
    }
  }
  return sanitizePositiveAmount(day.estimatedCost);
}

/**
 * Pure calculation engine for the Budget Management module.
 * All figures derive strictly from the selected trip, its isolated expenses,
 * and its real itinerary data (never inventing fake prices when data is missing).
 */
export function calculateBudgetMetrics(
  trip: Trip | null | undefined,
  expenses: Expense[],
  itinerary: Itinerary | null | undefined
): ComputedBudgetMetrics {
  const totalPlannedBudget = trip ? sanitizePositiveAmount(trip.budget) : 0;
  const hasPlannedBudget = totalPlannedBudget > 0;
  const travelers = Math.max(1, Math.floor(Number(trip?.travelers) || 1));

  // Enforce strict tripId scoping in calculations
  const scopedExpenses = trip
    ? expenses.filter((e) => e.tripId === trip.id)
    : [];

  const categoryActual: Record<ExpenseCategory, number> = {
    Transport: 0,
    Accommodation: 0,
    Food: 0,
    Activities: 0,
    Shopping: 0,
    Other: 0,
  };

  let totalActualSpending = 0;
  const actualByDate = new Map<string, { total: number; count: number }>();

  for (const exp of scopedExpenses) {
    const amt = sanitizePositiveAmount(exp.amount);
    totalActualSpending += amt;
    if (categoryActual[exp.category] !== undefined) {
      categoryActual[exp.category] += amt;
    } else {
      categoryActual.Other += amt;
    }
    if (exp.date) {
      const prev = actualByDate.get(exp.date) || { total: 0, count: 0 };
      actualByDate.set(exp.date, {
        total: Math.round((prev.total + amt) * 100) / 100,
        count: prev.count + 1,
      });
    }
  }
  totalActualSpending = Math.round(totalActualSpending * 100) / 100;

  const remainingBalance = Math.round((totalPlannedBudget - totalActualSpending) * 100) / 100;
  const budgetUtilizedPercent = hasPlannedBudget
    ? Math.round(((totalActualSpending / totalPlannedBudget) * 100) * 10) / 10
    : 0;
  const isOverBudget = hasPlannedBudget ? remainingBalance < 0 : totalActualSpending > 0;

  const validItinerary =
    itinerary &&
    trip &&
    itinerary.tripId === trip.id &&
    Array.isArray(itinerary.days) &&
    itinerary.days.length > 0
      ? itinerary
      : null;

  const tripDaysCount = calculateTripDaysCount(
    trip?.startDate,
    trip?.endDate,
    validItinerary?.days.length || 0
  );

  const perPersonPlannedBudget = hasPlannedBudget
    ? Math.round((totalPlannedBudget / travelers) * 100) / 100
    : 0;
  const dailyPlannedBudget =
    hasPlannedBudget && tripDaysCount > 0
      ? Math.round((totalPlannedBudget / tripDaysCount) * 100) / 100
      : 0;

  let itineraryPlan: ItineraryBudgetPlan | null = null;

  if (validItinerary) {
    const categoryTotals: DayCostBreakdown = {
      transport: 0,
      accommodation: 0,
      food: 0,
      entranceFees: 0,
      other: 0,
    };
    let unavailablePriceCount = 0;

    const dayPlans: DayBudgetPlanItem[] = validItinerary.days.map((day, idx) => {
      const dayNumber = day.dayNumber || idx + 1;
      const breakdown: DayCostBreakdown | null = day.costBreakdown
        ? {
            transport: sanitizePositiveAmount(day.costBreakdown.transport),
            accommodation: sanitizePositiveAmount(day.costBreakdown.accommodation),
            food: sanitizePositiveAmount(day.costBreakdown.food),
            entranceFees: sanitizePositiveAmount(day.costBreakdown.entranceFees),
            other: sanitizePositiveAmount(day.costBreakdown.other),
          }
        : null;

      const estimatedTotal = deriveDayEstimatedCost(day);

      if (breakdown) {
        categoryTotals.transport += breakdown.transport;
        categoryTotals.accommodation += breakdown.accommodation;
        categoryTotals.food += breakdown.food;
        categoryTotals.entranceFees += breakdown.entranceFees;
        categoryTotals.other += breakdown.other;
      } else if (estimatedTotal > 0) {
        categoryTotals.other += estimatedTotal;
      }

      let dayUnavailable = 0;
      const attractions: DayAttractionPriceItem[] = (day.locations || []).map((loc) => {
        const locCost = sanitizePositiveAmount(loc.cost);
        const rawLabel = (loc.priceLabel || '').trim();
        const isUnavailable =
          rawLabel.toLowerCase().includes('unavailable') ||
          (!rawLabel && locCost === 0);
        if (isUnavailable) {
          dayUnavailable += 1;
          unavailablePriceCount += 1;
        }
        return {
          name: loc.name,
          category: loc.category,
          cost: locCost,
          priceLabel: isUnavailable
            ? 'Price unavailable'
            : rawLabel || (locCost === 0 ? 'Free' : `₹${locCost}`),
          isPriceUnavailable: isUnavailable,
        };
      });

      const dateStr = day.date || '';
      const loggedDay = dateStr ? actualByDate.get(dateStr) : undefined;

      return {
        dayNumber,
        date: dateStr,
        formattedDate: day.formattedDate || dateStr || `Day ${dayNumber}`,
        theme: day.theme || `Day ${dayNumber} Plan`,
        estimatedTotal,
        hasDetailedBreakdown: Boolean(breakdown),
        breakdown,
        actualLoggedTotal: loggedDay?.total || 0,
        loggedCount: loggedDay?.count || 0,
        attractions,
        unavailablePriceCount: dayUnavailable,
      };
    });

    const totalEstimatedExpenditure = Math.round(
      dayPlans.reduce((sum, d) => sum + d.estimatedTotal, 0) * 100
    ) / 100;

    itineraryPlan = {
      destination: validItinerary.destination || trip?.destination || '',
      totalDays: dayPlans.length,
      totalEstimatedExpenditure,
      perPersonEstimatedExpenditure: Math.round(totalEstimatedExpenditure / travelers),
      estimatedRemainingBudget: Math.round((totalPlannedBudget - totalEstimatedExpenditure) * 100) / 100,
      categoryTotals,
      unavailablePriceCount,
      dayPlans,
    };
  }

  const categoryComparison: CategoryBudgetComparison[] = [
    {
      key: 'transport',
      label: 'Transportation',
      estimated: itineraryPlan ? itineraryPlan.categoryTotals.transport : null,
      actual: categoryActual.Transport,
      color: '#2563EB',
      bgClass: 'bg-blue-50/60',
      borderClass: 'border-blue-100',
    },
    {
      key: 'accommodation',
      label: 'Accommodation',
      estimated: itineraryPlan ? itineraryPlan.categoryTotals.accommodation : null,
      actual: categoryActual.Accommodation,
      color: '#0D9488',
      bgClass: 'bg-teal-50/60',
      borderClass: 'border-teal-100',
    },
    {
      key: 'food',
      label: 'Food & Dining',
      estimated: itineraryPlan ? itineraryPlan.categoryTotals.food : null,
      actual: categoryActual.Food,
      color: '#F59E0B',
      bgClass: 'bg-amber-50/60',
      borderClass: 'border-amber-100',
    },
    {
      key: 'activities',
      label: 'Attractions & Activities',
      estimated: itineraryPlan ? itineraryPlan.categoryTotals.entranceFees : null,
      actual: categoryActual.Activities,
      color: '#8B5CF6',
      bgClass: 'bg-purple-50/60',
      borderClass: 'border-purple-100',
    },
    {
      key: 'shoppingAndMisc',
      label: 'Shopping & Misc',
      estimated: itineraryPlan ? itineraryPlan.categoryTotals.other : null,
      actual: Math.round((categoryActual.Shopping + categoryActual.Other) * 100) / 100,
      color: '#64748B',
      bgClass: 'bg-slate-50',
      borderClass: 'border-slate-200/80',
    },
  ];

  return {
    totalPlannedBudget,
    hasPlannedBudget,
    travelers,
    tripDaysCount,
    perPersonPlannedBudget,
    dailyPlannedBudget,
    totalActualSpending,
    remainingBalance,
    budgetUtilizedPercent,
    isOverBudget,
    categoryActual,
    categoryComparison,
    itineraryPlan,
  };
}

export interface ExpenseValidationResult {
  valid: boolean;
  error?: string;
  cleaned?: {
    title: string;
    amount: number;
    category: ExpenseCategory;
    date: string;
    notes: string;
  };
}

export function validateExpenseInput(input: {
  title: string;
  amount: string | number;
  category: string;
  date: string;
  notes?: string;
}): ExpenseValidationResult {
  const cleanTitle = (input.title || '').trim();
  if (!cleanTitle) {
    return { valid: false, error: 'Please enter an expense description or title.' };
  }
  if (cleanTitle.length > 150) {
    return { valid: false, error: 'Expense title must be 150 characters or fewer.' };
  }

  const parsedAmount =
    typeof input.amount === 'number' ? input.amount : Number(String(input.amount || '').trim());
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { valid: false, error: 'Please enter a valid positive amount greater than ₹0.' };
  }
  if (parsedAmount > 100_000_000) {
    return { valid: false, error: 'Amount exceeds the maximum supported value.' };
  }

  if (!EXPENSE_CATEGORIES.includes(input.category as ExpenseCategory)) {
    return { valid: false, error: 'Please select a valid expense category.' };
  }

  const cleanDate = (input.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { valid: false, error: 'Please select a valid expense date.' };
  }

  const cleanNotes = (input.notes || '').trim().slice(0, 500);

  return {
    valid: true,
    cleaned: {
      title: cleanTitle,
      amount: Math.round(parsedAmount * 100) / 100,
      category: input.category as ExpenseCategory,
      date: cleanDate,
      notes: cleanNotes,
    },
  };
}

export function validatePlannedBudgetInput(raw: string | number): {
  valid: boolean;
  value?: number;
  error?: string;
} {
  const parsed = typeof raw === 'number' ? raw : Number(String(raw || '').trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { valid: false, error: 'Please enter a valid planned budget greater than ₹0.' };
  }
  if (parsed > 100_000_000) {
    return { valid: false, error: 'Planned budget exceeds the maximum supported value.' };
  }
  return { valid: true, value: Math.round(parsed) };
}
