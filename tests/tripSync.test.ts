import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  clearTripStorageForTests,
  getTrips,
  createTrip,
  updateTrip,
  deleteTrip,
  getExpenses,
  getAllExpensesForUser,
  addExpense,
  updateExpense,
  deleteExpense,
  saveItinerary,
  getItinerary,
  getSelectedTripId,
  setSelectedTripId,
} from '../src/services/tripService.js';

const USER_ID = 'guest_traveler_101';

test('Default state has zero hardcoded Paris/Tokyo demo trips or sample transactions', async () => {
  clearTripStorageForTests();

  const trips = await getTrips(USER_ID, true);
  assert.equal(trips.length, 0, 'Fresh storage must start with empty trips list');

  const allExpenses = await getAllExpensesForUser(USER_ID, true);
  assert.equal(allExpenses.length, 0, 'Fresh storage must have zero sample transactions');

  assert.equal(getSelectedTripId(USER_ID), null);
});

test('Legacy v1 Paris demo trip and transactions are purged while real user trips are preserved', async () => {
  clearTripStorageForTests();

  // Simulate legacy browser localStorage with old Paris demo data + one real user trip
  const mockStore = new Map<string, string>();
  const origLocalStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => mockStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mockStore.set(k, v);
    },
    removeItem: (k: string) => {
      mockStore.delete(k);
    },
  };

  try {
    mockStore.set(
      'stp_guest_trips',
      JSON.stringify([
        {
          id: 'demo_trip_paris',
          userId: USER_ID,
          title: 'Paris Dream Vacation',
          startLocation: 'New Delhi',
          destination: 'Paris, France',
          startDate: '2026-06-15',
          endDate: '2026-06-21',
          travelers: 2,
          budget: 150000,
          travelPreferences: 'Culture',
          travelMode: 'flight',
          accommodation: 'Boutique Hotel',
          status: 'planning',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'trip_real_udaipur',
          userId: USER_ID,
          title: 'Udaipur Trip',
          startLocation: 'Bilaspur',
          destination: 'Udaipur, Rajasthan, India',
          startDate: '2026-10-01',
          endDate: '2026-10-04',
          travelers: 2,
          budget: 18000,
          travelPreferences: 'Historical',
          travelMode: 'train',
          accommodation: 'Boutique Hotel',
          status: 'planning',
          createdAt: '2026-02-01T00:00:00Z',
          updatedAt: '2026-02-01T00:00:00Z',
        },
      ])
    );

    mockStore.set(
      'stp_guest_expenses',
      JSON.stringify([
        {
          id: 'exp_paris_1',
          tripId: 'demo_trip_paris',
          userId: USER_ID,
          title: 'Round-trip Flight Booking',
          amount: 58000,
          category: 'Transport',
          date: '2026-05-02',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'exp_real_1',
          tripId: 'trip_real_udaipur',
          userId: USER_ID,
          title: 'Train Tickets',
          amount: 2400,
          category: 'Transport',
          date: '2026-10-01',
          createdAt: '2026-02-01T00:00:00Z',
        },
      ])
    );

    const migratedTrips = await getTrips(USER_ID, false);
    assert.equal(migratedTrips.length, 1);
    assert.equal(migratedTrips[0].id, 'trip_real_udaipur');

    const parisExpenses = await getExpenses('demo_trip_paris', USER_ID, false);
    assert.equal(parisExpenses.length, 0);

    const realExpenses = await getExpenses('trip_real_udaipur', USER_ID, false);
    assert.equal(realExpenses.length, 1);
    assert.equal(realExpenses[0].amount, 2400);
  } finally {
    if (origLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = origLocalStorage;
    }
    clearTripStorageForTests();
  }
});

test('Jodhpur and Paris trips maintain strict budget, selected-trip, and expense isolation across updates & reload', async () => {
  clearTripStorageForTests();

  // 1. User creates Jodhpur trip in AI Trip Planner (exact scenario from bug report)
  const jodhpurTrip = await createTrip(
    {
      userId: USER_ID,
      title: 'Jodhpur Exploration',
      startLocation: 'Bilaspur',
      destination: 'Jodhpur, Rajasthan, India',
      startDate: '2026-11-20',
      endDate: '2026-11-30',
      travelers: 2,
      budget: 25000,
      travelPreferences: 'Historical, Culture',
      travelMode: 'train',
      accommodation: 'Boutique Hotel',
      status: 'planning',
    },
    false
  );
  setSelectedTripId(USER_ID, jodhpurTrip.id);

  // Verify selected trip persists and starts with ₹0 spent / full ₹25,000 remaining
  assert.equal(getSelectedTripId(USER_ID), jodhpurTrip.id);
  const initialJodhpurExpenses = await getExpenses(jodhpurTrip.id, USER_ID, false);
  assert.equal(initialJodhpurExpenses.length, 0);
  const jodhpurInitialSpent = initialJodhpurExpenses.reduce((s, e) => s + e.amount, 0);
  assert.equal(jodhpurInitialSpent, 0);
  assert.equal(jodhpurTrip.budget - jodhpurInitialSpent, 25000);

  // 2. User creates a separate Paris trip
  const parisTrip = await createTrip(
    {
      userId: USER_ID,
      title: 'Paris Exploration',
      startLocation: 'New Delhi',
      destination: 'Paris, France',
      startDate: '2027-04-10',
      endDate: '2027-04-16',
      travelers: 2,
      budget: 150000,
      travelPreferences: 'Culture, Food & Gastronomy',
      travelMode: 'flight',
      accommodation: 'Boutique Hotel',
      status: 'planning',
    },
    false
  );
  setSelectedTripId(USER_ID, parisTrip.id);
  assert.notEqual(jodhpurTrip.id, parisTrip.id);

  // 3. Log expenses separately for Jodhpur (₹3,500) and Paris (₹9,000 + ₹12,500)
  const jExp = await addExpense(
    {
      tripId: jodhpurTrip.id,
      userId: USER_ID,
      title: 'Mehrangarh Fort Entry & Audio Guide',
      amount: 3500,
      category: 'Activities',
      date: '2026-11-21',
    },
    false
  );

  const pExp1 = await addExpense(
    {
      tripId: parisTrip.id,
      userId: USER_ID,
      title: 'Louvre Museum Tickets',
      amount: 9000,
      category: 'Activities',
      date: '2027-04-11',
    },
    false
  );

  await addExpense(
    {
      tripId: parisTrip.id,
      userId: USER_ID,
      title: 'Le Marais Boutique Stay Deposit',
      amount: 12500,
      category: 'Accommodation',
      date: '2027-04-10',
    },
    false
  );

  // Check Jodhpur budget math (must NOT include Paris expenses)
  const jExpenses = await getExpenses(jodhpurTrip.id, USER_ID, false);
  assert.equal(jExpenses.length, 1);
  const jSpent = jExpenses.reduce((s, e) => s + e.amount, 0);
  assert.equal(jSpent, 3500);
  assert.equal(jodhpurTrip.budget - jSpent, 21500);

  // Check Paris budget math (must NOT include Jodhpur expenses)
  const pExpenses = await getExpenses(parisTrip.id, USER_ID, false);
  assert.equal(pExpenses.length, 2);
  const pSpent = pExpenses.reduce((s, e) => s + e.amount, 0);
  assert.equal(pSpent, 21500);
  assert.equal(parisTrip.budget - pSpent, 128500);

  // 4. Update Jodhpur trip budget & travelers as guest/default userId (verifies isLocalMode works for updateTrip)
  const updatedJodhpur = await updateTrip(
    jodhpurTrip.id,
    { budget: 30000, travelers: 3 },
    false,
    USER_ID
  );
  assert.ok(updatedJodhpur);
  assert.equal(updatedJodhpur!.budget, 30000);
  assert.equal(updatedJodhpur!.travelers, 3);

  // 5. Update and delete an expense cleanly
  await updateExpense(jExp.id, { amount: 4200 }, false, USER_ID);
  const jAfterEdit = await getExpenses(jodhpurTrip.id, USER_ID, false);
  assert.equal(jAfterEdit[0].amount, 4200);

  await deleteExpense(pExp1.id, false, USER_ID);
  const pAfterDelete = await getExpenses(parisTrip.id, USER_ID, false);
  assert.equal(pAfterDelete.length, 1);
  assert.equal(pAfterDelete[0].amount, 12500);

  // 6. Save an itinerary for Jodhpur and confirm deleting Paris cascades without touching Jodhpur
  await saveItinerary(
    parisTrip.id,
    USER_ID,
    parisTrip.destination,
    [],
    false
  );
  await deleteTrip(parisTrip.id, false, USER_ID);

  const remainingTrips = await getTrips(USER_ID, false);
  assert.equal(remainingTrips.length, 1);
  assert.equal(remainingTrips[0].id, jodhpurTrip.id);
  assert.equal(remainingTrips[0].budget, 30000);
  assert.equal((await getExpenses(parisTrip.id, USER_ID, false)).length, 0);
  assert.equal(await getItinerary(parisTrip.id, USER_ID, false), null);
  assert.equal(getSelectedTripId(USER_ID), null); // cleared because parisTrip was the selected trip
});

test('App, TripPlanner, and BudgetManager wire shared trip selection and clear stale Paris state', () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const plannerSrc = fs.readFileSync(path.join(root, 'src/components/TripPlanner.tsx'), 'utf8');
  const budgetSrc = fs.readFileSync(path.join(root, 'src/components/BudgetManager.tsx'), 'utf8');
  const tripServiceSrc = fs.readFileSync(path.join(root, 'src/services/tripService.ts'), 'utf8');

  assert.match(appSrc, /setSelectedTripId/);
  assert.match(appSrc, /getSelectedTripId/);
  assert.match(appSrc, /trips=\{trips\}/);
  assert.match(appSrc, /onTripSynced=\{handleTripSynced\}/);

  assert.match(plannerSrc, /persistAndSyncTrip/);
  assert.match(plannerSrc, /handleSaveTripParametersOnly/);
  assert.match(plannerSrc, /onTripSynced\?\./);

  assert.match(budgetSrc, /sharedTrips !== undefined/);
  assert.match(budgetSrc, /list\s*\.filter\(\(e\) => e\.tripId === activeTripId\)/);

  assert.doesNotMatch(tripServiceSrc, /Paris Dream Vacation/);
  assert.doesNotMatch(tripServiceSrc, /Round-trip Flight Booking/);
});
