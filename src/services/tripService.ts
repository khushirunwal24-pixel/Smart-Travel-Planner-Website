import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Trip, Itinerary, Expense, DayItinerary } from '../types';

const TRIPS_STORAGE_KEY = 'stp_trips_store_v2';
const ITINERARIES_STORAGE_KEY = 'stp_itineraries_store_v2';
const EXPENSES_STORAGE_KEY = 'stp_expenses_store_v2';
const SELECTED_TRIP_KEY = 'stp_selected_trip_by_user_v2';
const LEGACY_TRIPS_KEY = 'stp_guest_trips';
const LEGACY_ITINERARIES_KEY = 'stp_guest_itineraries';
const LEGACY_EXPENSES_KEY = 'stp_guest_expenses';
const LEGACY_PURGED_FLAG = 'stp_legacy_demo_purged_v2';
const ITINERARY_META_KEY = 'stp_itinerary_meta_v1';

const LEGACY_DEMO_TRIP_IDS = new Set(['demo_trip_paris', 'demo_trip_tokyo']);
const LEGACY_DEMO_ITINERARY_IDS = new Set(['itinerary_demo_trip_paris']);
const LEGACY_DEMO_EXPENSE_IDS = new Set([
  'exp_paris_1',
  'exp_paris_2',
  'exp_paris_3',
  'exp_paris_4',
  'exp_paris_5',
]);

// In-memory storage fallback for Node/SSR test environments
const memoryStorage = new Map<string, string>();

function readRawStorage(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // Fallback to memoryStorage below
  }
  return memoryStorage.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
      return;
    }
  } catch (e) {
    console.error('Local storage save failed:', e);
  }
  memoryStorage.set(key, value);
}

function removeRawStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  memoryStorage.delete(key);
}

export function clearTripStorageForTests(): void {
  memoryStorage.clear();
  for (const key of [
    TRIPS_STORAGE_KEY,
    ITINERARIES_STORAGE_KEY,
    EXPENSES_STORAGE_KEY,
    SELECTED_TRIP_KEY,
    LEGACY_TRIPS_KEY,
    LEGACY_ITINERARIES_KEY,
    LEGACY_EXPENSES_KEY,
    LEGACY_PURGED_FLAG,
    ITINERARY_META_KEY,
  ]) {
    removeRawStorage(key);
  }
}

/**
 * Migrate any real user-created records from v1 guest keys while stripping out
 * the old hardcoded Paris/Tokyo demo seed entries.
 */
function migrateAndPurgeLegacyDemoDataOnce(): void {
  if (readRawStorage(LEGACY_PURGED_FLAG) === 'true') return;

  try {
    const legacyTripsRaw = readRawStorage(LEGACY_TRIPS_KEY);
    if (legacyTripsRaw && !readRawStorage(TRIPS_STORAGE_KEY)) {
      const parsed = JSON.parse(legacyTripsRaw) as Trip[];
      const realTrips = Array.isArray(parsed)
        ? parsed.filter((t) => t && !LEGACY_DEMO_TRIP_IDS.has(t.id))
        : [];
      if (realTrips.length > 0) {
        writeRawStorage(TRIPS_STORAGE_KEY, JSON.stringify(realTrips));
      }
    }

    const legacyItRaw = readRawStorage(LEGACY_ITINERARIES_KEY);
    if (legacyItRaw && !readRawStorage(ITINERARIES_STORAGE_KEY)) {
      const parsed = JSON.parse(legacyItRaw) as Itinerary[];
      const realIts = Array.isArray(parsed)
        ? parsed.filter(
            (it) =>
              it &&
              !LEGACY_DEMO_ITINERARY_IDS.has(it.id) &&
              !LEGACY_DEMO_TRIP_IDS.has(it.tripId)
          )
        : [];
      if (realIts.length > 0) {
        writeRawStorage(ITINERARIES_STORAGE_KEY, JSON.stringify(realIts));
      }
    }

    const legacyExpRaw = readRawStorage(LEGACY_EXPENSES_KEY);
    if (legacyExpRaw && !readRawStorage(EXPENSES_STORAGE_KEY)) {
      const parsed = JSON.parse(legacyExpRaw) as Expense[];
      const realExps = Array.isArray(parsed)
        ? parsed.filter(
            (e) =>
              e &&
              !LEGACY_DEMO_EXPENSE_IDS.has(e.id) &&
              !LEGACY_DEMO_TRIP_IDS.has(e.tripId)
          )
        : [];
      if (realExps.length > 0) {
        writeRawStorage(EXPENSES_STORAGE_KEY, JSON.stringify(realExps));
      }
    }
  } catch {
    // Ignore malformed legacy storage
  }

  writeRawStorage(LEGACY_PURGED_FLAG, 'true');
}

function getLocalData<T>(key: string): T[] {
  migrateAndPurgeLegacyDemoDataOnce();
  try {
    const raw = readRawStorage(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function setLocalData<T>(key: string, data: T[]): void {
  writeRawStorage(key, JSON.stringify(data));
}

function isLocalMode(userId: string, isGuest: boolean): boolean {
  return isGuest || !userId || userId.startsWith('guest_');
}

export function getSelectedTripId(userId: string): string | null {
  try {
    const raw = readRawStorage(SELECTED_TRIP_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[userId] || null;
  } catch {
    return null;
  }
}

export function setSelectedTripId(userId: string, tripId: string | null): void {
  try {
    const raw = readRawStorage(SELECTED_TRIP_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    if (tripId) {
      map[userId] = tripId;
    } else {
      delete map[userId];
    }
    writeRawStorage(SELECTED_TRIP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function sortTripsNewestFirst(trips: Trip[]): Trip[] {
  return [...trips].sort((a, b) => {
    const aMs = new Date(a.updatedAt || a.createdAt || 0).getTime();
    const bMs = new Date(b.updatedAt || b.createdAt || 0).getTime();
    return bMs - aMs;
  });
}

// Trip Service APIs
export async function getTrips(userId: string, isGuest = false): Promise<Trip[]> {
  if (isLocalMode(userId, isGuest)) {
    const list = getLocalData<Trip>(TRIPS_STORAGE_KEY).filter(
      (t) => !t.userId || t.userId === userId
    );
    return sortTripsNewestFirst(list);
  }

  const tripsCollection = collection(db, 'trips');
  try {
    const q = query(tripsCollection, where('userId', '==', userId));
    const snapshot = await getDocs(q);
    const trips = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Trip));
    return sortTripsNewestFirst(trips);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, 'trips');
    } catch {
      // Diagnostic logged via handleFirestoreError
    }
    const local = getLocalData<Trip>(TRIPS_STORAGE_KEY).filter((t) => t.userId === userId);
    return sortTripsNewestFirst(local);
  }
}

export async function createTrip(
  trip: Omit<Trip, 'id' | 'createdAt' | 'updatedAt'>,
  isGuest = false
): Promise<Trip> {
  const id = 'trip_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
  const now = new Date().toISOString();
  const newTrip: Trip = {
    ...trip,
    id,
    createdAt: now,
    updatedAt: now,
  };

  if (isLocalMode(trip.userId, isGuest)) {
    const current = getLocalData<Trip>(TRIPS_STORAGE_KEY);
    setLocalData(TRIPS_STORAGE_KEY, [newTrip, ...current]);
    setSelectedTripId(trip.userId, newTrip.id);
    return newTrip;
  }

  const tripDocRef = doc(db, 'trips', id);
  try {
    await setDoc(tripDocRef, newTrip);
    setSelectedTripId(trip.userId, newTrip.id);
    return newTrip;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `trips/${id}`);
    throw error;
  }
}

export async function updateTrip(
  tripId: string,
  updates: Partial<Trip>,
  isGuest = false,
  userId = ''
): Promise<Trip | null> {
  const now = new Date().toISOString();
  const effectiveUserId = updates.userId || userId;
  const cleanUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined) {
      cleanUpdates[k] = v;
    }
  }
  if (typeof cleanUpdates.budget === 'number' && (!Number.isFinite(cleanUpdates.budget) || cleanUpdates.budget < 0)) {
    cleanUpdates.budget = 0;
  }

  if (isLocalMode(effectiveUserId, isGuest)) {
    const current = getLocalData<Trip>(TRIPS_STORAGE_KEY);
    let updatedTrip: Trip | null = null;
    const updated = current.map((t) => {
      if (t.id === tripId) {
        updatedTrip = { ...t, ...(cleanUpdates as Partial<Trip>), updatedAt: now };
        return updatedTrip;
      }
      return t;
    });
    setLocalData(TRIPS_STORAGE_KEY, updated);
    return updatedTrip;
  }

  const tripDocRef = doc(db, 'trips', tripId);
  try {
    await updateDoc(tripDocRef, { ...cleanUpdates, updatedAt: now });
    const snap = await getDoc(tripDocRef);
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Trip) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `trips/${tripId}`);
    return null;
  }
}

export async function deleteTrip(
  tripId: string,
  isGuest = false,
  userId = ''
): Promise<void> {
  if (isLocalMode(userId, isGuest)) {
    const currentTrips = getLocalData<Trip>(TRIPS_STORAGE_KEY);
    const targetTrip = currentTrips.find((t) => t.id === tripId);
    setLocalData(
      TRIPS_STORAGE_KEY,
      currentTrips.filter((t) => t.id !== tripId)
    );

    const currentIts = getLocalData<Itinerary>(ITINERARIES_STORAGE_KEY);
    setLocalData(
      ITINERARIES_STORAGE_KEY,
      currentIts.filter((it) => it.tripId !== tripId)
    );

    const currentExps = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    setLocalData(
      EXPENSES_STORAGE_KEY,
      currentExps.filter((e) => e.tripId !== tripId)
    );

    const ownerId = userId || targetTrip?.userId || '';
    if (ownerId && getSelectedTripId(ownerId) === tripId) {
      setSelectedTripId(ownerId, null);
    }
    return;
  }

  const tripDocRef = doc(db, 'trips', tripId);
  try {
    await deleteDoc(tripDocRef);
    if (userId && getSelectedTripId(userId) === tripId) {
      setSelectedTripId(userId, null);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `trips/${tripId}`);
  }
}

interface ItineraryExtraMeta {
  discoveredAttractions?: Itinerary['discoveredAttractions'];
  budgetSummary?: Itinerary['budgetSummary'];
}

function getItineraryMeta(tripId: string): ItineraryExtraMeta {
  try {
    const raw = readRawStorage(ITINERARY_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ItineraryExtraMeta>;
    return parsed[tripId] || {};
  } catch {
    return {};
  }
}

function saveItineraryMeta(tripId: string, meta: ItineraryExtraMeta) {
  try {
    const raw = readRawStorage(ITINERARY_META_KEY);
    const parsed: Record<string, ItineraryExtraMeta> = raw ? JSON.parse(raw) : {};
    const compactAttractions = (meta.discoveredAttractions || []).map((a) => ({
      ...a,
      osmTags: {},
    }));
    parsed[tripId] = {
      discoveredAttractions: compactAttractions,
      budgetSummary: meta.budgetSummary,
    };
    writeRawStorage(ITINERARY_META_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota issues
  }
}

// Itinerary Service APIs
export async function getItinerary(
  tripId: string,
  userId: string,
  isGuest = false
): Promise<Itinerary | null> {
  const extraMeta = getItineraryMeta(tripId);

  if (isLocalMode(userId, isGuest)) {
    const list = getLocalData<Itinerary>(ITINERARIES_STORAGE_KEY);
    const found = list.find((it) => it.tripId === tripId);
    if (!found) return null;
    return {
      ...found,
      discoveredAttractions: found.discoveredAttractions || extraMeta.discoveredAttractions,
      budgetSummary: found.budgetSummary || extraMeta.budgetSummary,
    };
  }

  const itRef = doc(db, 'itineraries', `itinerary_${tripId}`);
  try {
    const snap = await getDoc(itRef);
    if (snap.exists()) {
      const data = snap.data();
      let days: DayItinerary[] = [];
      try {
        days = typeof data.daysJson === 'string' ? JSON.parse(data.daysJson) : data.days || [];
      } catch {
        days = data.days || [];
      }
      return {
        id: snap.id,
        tripId: data.tripId,
        userId: data.userId,
        destination: data.destination,
        totalDays: data.totalDays,
        days,
        discoveredAttractions: extraMeta.discoveredAttractions,
        budgetSummary: extraMeta.budgetSummary,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }
    return null;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, `itineraries/itinerary_${tripId}`);
    } catch {
      // Diagnostic logged via handleFirestoreError
    }
    const list = getLocalData<Itinerary>(ITINERARIES_STORAGE_KEY);
    const found = list.find((it) => it.tripId === tripId);
    return found
      ? {
          ...found,
          discoveredAttractions: found.discoveredAttractions || extraMeta.discoveredAttractions,
          budgetSummary: found.budgetSummary || extraMeta.budgetSummary,
        }
      : null;
  }
}

export async function saveItinerary(
  tripId: string,
  userId: string,
  destination: string,
  days: DayItinerary[],
  isGuest = false,
  extra?: ItineraryExtraMeta
): Promise<Itinerary> {
  const id = `itinerary_${tripId}`;
  const now = new Date().toISOString();

  if (extra) {
    saveItineraryMeta(tripId, extra);
  }

  // Ensure daysJson comfortably stays under Firestore's 50,000 char blueprint rule
  let serializedDays = JSON.stringify(days);
  if (serializedDays.length > 48000) {
    const trimmed = days.map((d) => ({
      ...d,
      locations: d.locations.map((loc) => ({
        ...loc,
        description: loc.description.slice(0, 160),
      })),
    }));
    serializedDays = JSON.stringify(trimmed);
  }

  const itinerary: Itinerary = {
    id,
    tripId,
    userId,
    destination,
    totalDays: days.length,
    days,
    discoveredAttractions: extra?.discoveredAttractions,
    budgetSummary: extra?.budgetSummary,
    createdAt: now,
    updatedAt: now,
  };

  if (isLocalMode(userId, isGuest)) {
    const list = getLocalData<Itinerary>(ITINERARIES_STORAGE_KEY);
    const filtered = list.filter((i) => i.tripId !== tripId);
    setLocalData(ITINERARIES_STORAGE_KEY, [itinerary, ...filtered]);
    return itinerary;
  }

  const itRef = doc(db, 'itineraries', id);
  try {
    await setDoc(itRef, {
      tripId,
      userId,
      destination,
      totalDays: days.length,
      daysJson: serializedDays,
      createdAt: now,
      updatedAt: now,
    });
    return itinerary;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `itineraries/${id}`);
    throw error;
  }
}

// Expenses Service APIs (Strictly scoped by tripId + userId)
export async function getExpenses(
  tripId: string,
  userId: string,
  isGuest = false
): Promise<Expense[]> {
  if (!tripId) return [];

  if (isLocalMode(userId, isGuest)) {
    const list = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    return list.filter(
      (e) => e.tripId === tripId && (!e.userId || e.userId === userId)
    );
  }

  const expensesCol = collection(db, 'expenses');
  try {
    const q = query(
      expensesCol,
      where('userId', '==', userId),
      where('tripId', '==', tripId)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Expense))
      .filter((e) => e.tripId === tripId);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, 'expenses');
    } catch {
      // Diagnostic logged via handleFirestoreError
    }
    const list = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    return list.filter((e) => e.tripId === tripId && e.userId === userId);
  }
}

export async function getAllExpensesForUser(
  userId: string,
  isGuest = false
): Promise<Expense[]> {
  if (isLocalMode(userId, isGuest)) {
    return getLocalData<Expense>(EXPENSES_STORAGE_KEY).filter(
      (e) => !e.userId || e.userId === userId
    );
  }

  const expensesCol = collection(db, 'expenses');
  try {
    const q = query(expensesCol, where('userId', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Expense));
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, 'expenses');
    } catch {
      // Diagnostic logged via handleFirestoreError
    }
    return getLocalData<Expense>(EXPENSES_STORAGE_KEY).filter(
      (e) => e.userId === userId
    );
  }
}

export async function addExpense(
  expense: Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>,
  isGuest = false
): Promise<Expense> {
  const parsedAmount = Number(expense.amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    throw new Error('Expense amount must be a positive number.');
  }
  const cleanTitle = String(expense.title || '').trim().slice(0, 150);
  if (!cleanTitle) {
    throw new Error('Expense title is required.');
  }
  const id = 'exp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  const now = new Date().toISOString();
  const newExp: Expense = {
    tripId: expense.tripId,
    userId: expense.userId,
    title: cleanTitle,
    amount: Math.round(parsedAmount * 100) / 100,
    category: expense.category,
    date: String(expense.date || now.split('T')[0]).trim(),
    notes: String(expense.notes || '').trim().slice(0, 500),
    id,
    createdAt: now,
    updatedAt: now,
  };

  if (isLocalMode(expense.userId, isGuest)) {
    const current = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    setLocalData(EXPENSES_STORAGE_KEY, [newExp, ...current]);
    return newExp;
  }

  const docRef = doc(db, 'expenses', id);
  try {
    await setDoc(docRef, newExp);
    return newExp;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `expenses/${id}`);
    throw error;
  }
}

export async function updateExpense(
  expenseId: string,
  updates: Partial<Expense>,
  isGuest = false,
  userId = ''
): Promise<void> {
  const now = new Date().toISOString();
  const effectiveUserId = updates.userId || userId;
  const cleanUpdates: Record<string, unknown> = {};
  if (updates.title !== undefined) {
    const cleanTitle = String(updates.title).trim().slice(0, 150);
    if (!cleanTitle) throw new Error('Expense title is required.');
    cleanUpdates.title = cleanTitle;
  }
  if (updates.amount !== undefined) {
    const parsedAmount = Number(updates.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error('Expense amount must be a positive number.');
    }
    cleanUpdates.amount = Math.round(parsedAmount * 100) / 100;
  }
  if (updates.category !== undefined) cleanUpdates.category = updates.category;
  if (updates.date !== undefined) cleanUpdates.date = String(updates.date).trim();
  if (updates.notes !== undefined) cleanUpdates.notes = String(updates.notes).trim().slice(0, 500);

  if (isLocalMode(effectiveUserId, isGuest)) {
    const current = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    setLocalData(
      EXPENSES_STORAGE_KEY,
      current.map((e) =>
        e.id === expenseId ? { ...e, ...(cleanUpdates as Partial<Expense>), updatedAt: now } : e
      )
    );
    return;
  }

  const docRef = doc(db, 'expenses', expenseId);
  try {
    await updateDoc(docRef, { ...cleanUpdates, updatedAt: now });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `expenses/${expenseId}`);
    throw error;
  }
}

export async function deleteExpense(
  expenseId: string,
  isGuest = false,
  userId = ''
): Promise<void> {
  if (isLocalMode(userId, isGuest)) {
    const current = getLocalData<Expense>(EXPENSES_STORAGE_KEY);
    setLocalData(
      EXPENSES_STORAGE_KEY,
      current.filter((e) => e.id !== expenseId)
    );
    return;
  }

  const docRef = doc(db, 'expenses', expenseId);
  try {
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `expenses/${expenseId}`);
  }
}
