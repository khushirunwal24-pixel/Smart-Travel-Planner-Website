import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  calculateBudgetMetrics,
  formatBudgetPercent,
  validateExpenseInput,
  validatePlannedBudgetInput,
} from '../src/utils/budgetCalculations.js';
import {
  clearTripStorageForTests,
  createTrip,
  updateTrip,
  getTrips,
  addExpense,
  updateExpense,
  deleteExpense,
  getExpenses,
  saveItinerary,
  getItinerary,
} from '../src/services/tripService.js';
import type { DayItinerary, Trip, Itinerary, Expense } from '../src/types/index.js';

const USER_ID = 'guest_traveler_101';

function buildSampleJodhpurDays(): DayItinerary[] {
  return [
    {
      dayNumber: 1,
      date: '2026-11-20',
      formattedDate: 'Fri, 20 Nov',
      theme: 'Day 1: Forts & Blue City Heritage',
      description: '2 verified places in Jodhpur',
      estimatedCost: 5900,
      costBreakdown: {
        transport: 1500,
        accommodation: 2500,
        food: 1200,
        entranceFees: 400,
        other: 300,
      },
      locations: [
        {
          name: 'Mehrangarh Fort',
          category: 'Historical Places',
          description: 'Historic hill fort overlooking Jodhpur.',
          visitingTime: '09:30 AM - 12:00 PM',
          cost: 400,
          priceLabel: '₹400 (2 × ₹200)',
          recommendedActivity: 'Audio tour',
          foodSuggestion: 'Cafe Mehran',
          lat: 26.2986,
          lng: 73.0185,
        },
        {
          name: 'Toorji Ka Jhalra',
          category: 'Historical Places',
          description: '18th-century stepwell.',
          visitingTime: '04:00 PM - 05:30 PM',
          cost: 0,
          priceLabel: 'Price unavailable',
          recommendedActivity: 'Architecture walk',
          foodSuggestion: 'Stepwell Cafe',
          lat: 26.2962,
          lng: 73.0243,
        },
      ],
    },
    {
      dayNumber: 2,
      date: '2026-11-21',
      formattedDate: 'Sat, 21 Nov',
      theme: 'Day 2: Palaces & Gardens',
      description: '1 verified place in Jodhpur',
      estimatedCost: 4500,
      costBreakdown: {
        transport: 600,
        accommodation: 2500,
        food: 1000,
        entranceFees: 200,
        other: 200,
      },
      locations: [
        {
          name: 'Umaid Bhawan Palace Museum',
          category: 'Museums',
          description: 'Art Deco palace museum.',
          visitingTime: '10:00 AM - 12:30 PM',
          cost: 200,
          priceLabel: '₹200 (2 × ₹100)',
          recommendedActivity: 'Museum visit',
          foodSuggestion: 'Local lunch',
          lat: 26.2809,
          lng: 73.047,
        },
      ],
    },
    {
      dayNumber: 3,
      date: '2026-11-22',
      formattedDate: 'Sun, 22 Nov',
      theme: 'Day 3: Departure & Old Bazaars',
      description: '1 verified place in Jodhpur',
      estimatedCost: 2700,
      costBreakdown: {
        transport: 1500,
        accommodation: 0,
        food: 900,
        entranceFees: 0,
        other: 300,
      },
      locations: [
        {
          name: 'Clock Tower & Sardar Market',
          category: 'Shopping',
          description: 'Historic spice and textile market.',
          visitingTime: '10:00 AM - 01:00 PM',
          cost: 0,
          priceLabel: 'Price unavailable',
          recommendedActivity: 'Bazaar exploration',
          foodSuggestion: 'Makhaniya Lassi',
          lat: 26.295,
          lng: 73.024,
        },
      ],
    },
  ];
}

test('Complete Budget Plan and Day-Wise Budget Plan compute accurately from real trip, itinerary, and expense data', async () => {
  clearTripStorageForTests();

  const trip = await createTrip(
    {
      userId: USER_ID,
      title: 'Jodhpur Exploration',
      startLocation: 'Bilaspur',
      destination: 'Jodhpur, Rajasthan, India',
      startDate: '2026-11-20',
      endDate: '2026-11-22',
      travelers: 2,
      budget: 25000,
      travelPreferences: 'Historical, Culture',
      travelMode: 'train',
      accommodation: 'Boutique Hotel',
      status: 'planning',
    },
    false
  );

  const itinerary = await saveItinerary(
    trip.id,
    USER_ID,
    trip.destination,
    buildSampleJodhpurDays(),
    false
  );

  // Zero expenses initially
  const emptyMetrics = calculateBudgetMetrics(trip, [], itinerary);
  assert.equal(emptyMetrics.totalPlannedBudget, 25000);
  assert.equal(emptyMetrics.perPersonPlannedBudget, 12500);
  assert.equal(emptyMetrics.tripDaysCount, 3);
  assert.equal(emptyMetrics.totalActualSpending, 0);
  assert.equal(emptyMetrics.remainingBalance, 25000);
  assert.equal(emptyMetrics.budgetUtilizedPercent, 0);
  assert.equal(emptyMetrics.isOverBudget, false);

  // Itinerary plan check (Day 1 = 5900, Day 2 = 4500, Day 3 = 2700 => Total = 13100)
  assert.ok(emptyMetrics.itineraryPlan);
  assert.equal(emptyMetrics.itineraryPlan!.totalDays, 3);
  assert.equal(emptyMetrics.itineraryPlan!.totalEstimatedExpenditure, 13100);
  assert.equal(emptyMetrics.itineraryPlan!.perPersonEstimatedExpenditure, 6550);
  assert.equal(emptyMetrics.itineraryPlan!.estimatedRemainingBudget, 11900);
  assert.equal(emptyMetrics.itineraryPlan!.categoryTotals.transport, 3600);
  assert.equal(emptyMetrics.itineraryPlan!.categoryTotals.accommodation, 5000);
  assert.equal(emptyMetrics.itineraryPlan!.categoryTotals.food, 3100);
  assert.equal(emptyMetrics.itineraryPlan!.categoryTotals.entranceFees, 600);
  assert.equal(emptyMetrics.itineraryPlan!.categoryTotals.other, 800);
  assert.equal(emptyMetrics.itineraryPlan!.unavailablePriceCount, 2);
  assert.equal(emptyMetrics.itineraryPlan!.dayPlans[0].dayNumber, 1);
  assert.equal(emptyMetrics.itineraryPlan!.dayPlans[0].estimatedTotal, 5900);
  assert.equal(emptyMetrics.itineraryPlan!.dayPlans[0].attractions[1].isPriceUnavailable, true);
  assert.equal(emptyMetrics.itineraryPlan!.dayPlans[0].attractions[1].priceLabel, 'Price unavailable');

  // Add, Edit, Delete Expenses and verify automatic recalculation + persistence
  const exp1 = await addExpense(
    {
      tripId: trip.id,
      userId: USER_ID,
      title: 'Train Tickets (Bilaspur to Jodhpur)',
      amount: 4000,
      category: 'Transport',
      date: '2026-11-20',
      notes: 'AC 3-Tier',
    },
    false
  );
  const exp2 = await addExpense(
    {
      tripId: trip.id,
      userId: USER_ID,
      title: 'Heritage Haveli Stay',
      amount: 6000,
      category: 'Accommodation',
      date: '2026-11-20',
      notes: '2 nights',
    },
    false
  );

  // Simulate reload from storage
  const persistedExpenses = await getExpenses(trip.id, USER_ID, false);
  const persistedItinerary = await getItinerary(trip.id, USER_ID, false);
  assert.equal(persistedExpenses.length, 2);
  assert.ok(persistedItinerary);

  const afterAdd = calculateBudgetMetrics(trip, persistedExpenses, persistedItinerary);
  assert.equal(afterAdd.totalActualSpending, 10000);
  assert.equal(afterAdd.remainingBalance, 15000);
  assert.equal(afterAdd.budgetUtilizedPercent, 40);
  assert.equal(formatBudgetPercent(afterAdd.budgetUtilizedPercent), '40%');
  assert.equal(afterAdd.categoryActual.Transport, 4000);
  assert.equal(afterAdd.categoryActual.Accommodation, 6000);
  // Day 1 logged actuals match date 2026-11-20
  assert.equal(afterAdd.itineraryPlan!.dayPlans[0].actualLoggedTotal, 10000);
  assert.equal(afterAdd.itineraryPlan!.dayPlans[1].actualLoggedTotal, 0);

  // Edit exp1 from 4000 -> 20000 (triggers over-budget: 26000 / 25000 = 104%)
  await updateExpense(exp1.id, { amount: 20000 }, false, USER_ID);
  const afterEditExpenses = await getExpenses(trip.id, USER_ID, false);
  const afterEdit = calculateBudgetMetrics(trip, afterEditExpenses, persistedItinerary);
  assert.equal(afterEdit.totalActualSpending, 26000);
  assert.equal(afterEdit.remainingBalance, -1000);
  assert.equal(afterEdit.budgetUtilizedPercent, 104);
  assert.equal(afterEdit.isOverBudget, true);

  // Update planned budget to 30000 and verify persistence after reload
  const updatedTrip = await updateTrip(trip.id, { budget: 30000 }, false, USER_ID);
  assert.ok(updatedTrip);
  const reloadedTrips = await getTrips(USER_ID, false);
  assert.equal(reloadedTrips[0].budget, 30000);

  // Delete exp2 (6000) -> 20000 spent out of 30000
  await deleteExpense(exp2.id, false, USER_ID);
  const afterDeleteExpenses = await getExpenses(trip.id, USER_ID, false);
  assert.equal(afterDeleteExpenses.length, 1);
  const afterDelete = calculateBudgetMetrics(reloadedTrips[0], afterDeleteExpenses, persistedItinerary);
  assert.equal(afterDelete.totalActualSpending, 20000);
  assert.equal(afterDelete.remainingBalance, 10000);
  assert.equal(afterDelete.budgetUtilizedPercent, 66.7);
  assert.equal(afterDelete.perPersonPlannedBudget, 15000);
  assert.equal(afterDelete.isOverBudget, false);
});

test('Missing budget and missing itinerary are handled gracefully with zero fake estimates', () => {
  const tripNoBudget: Trip = {
    id: 'trip_zero_budget',
    userId: USER_ID,
    title: 'Goa Trip',
    startLocation: 'Mumbai',
    destination: 'Goa, India',
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    travelers: 4,
    budget: 0,
    travelPreferences: 'Relaxation',
    travelMode: 'train',
    accommodation: 'Boutique Hotel',
    status: 'planning',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  };

  const metrics = calculateBudgetMetrics(tripNoBudget, [], null);
  assert.equal(metrics.hasPlannedBudget, false);
  assert.equal(metrics.totalPlannedBudget, 0);
  assert.equal(metrics.perPersonPlannedBudget, 0);
  assert.equal(metrics.totalActualSpending, 0);
  assert.equal(metrics.remainingBalance, 0);
  assert.equal(metrics.budgetUtilizedPercent, 0);
  assert.equal(metrics.itineraryPlan, null, 'Must never fabricate itinerary estimates when missing');
  for (const cat of metrics.categoryComparison) {
    assert.equal(cat.estimated, null, 'Estimated category values must stay null when itinerary is missing');
    assert.equal(cat.actual, 0);
  }
});

test('Switching between trips strictly isolates expenses and itinerary estimates', () => {
  const jodhpurTrip: Trip = {
    id: 'trip_jodhpur',
    userId: USER_ID,
    title: 'Jodhpur Exploration',
    startLocation: 'Bilaspur',
    destination: 'Jodhpur, Rajasthan, India',
    startDate: '2026-11-20',
    endDate: '2026-11-22',
    travelers: 2,
    budget: 25000,
    travelPreferences: 'Historical',
    travelMode: 'train',
    accommodation: 'Boutique Hotel',
    status: 'planning',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  };
  const parisTrip: Trip = {
    ...jodhpurTrip,
    id: 'trip_paris',
    title: 'Paris Exploration',
    destination: 'Paris, France',
    budget: 120000,
  };

  const jodhpurItinerary: Itinerary = {
    id: 'itinerary_trip_jodhpur',
    tripId: jodhpurTrip.id,
    userId: USER_ID,
    destination: jodhpurTrip.destination,
    totalDays: 3,
    days: buildSampleJodhpurDays(),
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  };

  const mixedExpenses: Expense[] = [
    {
      id: 'e1',
      tripId: jodhpurTrip.id,
      userId: USER_ID,
      title: 'Jodhpur Dinner',
      amount: 1200,
      category: 'Food',
      date: '2026-11-20',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
    {
      id: 'e2',
      tripId: parisTrip.id,
      userId: USER_ID,
      title: 'Louvre Tickets',
      amount: 8500,
      category: 'Activities',
      date: '2026-11-20',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ];

  // Even if someone mistakenly passes mixedExpenses or mismatched itinerary, calculateBudgetMetrics isolates by trip.id
  const jMetrics = calculateBudgetMetrics(jodhpurTrip, mixedExpenses, jodhpurItinerary);
  assert.equal(jMetrics.totalActualSpending, 1200);
  assert.equal(jMetrics.remainingBalance, 23800);
  assert.ok(jMetrics.itineraryPlan);

  const pMetrics = calculateBudgetMetrics(parisTrip, mixedExpenses, jodhpurItinerary);
  assert.equal(pMetrics.totalActualSpending, 8500);
  assert.equal(pMetrics.remainingBalance, 111500);
  assert.equal(pMetrics.itineraryPlan, null, 'Mismatched Jodhpur itinerary must never render under Paris trip');
});

test('Input validation rejects invalid expense amounts, empty descriptions, invalid dates, and invalid budgets', () => {
  assert.equal(
    validateExpenseInput({ title: '', amount: '500', category: 'Food', date: '2026-11-20' }).valid,
    false
  );
  assert.equal(
    validateExpenseInput({ title: 'Lunch', amount: '0', category: 'Food', date: '2026-11-20' }).valid,
    false
  );
  assert.equal(
    validateExpenseInput({ title: 'Lunch', amount: '-150', category: 'Food', date: '2026-11-20' }).valid,
    false
  );
  assert.equal(
    validateExpenseInput({ title: 'Lunch', amount: 'abc', category: 'Food', date: '2026-11-20' }).valid,
    false
  );
  assert.equal(
    validateExpenseInput({ title: 'Lunch', amount: '249.5', category: 'Food', date: '2026-11-20' }).valid,
    true
  );
  assert.equal(validatePlannedBudgetInput('0').valid, false);
  assert.equal(validatePlannedBudgetInput('-5000').valid, false);
  assert.equal(validatePlannedBudgetInput('25000').valid, true);
});

test('BudgetManager avoids iframe-blocked window.confirm and preserves existing UI structure', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/BudgetManager.tsx'), 'utf8');
  assert.doesNotMatch(src, /\bconfirm\(/, 'BudgetManager must not use window.confirm()');
  assert.match(src, /Day-Wise Budget Plan/);
  assert.match(src, /Complete Trip Budget Plan/);
  assert.match(src, /Per Person Budget/);
  assert.match(src, /Smart Budget Optimizer/);
  assert.match(src, /Expense History/);
});
