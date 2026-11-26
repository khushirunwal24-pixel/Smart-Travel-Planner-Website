import React, { useState, useEffect, useMemo } from 'react';
import {
  IndianRupee,
  Plus,
  Trash2,
  Edit2,
  AlertTriangle,
  PieChart,
  Search,
  TrendingDown,
  TrendingUp,
  X,
  Compass,
  MapPin,
  Calendar,
  Users,
  Check,
} from 'lucide-react';
import { Trip, Itinerary, Expense, ExpenseCategory } from '../types';
import {
  getExpenses,
  addExpense,
  updateExpense,
  deleteExpense,
  getTrips,
  getItinerary,
  updateTrip,
} from '../services/tripService';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../utils/currency';
import {
  EXPENSE_CATEGORIES,
  calculateBudgetMetrics,
  formatBudgetPercent,
  validateExpenseInput,
  validatePlannedBudgetInput,
} from '../utils/budgetCalculations';

interface BudgetManagerProps {
  trips?: Trip[];
  currentTrip?: Trip | null;
  currentItinerary?: Itinerary | null;
  onSelectTrip?: (trip: Trip) => void;
  onTripUpdated?: (trip: Trip) => void;
  onNavigateToPlanner?: () => void;
  onShowToast: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

const CATEGORIES: ExpenseCategory[] = EXPENSE_CATEGORIES;

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  Transport: '#2563EB', // Blue
  Accommodation: '#0D9488', // Teal
  Food: '#F59E0B', // Amber
  Activities: '#8B5CF6', // Purple
  Shopping: '#EC4899', // Pink
  Other: '#64748B', // Slate
};

export const BudgetManager: React.FC<BudgetManagerProps> = ({
  trips: sharedTrips,
  currentTrip,
  currentItinerary,
  onSelectTrip,
  onTripUpdated,
  onNavigateToPlanner,
  onShowToast,
}) => {
  const { user, isGuest } = useAuth();
  const userId = user?.uid || 'guest_traveler_101';

  const [fallbackTrips, setFallbackTrips] = useState<Trip[]>([]);
  const [fallbackSelectedTrip, setFallbackSelectedTrip] = useState<Trip | null>(null);
  const trips = sharedTrips !== undefined ? sharedTrips : fallbackTrips;
  const activeTrip =
    currentTrip !== undefined
      ? currentTrip
      : fallbackSelectedTrip || (trips.length > 0 ? trips[0] : null);

  const [activeItinerary, setActiveItinerary] = useState<Itinerary | null>(
    currentItinerary && activeTrip && currentItinerary.tripId === activeTrip.id
      ? currentItinerary
      : null
  );
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  // Inline planned budget editor state
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [savingExpense, setSavingExpense] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Inline delete confirmation (avoids window.confirm which can be blocked in iframes)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form inputs
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  // Filters & search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('All');

  // Fallback load only if used standalone without shared trips prop
  useEffect(() => {
    if (sharedTrips !== undefined) return;
    let cancelled = false;
    async function loadUserTrips() {
      const userTrips = await getTrips(userId, isGuest);
      if (cancelled) return;
      setFallbackTrips(userTrips);
      if (!currentTrip && userTrips.length > 0) {
        setFallbackSelectedTrip(userTrips[0]);
      }
    }
    loadUserTrips();
    return () => {
      cancelled = true;
    };
  }, [sharedTrips, currentTrip, userId, isGuest]);

  // If parent has trips but no currentTrip selected yet, sync to first trip
  useEffect(() => {
    if (currentTrip === null && trips.length > 0 && onSelectTrip) {
      onSelectTrip(trips[0]);
    }
  }, [currentTrip, trips, onSelectTrip]);

  const activeTripId = activeTrip?.id || null;

  // Reset inline UI controls when switching trips
  useEffect(() => {
    setEditingBudget(false);
    setConfirmDeleteId(null);
    setSearchQuery('');
    setSelectedCategoryFilter('All');
  }, [activeTripId]);

  // Load strictly the selected trip's expenses whenever activeTripId changes
  useEffect(() => {
    let cancelled = false;

    if (!activeTripId) {
      setExpenses([]);
      setLoading(false);
      return;
    }

    setExpenses([]);

    async function loadTripExpenses() {
      setLoading(true);
      try {
        const list = await getExpenses(activeTripId!, userId, isGuest);
        if (cancelled) return;
        const scoped = list
          .filter((e) => e.tripId === activeTripId)
          .sort((a, b) => {
            const dateDiff = (b.date || '').localeCompare(a.date || '');
            if (dateDiff !== 0) return dateDiff;
            return (b.createdAt || '').localeCompare(a.createdAt || '');
          });
        setExpenses(scoped);
      } catch (err) {
        console.error('Failed to load expenses:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadTripExpenses();
    return () => {
      cancelled = true;
    };
  }, [activeTripId, userId, isGuest]);

  // Sync or load the selected trip's itinerary without disturbing loaded expenses
  useEffect(() => {
    let cancelled = false;

    if (!activeTripId) {
      setActiveItinerary(null);
      return;
    }

    if (currentItinerary && currentItinerary.tripId === activeTripId) {
      setActiveItinerary(currentItinerary);
      return;
    }

    setActiveItinerary(null);
    async function loadTripItinerary() {
      try {
        const it = await getItinerary(activeTripId!, userId, isGuest);
        if (!cancelled) {
          setActiveItinerary(it && it.tripId === activeTripId ? it : null);
        }
      } catch (err) {
        console.error('Failed to load trip itinerary for budget:', err);
      }
    }
    loadTripItinerary();
    return () => {
      cancelled = true;
    };
  }, [activeTripId, currentItinerary, userId, isGuest]);

  // Compute all real-time budget metrics from actual trip, expenses, and itinerary data
  const metrics = useMemo(
    () => calculateBudgetMetrics(activeTrip, expenses, activeItinerary),
    [activeTrip, expenses, activeItinerary]
  );

  const {
    totalPlannedBudget: totalBudget,
    hasPlannedBudget,
    travelers,
    tripDaysCount,
    perPersonPlannedBudget,
    dailyPlannedBudget,
    totalActualSpending: totalSpent,
    remainingBalance: remainingBudget,
    budgetUtilizedPercent: spendingPercentage,
    isOverBudget,
    categoryActual: categorySpending,
    categoryComparison,
    itineraryPlan,
  } = metrics;

  const handleStartEditBudget = () => {
    if (!activeTrip) return;
    setBudgetDraft(activeTrip.budget > 0 ? String(activeTrip.budget) : '');
    setEditingBudget(true);
  };

  const handleSavePlannedBudget = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeTrip) return;

    const validation = validatePlannedBudgetInput(budgetDraft);
    if (!validation.valid || validation.value === undefined) {
      onShowToast('error', 'Invalid Budget', validation.error || 'Please enter a valid positive budget.');
      return;
    }

    setSavingBudget(true);
    try {
      const updated = await updateTrip(
        activeTrip.id,
        { budget: validation.value },
        isGuest,
        userId
      );
      const syncedTrip: Trip = updated || {
        ...activeTrip,
        budget: validation.value,
        updatedAt: new Date().toISOString(),
      };
      if (sharedTrips === undefined) {
        setFallbackTrips((prev) => prev.map((t) => (t.id === syncedTrip.id ? syncedTrip : t)));
        setFallbackSelectedTrip(syncedTrip);
      }
      onTripUpdated?.(syncedTrip);
      setEditingBudget(false);
      onShowToast(
        'success',
        'Budget Updated',
        `Planned budget for ${syncedTrip.destination} saved as ${formatINR(syncedTrip.budget)}.`
      );
    } catch (err: any) {
      onShowToast('error', 'Save Failed', err?.message || 'Could not update planned budget.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleOpenAddModal = () => {
    if (!activeTrip) {
      onShowToast('error', 'No Trip Selected', 'Please create or select a trip in AI Trip Planner first.');
      return;
    }
    setEditingExpense(null);
    setFormError(null);
    setTitle('');
    setAmount('');
    setCategory('Food');
    setDate(activeTrip.startDate || new Date().toISOString().split('T')[0]);
    setNotes('');
    setModalOpen(true);
  };

  const handleOpenEditModal = (exp: Expense) => {
    setEditingExpense(exp);
    setFormError(null);
    setTitle(exp.title);
    setAmount(exp.amount.toString());
    setCategory(exp.category);
    setDate(exp.date);
    setNotes(exp.notes || '');
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTrip) {
      onShowToast('error', 'Error', 'Please select or create a trip first.');
      return;
    }

    const validation = validateExpenseInput({
      title,
      amount,
      category,
      date,
      notes,
    });
    if (!validation.valid || !validation.cleaned) {
      setFormError(validation.error || 'Please check your expense details.');
      onShowToast('error', 'Validation Error', validation.error || 'Invalid expense input.');
      return;
    }

    const cleaned = validation.cleaned;
    setFormError(null);
    setSavingExpense(true);

    try {
      if (editingExpense) {
        await updateExpense(
          editingExpense.id,
          {
            title: cleaned.title,
            amount: cleaned.amount,
            category: cleaned.category,
            date: cleaned.date,
            notes: cleaned.notes,
          },
          isGuest,
          userId
        );
        setExpenses((prev) =>
          prev
            .map((item) =>
              item.id === editingExpense.id
                ? {
                    ...item,
                    title: cleaned.title,
                    amount: cleaned.amount,
                    category: cleaned.category,
                    date: cleaned.date,
                    notes: cleaned.notes,
                    updatedAt: new Date().toISOString(),
                  }
                : item
            )
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        );
        onShowToast('success', 'Updated', 'Expense updated successfully.');
      } else {
        const created = await addExpense(
          {
            tripId: activeTrip.id,
            userId,
            title: cleaned.title,
            amount: cleaned.amount,
            category: cleaned.category,
            date: cleaned.date,
            notes: cleaned.notes,
          },
          isGuest
        );
        setExpenses((prev) =>
          [created, ...prev].sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        );
        onShowToast('success', 'Added', `Expense logged for ${activeTrip.destination}.`);
      }
      setModalOpen(false);
    } catch (err: any) {
      const msg = err?.message || 'Could not save expense.';
      setFormError(msg);
      onShowToast('error', 'Save Failed', msg);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleConfirmDeleteExpense = async (expenseId: string) => {
    setDeletingId(expenseId);
    try {
      await deleteExpense(expenseId, isGuest, userId);
      setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      setConfirmDeleteId(null);
      onShowToast('info', 'Deleted', 'Expense item removed.');
    } catch {
      onShowToast('error', 'Error', 'Failed to delete expense.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredExpenses = expenses.filter((e) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      e.title.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q) ||
      (e.notes && e.notes.toLowerCase().includes(q));
    const matchesCat =
      selectedCategoryFilter === 'All' || e.category === selectedCategoryFilter;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Header & Trip Selector */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-600 mb-1">
              <IndianRupee className="w-4 h-4" />
              <span>Financial Control & Real-Time Expense Analytics</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-heading">
              Trip Budget Management
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Compare planned itinerary expenditures against logged expenses and prevent overspending.
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {trips.length > 0 && (
              <select
                aria-label="Select trip for budget management"
                value={activeTrip?.id || ''}
                onChange={(e) => {
                  const found = trips.find((t) => t.id === e.target.value);
                  if (found) {
                    if (sharedTrips === undefined) {
                      setFallbackSelectedTrip(found);
                    }
                    onSelectTrip?.(found);
                  }
                }}
                className="py-2 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 bg-slate-50 focus:outline-none cursor-pointer"
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.destination})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleOpenAddModal}
              disabled={!activeTrip}
              className="py-2 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs transition-colors flex items-center gap-1.5 shadow-sm shadow-blue-500/20 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" /> Add Expense
            </button>
          </div>
        </div>

        {activeTrip ? (
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-100 text-blue-900 font-semibold">
              <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>{activeTrip.destination}</span>
              {activeTrip.startLocation && (
                <span className="text-blue-600 font-normal">
                  (from {activeTrip.startLocation})
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-700 font-medium">
              <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>
                {activeTrip.startDate} to {activeTrip.endDate}
                {tripDaysCount > 0 ? ` (${tripDaysCount} day${tripDaysCount === 1 ? '' : 's'})` : ''}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-700 font-medium">
              <Users className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span>{travelers} traveler(s)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 font-bold">
              <IndianRupee className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                Planned Budget: {hasPlannedBudget ? formatINR(totalBudget) : 'Not set'}
              </span>
            </span>
          </div>
        ) : (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-slate-50 p-4 rounded-2xl">
            <div className="text-slate-600">
              <strong className="text-slate-900 block">No active trip selected yet.</strong>
              Create or select a trip in AI Trip Planner to track its budget and expenses here.
            </div>
            {onNavigateToPlanner && (
              <button
                type="button"
                onClick={onNavigateToPlanner}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
              >
                Open AI Trip Planner
              </button>
            )}
          </div>
        )}
      </div>

      {/* Notice Banner if Trip Has No Planned Budget Set */}
      {activeTrip && !hasPlannedBudget && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in shadow-xs">
          <div className="flex items-start gap-3 text-xs">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-amber-900 text-sm">No Planned Budget Set</h4>
              <p className="mt-0.5 text-amber-800">
                This trip does not have a planned budget amount yet. Set a planned budget to track remaining balance, per-person budget, and utilization accurately.
              </p>
            </div>
          </div>
          {!editingBudget && (
            <button
              type="button"
              onClick={handleStartEditBudget}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
            >
              Set Planned Budget
            </button>
          )}
        </div>
      )}

      {/* Warning Banner if Over Budget */}
      {activeTrip && hasPlannedBudget && isOverBudget && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-3 animate-fade-in shadow-xs">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <h4 className="font-bold text-rose-900 text-sm">Budget Exceeded Alert</h4>
            <p className="mt-0.5">
              Your logged expenses have exceeded your planned budget of{' '}
              <strong>{formatINR(totalBudget)}</strong> by{' '}
              <strong className="underline">{formatINR(Math.abs(remainingBudget))}</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Planned Budget
            </span>
            {activeTrip && !editingBudget && (
              <button
                type="button"
                onClick={handleStartEditBudget}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                title="Edit planned trip budget"
              >
                <Edit2 className="w-3 h-3" /> Edit
              </button>
            )}
          </div>

          {editingBudget ? (
            <form onSubmit={handleSavePlannedBudget} className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                min="1"
                step="1"
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                placeholder="e.g. 25000"
                aria-label="Planned trip budget in INR"
                className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                autoFocus
              />
              <button
                type="submit"
                disabled={savingBudget}
                className="p-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 cursor-pointer"
                title="Save planned budget"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditingBudget(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                title="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="mt-2 flex items-baseline justify-between">
              <div className="text-2xl font-extrabold text-slate-900 font-heading">
                {formatINR(totalBudget)}
              </div>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <IndianRupee className="w-4 h-4" />
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-400 mt-2">
            {hasPlannedBudget
              ? `${formatINR(perPersonPlannedBudget)} / person (${travelers} traveler${travelers === 1 ? '' : 's'})`
              : `${travelers} traveler(s) • Budget not set`}
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Actual Logged Spending
          </span>
          <div className="mt-2 flex items-baseline justify-between">
            <div className="text-2xl font-extrabold text-slate-900 font-heading">
              {formatINR(totalSpent)}
            </div>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {expenses.length} transaction{expenses.length === 1 ? '' : 's'} recorded
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Remaining Balance
          </span>
          <div className="mt-2 flex items-baseline justify-between">
            <div
              className={`text-2xl font-extrabold font-heading ${
                isOverBudget ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {formatINR(remainingBudget)}
            </div>
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                isOverBudget ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              {isOverBudget ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <TrendingDown className="w-4 h-4" />
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {!hasPlannedBudget && totalSpent === 0
              ? 'Set a planned budget to track balance'
              : isOverBudget
              ? 'Deficit over limit'
              : 'Available for remaining days'}
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
              <span>Budget Utilized</span>
              <span className={spendingPercentage > 100 ? 'text-rose-600' : 'text-slate-900'}>
                {hasPlannedBudget ? formatBudgetPercent(spendingPercentage) : '0%'}
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-500 rounded-full ${
                  spendingPercentage > 100
                    ? 'bg-rose-500'
                    : spendingPercentage > 85
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-blue-600 to-teal-500'
                }`}
                style={{ width: `${hasPlannedBudget ? Math.min(100, spendingPercentage) : 0}%` }}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {!hasPlannedBudget
              ? 'No budget target set'
              : spendingPercentage > 100
              ? 'Warning: Limit exceeded'
              : spendingPercentage > 80
              ? 'Approaching limit'
              : 'Healthy pace'}
          </p>
        </div>
      </div>

      {/* Complete Trip Budget Plan & Day-Wise Breakdown */}
      {activeTrip && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 font-heading">
                  Complete Trip Budget Plan ({activeTrip.destination})
                </h3>
                <p className="text-[11px] text-slate-500">
                  {itineraryPlan
                    ? 'Estimated itinerary costs paired with actual logged spending across every category and day'
                    : 'Planned budget targets and actual logged expenses by category (generate an itinerary for day-wise estimates)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold">
                Per Person Budget: {hasPlannedBudget ? formatINR(perPersonPlannedBudget) : 'Not set'}
              </span>
              {dailyPlannedBudget > 0 && (
                <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
                  Daily Target: {formatINR(dailyPlannedBudget)} / day
                </span>
              )}
              {itineraryPlan && (
                <>
                  <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-800 font-bold">
                    Est. Total: {formatINR(itineraryPlan.totalEstimatedExpenditure)}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 font-bold">
                    Est. Per Person: {formatINR(itineraryPlan.perPersonEstimatedExpenditure)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Complete 5-Category Budget Breakdown (Estimated vs Actual) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {categoryComparison.map((cat) => (
              <div
                key={cat.key}
                className={`p-3.5 rounded-2xl border ${cat.bgClass} ${cat.borderClass} space-y-1.5`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-slate-700">{cat.label}</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                </div>
                <div className="text-sm font-extrabold text-slate-900">
                  {cat.estimated !== null ? (
                    <>
                      <span>{formatINR(cat.estimated)}</span>
                      <span className="text-[10px] font-medium text-slate-500 ml-1">est.</span>
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">No itinerary est.</span>
                  )}
                </div>
                <div className="pt-1 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Logged Actual</span>
                  <span className="font-bold text-slate-800">{formatINR(cat.actual)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Day-Wise Budget Plan Section */}
          {itineraryPlan ? (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 font-heading">
                  Day-Wise Budget Plan ({itineraryPlan.totalDays} Day
                  {itineraryPlan.totalDays === 1 ? '' : 's'})
                </h4>
                <span className="text-[11px] text-slate-500">
                  Itinerary Estimated Remaining:{' '}
                  <strong
                    className={
                      hasPlannedBudget && itineraryPlan.estimatedRemainingBudget < 0
                        ? 'text-rose-600'
                        : 'text-emerald-700'
                    }
                  >
                    {hasPlannedBudget
                      ? formatINR(itineraryPlan.estimatedRemainingBudget)
                      : 'Planned budget not set'}
                  </strong>
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {itineraryPlan.dayPlans.map((day) => (
                  <div
                    key={day.dayNumber}
                    className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-bold">
                            Day {day.dayNumber}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {day.formattedDate}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">{day.theme}</p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-extrabold text-teal-700">
                          {formatINR(day.estimatedTotal)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Logged: <strong className="text-slate-700">{formatINR(day.actualLoggedTotal)}</strong>
                        </div>
                      </div>
                    </div>

                    {day.breakdown ? (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px]">
                        <div className="px-2 py-1.5 rounded-xl bg-white border border-slate-200/70">
                          <span className="text-[10px] text-slate-400 block">Transport</span>
                          <strong className="text-slate-800">
                            {formatINR(day.breakdown.transport)}
                          </strong>
                        </div>
                        <div className="px-2 py-1.5 rounded-xl bg-white border border-slate-200/70">
                          <span className="text-[10px] text-slate-400 block">Stay</span>
                          <strong className="text-slate-800">
                            {formatINR(day.breakdown.accommodation)}
                          </strong>
                        </div>
                        <div className="px-2 py-1.5 rounded-xl bg-white border border-slate-200/70">
                          <span className="text-[10px] text-slate-400 block">Food</span>
                          <strong className="text-slate-800">
                            {formatINR(day.breakdown.food)}
                          </strong>
                        </div>
                        <div className="px-2 py-1.5 rounded-xl bg-white border border-slate-200/70">
                          <span className="text-[10px] text-slate-400 block">Tickets</span>
                          <strong className="text-slate-800">
                            {formatINR(day.breakdown.entranceFees)}
                          </strong>
                        </div>
                        <div className="px-2 py-1.5 rounded-xl bg-white border border-slate-200/70">
                          <span className="text-[10px] text-slate-400 block">Misc</span>
                          <strong className="text-slate-800">
                            {formatINR(day.breakdown.other)}
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Category breakdown unavailable for this day; showing itinerary day total only.
                      </p>
                    )}

                    {day.attractions.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/70 space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Planned Stops & Ticket Prices
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {day.attractions.map((spot, idx) => (
                            <span
                              key={`${day.dayNumber}_${spot.name}_${idx}`}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-medium border ${
                                spot.isPriceUnavailable
                                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                                  : 'bg-purple-50 text-purple-800 border-purple-200'
                              }`}
                            >
                              {spot.name}:{' '}
                              <strong>
                                {spot.isPriceUnavailable ? 'Price unavailable' : spot.priceLabel}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {itineraryPlan.unavailablePriceCount > 0 && (
                <p className="text-[11px] text-slate-500">
                  Note: {itineraryPlan.unavailablePriceCount} attraction(s) in this itinerary have ticket prices listed as{' '}
                  <strong className="text-slate-700">"Price unavailable"</strong> on OpenStreetMap and are excluded from fake pricing estimates.
                </p>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="text-slate-600">
                <strong className="text-slate-900 block">
                  Day-wise itinerary estimates are not available yet.
                </strong>
                Generate a day-wise itinerary in AI Trip Planner for{' '}
                <strong>{activeTrip.destination}</strong> to view day-by-day transport, stay, meal, and real OpenStreetMap ticket estimates (no fake prices are generated).
              </div>
              {onNavigateToPlanner && (
                <button
                  type="button"
                  onClick={onNavigateToPlanner}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
                >
                  Generate Itinerary
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Category Breakdown Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 font-heading">
              Logged Expense Breakdown by Category
            </h3>
            <span className="text-xs text-slate-400">Total: {formatINR(totalSpent)}</span>
          </div>

          <div className="space-y-3 pt-2">
            {CATEGORIES.map((cat) => {
              const amountCat = categorySpending[cat];
              const pct = totalSpent > 0 ? Math.round((amountCat / totalSpent) * 100) : 0;
              const color = CATEGORY_COLORS[cat];

              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      {cat}
                    </span>
                    <span className="text-slate-900 font-bold">
                      {formatINR(amountCat)}{' '}
                      <span className="text-slate-400 text-[11px] font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Smart Travel Budget Optimizer */}
        <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-2xl bg-teal-500/20 text-teal-400 flex items-center justify-center mb-3">
              <PieChart className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold font-heading">Smart Budget Optimizer</h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              Recommended allocation benchmarks for balanced multi-day trips:
            </p>
            <div className="mt-4 space-y-2 text-xs text-slate-300">
              <div className="flex justify-between border-b border-slate-800 pb-1.5">
                <span>Accommodation & Stays</span>
                <span className="font-semibold text-teal-400">35% - 40%</span>
              </div>
              <div className="flex justify-between border-b border-slate-800 pb-1.5">
                <span>Flights / Train / Transit</span>
                <span className="font-semibold text-blue-400">25% - 30%</span>
              </div>
              <div className="flex justify-between border-b border-slate-800 pb-1.5">
                <span>Food & Dining</span>
                <span className="font-semibold text-amber-400">20%</span>
              </div>
              <div className="flex justify-between pb-1.5">
                <span>Tickets & Activities</span>
                <span className="font-semibold text-pink-400">10% - 15%</span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-400">
            Log actual receipts daily to compare planned itinerary estimates against real spending.
          </div>
        </div>
      </div>

      {/* Expense History Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-slate-900 font-heading">Expense History</h3>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
              {filteredExpenses.length} items
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search expense..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <select
              value={selectedCategoryFilter}
              onChange={(e) => setSelectedCategoryFilter(e.target.value)}
              className="py-1.5 px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-slate-50 focus:outline-none cursor-pointer"
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-100">
              <tr>
                <th className="py-3 px-4">Title & Item</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Notes</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-slate-400 text-xs">
                    Loading expenses...
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{exp.title}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-white"
                        style={{ backgroundColor: CATEGORY_COLORS[exp.category] || '#64748B' }}
                      >
                        {exp.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-500">{exp.date}</td>
                    <td className="py-3.5 px-4 text-slate-500 max-w-xs truncate">
                      {exp.notes || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-slate-900">
                      {formatINR(exp.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {confirmDeleteId === exp.id ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === exp.id}
                            onClick={() => handleConfirmDeleteExpense(exp.id)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {deletingId === exp.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === exp.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(exp)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Edit expense"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exp.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}

              {!loading && filteredExpenses.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400 text-xs">
                    <IndianRupee className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    {expenses.length === 0
                      ? 'No expenses recorded for this trip yet. Click "Add Expense" to log your first transaction.'
                      : 'No expenses found matching your search or category filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden">
            <div className="bg-gradient-to-r from-blue-600 to-teal-500 p-6 text-white relative">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-lg font-bold font-heading">
                {editingExpense ? 'Edit Expense Record' : 'Log New Expense'}
              </h3>
              <p className="text-xs text-blue-100 mt-1">
                Trip: {activeTrip?.title || 'Selected Trip'} ({activeTrip?.destination})
              </p>
            </div>

            <form onSubmit={handleSaveExpense} noValidate className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Expense Description / Item Name
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Mehrangarh Fort Entry Tickets, Rajasthani Thali Dinner"
                  maxLength={150}
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. 1200"
                    required
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 cursor-pointer"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="e.g. Paid via UPI"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={savingExpense}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExpense}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  {savingExpense
                    ? 'Saving...'
                    : editingExpense
                    ? 'Save Changes'
                    : 'Add Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

