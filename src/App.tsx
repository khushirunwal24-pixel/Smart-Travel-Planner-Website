import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { LandingPage } from './components/LandingPage';
import { Dashboard } from './components/Dashboard';
import { TripPlanner } from './components/TripPlanner';
import { BudgetManager } from './components/BudgetManager';
import { RouteMap } from './components/RouteMap';
import { WeatherWidget } from './components/WeatherWidget';
import { AuthModal } from './components/AuthModal';
import { ProjectSynopsisModal } from './components/ProjectSynopsisModal';
import { AttributionModal } from './components/AttributionModal';
import { ToastContainer } from './components/Toast';
import { Trip, Itinerary, ToastMessage } from './types';
import {
  getTrips,
  getItinerary,
  getSelectedTripId,
  setSelectedTripId,
} from './services/tripService';

function AppContent() {
  const { user, isGuest } = useAuth();
  const userId = user?.uid || 'guest_traveler_101';

  // Navigation tab state
  const [activeTab, setActiveTab] = useState<string>('landing');

  // Single shared source of truth for all trips + active selected trip & itinerary
  const [trips, setTrips] = useState<Trip[]>([]);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [activeItinerary, setActiveItinerary] = useState<Itinerary | null>(null);
  const [focusedMapSpot, setFocusedMapSpot] = useState<import('./types').TripLocationItem | null>(
    null
  );

  // Planner prefill from search or popular cards
  const [plannerPrefill, setPlannerPrefill] = useState<{
    destination?: string;
    startLocation?: string;
    startDate?: string;
    endDate?: string;
    travelers?: number;
    _key?: number;
  }>({
    destination: 'Udaipur',
    startLocation: 'Bilaspur',
    travelers: 2,
  });
  const [weatherDestinationOverride, setWeatherDestinationOverride] = useState<string | null>(null);

  // Modals state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [synopsisModalOpen, setSynopsisModalOpen] = useState(false);
  const [attributionModalOpen, setAttributionModalOpen] = useState(false);

  // Toast notifications state
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (type: 'success' | 'error' | 'info', title: string, message: string) => {
    const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Load all user trips & restore last selected trip from persistent storage
  useEffect(() => {
    let cancelled = false;
    async function loadUserTrips() {
      try {
        const loadedTrips = await getTrips(userId, isGuest);
        if (cancelled) return;
        setTrips(loadedTrips);

        if (loadedTrips.length === 0) {
          setActiveTrip(null);
          setActiveItinerary(null);
          return;
        }

        const savedSelectedId = getSelectedTripId(userId);
        const restored =
          (savedSelectedId && loadedTrips.find((t) => t.id === savedSelectedId)) ||
          loadedTrips[0];

        setActiveTrip(restored);
        setSelectedTripId(userId, restored.id);

        const it = await getItinerary(restored.id, userId, isGuest);
        if (!cancelled) {
          setActiveItinerary(it && it.tripId === restored.id ? it : null);
        }
      } catch (err) {
        console.warn('Initial trip load handled:', err);
      }
    }
    loadUserTrips();
    return () => {
      cancelled = true;
    };
  }, [userId, isGuest]);

  // Keep activeItinerary synchronized whenever activeTrip changes
  useEffect(() => {
    if (!activeTrip) {
      setActiveItinerary(null);
      return;
    }

    // Clear stale itinerary from any previous trip immediately
    setActiveItinerary((prev) => (prev && prev.tripId === activeTrip.id ? prev : null));

    if (activeTrip.id === 'temp_trip') return;

    let cancelled = false;
    async function loadIt() {
      try {
        const it = await getItinerary(activeTrip!.id, userId, isGuest);
        if (!cancelled) {
          setActiveItinerary(it && it.tripId === activeTrip!.id ? it : null);
        }
      } catch (err) {
        console.warn('Itinerary load handled:', err);
      }
    }
    loadIt();
    return () => {
      cancelled = true;
    };
  }, [activeTrip?.id, userId, isGuest]);

  const handleSelectTrip = (trip: Trip | null) => {
    setActiveTrip(trip);
    setSelectedTripId(userId, trip ? trip.id : null);
    setActiveItinerary((prev) => (trip && prev && prev.tripId === trip.id ? prev : null));
  };

  const handleTripSynced = (savedTrip: Trip, savedItinerary?: Itinerary | null) => {
    setTrips((prev) => {
      const others = prev.filter((t) => t.id !== savedTrip.id);
      return [savedTrip, ...others];
    });
    setActiveTrip(savedTrip);
    setSelectedTripId(userId, savedTrip.id);
    if (savedItinerary !== undefined) {
      setActiveItinerary(savedItinerary && savedItinerary.tripId === savedTrip.id ? savedItinerary : null);
    }
  };

  const handleTripDeleted = (deletedTripId: string) => {
    setTrips((prev) => {
      const remaining = prev.filter((t) => t.id !== deletedTripId);
      if (activeTrip?.id === deletedTripId) {
        const nextTrip = remaining[0] || null;
        setActiveTrip(nextTrip);
        setSelectedTripId(userId, nextTrip ? nextTrip.id : null);
        setActiveItinerary(null);
      }
      return remaining;
    });
  };

  const handleStartPlanning = (prefillData?: {
    destination?: string;
    startLocation?: string;
    startDate?: string;
    endDate?: string;
    travelers?: number;
  }) => {
    if (prefillData) {
      setPlannerPrefill({ ...prefillData, _key: Date.now() });
    }
    setActiveTab('planner');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTripCreated = (newTrip: Trip, newItinerary: Itinerary) => {
    handleTripSynced(newTrip, newItinerary);
    showToast('success', 'Trip Plan Created', `${newTrip.title} has been saved.`);
  };

  const handleViewOnMap = (
    trip: Trip,
    itinerary: Itinerary,
    spot?: import('./types').TripLocationItem
  ) => {
    handleTripSynced(trip, itinerary);
    setFocusedMapSpot(spot || null);
    setActiveTab('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDashboardNavigate = (tab: string, trip?: Trip) => {
    if (trip) {
      handleSelectTrip(trip);
    }
    setFocusedMapSpot(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (tab !== 'weather') {
            setWeatherDestinationOverride(null);
          }
          setActiveTab(tab);
        }}
        onOpenAuth={(mode = 'login') => {
          setAuthMode(mode);
          setAuthModalOpen(true);
        }}
        onOpenSynopsis={() => setSynopsisModalOpen(true)}
        onLogout={() => showToast('info', 'Signed Out', 'You have been signed out successfully.')}
      />

      {/* Main Page Routing */}
      <main className="flex-1">
        {activeTab === 'landing' && (
          <LandingPage
            onStartPlanning={handleStartPlanning}
            setActiveTab={setActiveTab}
            onOpenWeather={(destination) => {
              setWeatherDestinationOverride(destination);
              setActiveTab('weather');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenSynopsis={() => setSynopsisModalOpen(true)}
          />
        )}

        {activeTab === 'dashboard' && (
          <Dashboard
            onNavigate={handleDashboardNavigate}
            onTripDeleted={handleTripDeleted}
            onShowToast={showToast}
            onOpenSynopsis={() => setSynopsisModalOpen(true)}
          />
        )}

        {activeTab === 'planner' && (
          <TripPlanner
            prefill={plannerPrefill}
            activeTrip={activeTrip}
            activeItinerary={activeItinerary}
            trips={trips}
            onTripCreated={handleTripCreated}
            onTripSynced={handleTripSynced}
            onViewOnMap={handleViewOnMap}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetManager
            trips={trips}
            currentTrip={activeTrip}
            currentItinerary={activeItinerary}
            onSelectTrip={(t) => handleSelectTrip(t)}
            onTripUpdated={(updated) => handleTripSynced(updated)}
            onNavigateToPlanner={() => setActiveTab('planner')}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'map' && (
          <RouteMap
            trip={activeTrip}
            itinerary={activeItinerary}
            focusedSpot={focusedMapSpot}
            onSelectTrip={() => setActiveTab('dashboard')}
            onOpenWeather={() => {
              setWeatherDestinationOverride(null);
              setActiveTab('weather');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeTab === 'weather' && (
          <WeatherWidget
            initialDestination={
              weatherDestinationOverride ||
              activeTrip?.destination ||
              plannerPrefill?.destination ||
              'Udaipur'
            }
            initialStartDate={
              weatherDestinationOverride
                ? ''
                : activeTrip?.startDate || plannerPrefill?.startDate || ''
            }
            initialEndDate={
              weatherDestinationOverride
                ? ''
                : activeTrip?.endDate || plannerPrefill?.endDate || ''
            }
            tripTitle={!weatherDestinationOverride ? activeTrip?.title : undefined}
          />
        )}
      </main>

      {/* Footer */}
      <Footer
        onOpenSynopsis={() => setSynopsisModalOpen(true)}
        onOpenAttribution={() => setAttributionModalOpen(true)}
        setActiveTab={setActiveTab}
      />

      {/* Modals & Toasts */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => {
          showToast('success', 'Welcome!', 'Authentication successful.');
          setActiveTab('dashboard');
        }}
      />

      <ProjectSynopsisModal
        isOpen={synopsisModalOpen}
        onClose={() => setSynopsisModalOpen(false)}
      />

      <AttributionModal
        isOpen={attributionModalOpen}
        onClose={() => setAttributionModalOpen(false)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
