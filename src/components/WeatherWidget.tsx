import React, { useState, useEffect, useCallback } from 'react';
import {
  CloudSun,
  Search,
  Wind,
  Droplets,
  Sun,
  Cloud,
  CloudFog,
  CloudDrizzle,
  CloudRain,
  CloudSnow,
  CloudRainWind,
  CloudLightning,
  Thermometer,
  Shirt,
  Calendar,
  Sparkles,
  AlertTriangle,
  RefreshCw,
  Clock,
  X,
} from 'lucide-react';
import { fetchLiveWeather, getWeatherDescription } from '../services/weatherService';
import { WeatherData } from '../types';

interface WeatherWidgetProps {
  initialDestination?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  tripTitle?: string;
}

function WeatherConditionIcon({
  weatherCode,
  className = 'w-7 h-7',
}: {
  weatherCode: number;
  className?: string;
}) {
  const { icon } = getWeatherDescription(weatherCode);

  switch (icon) {
    case 'Sun':
      return <Sun className={`${className} text-amber-500`} aria-label="Clear Sky" />;
    case 'CloudSun':
      return <CloudSun className={`${className} text-blue-500`} aria-label="Partly Cloudy" />;
    case 'Cloud':
      return <Cloud className={`${className} text-slate-500`} aria-label="Overcast" />;
    case 'CloudFog':
      return <CloudFog className={`${className} text-slate-400`} aria-label="Foggy" />;
    case 'CloudDrizzle':
      return <CloudDrizzle className={`${className} text-sky-500`} aria-label="Light Drizzle" />;
    case 'CloudRain':
      return <CloudRain className={`${className} text-blue-600`} aria-label="Rain Showers" />;
    case 'CloudSnow':
      return <CloudSnow className={`${className} text-cyan-500`} aria-label="Snowfall" />;
    case 'CloudRainWind':
      return <CloudRainWind className={`${className} text-indigo-600`} aria-label="Heavy Rain" />;
    case 'CloudLightning':
      return <CloudLightning className={`${className} text-amber-600`} aria-label="Thunderstorms" />;
    default:
      return <CloudSun className={`${className} text-blue-500`} aria-label="Weather" />;
  }
}

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({
  initialDestination = 'Udaipur',
  initialStartDate = '',
  initialEndDate = '',
  tripTitle,
}) => {
  const [query, setQuery] = useState(initialDestination);
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWeather = useCallback(
    async (city: string, start?: string, end?: string) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchLiveWeather(city, {
          startDate: start?.trim() || undefined,
          endDate: end?.trim() || undefined,
        });
        setWeather(data);
      } catch (e: any) {
        console.error('Weather load error:', e);
        setWeather(null);
        setError(
          e?.message ||
            'Unable to retrieve live weather forecasts from Open-Meteo right now.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    setQuery(initialDestination);
    setStartDate(initialStartDate);
    setEndDate(initialEndDate);
    loadWeather(initialDestination, initialStartDate, initialEndDate);
  }, [initialDestination, initialStartDate, initialEndDate, loadWeather]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadWeather(query, startDate, endDate);
  };

  const handleClearDates = () => {
    setStartDate('');
    setEndDate('');
    loadWeather(query, '', '');
  };

  // Dynamic packing suggestions based strictly on real Open-Meteo data
  const getTravelPackingTips = (data: WeatherData) => {
    const tips: string[] = [];
    if (data.temp !== null) {
      if (data.temp < 12) {
        tips.push('Pack a warm winter coat, thermal layers, and insulated footwear.');
      } else if (data.temp < 20) {
        tips.push('Light jacket or comfortable sweater recommended for mornings & evenings.');
      } else {
        tips.push('Breathable clothing, sunglasses, and UV protection recommended.');
      }
    }

    const hasRainRisk =
      data.condition.toLowerCase().includes('rain') ||
      data.weatherCode >= 50 ||
      data.forecast.some((d) => (d.precipitationChance ?? 0) >= 40);

    if (hasRainRisk) {
      tips.push('Bring a compact umbrella or rain jacket based on rainfall probability.');
    } else if (data.forecast.some((d) => d.available !== false)) {
      tips.push('Low rainfall probability across available forecast days for outdoor sightseeing.');
    }

    if (data.humidity !== null && data.humidity > 70) {
      tips.push('High humidity: Stay well hydrated throughout outdoor activities.');
    }

    if (tips.length === 0) {
      tips.push('Check individual forecast days before finalizing your packing list.');
    }

    return tips;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header, Destination & Travel Dates Search Bar */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
              <CloudSun className="w-4 h-4" />
              <span>Real-Time Open-Meteo Weather & Forecast</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-heading">
              Weather Updates
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {tripTitle
                ? `Live Open-Meteo forecasts synced with "${tripTitle}". Change city or travel dates below.`
                : 'Verified temperature, conditions, and rainfall probability powered by Open-Meteo.'}
            </p>
          </div>

          <form
            onSubmit={handleSearch}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 w-full lg:max-w-2xl items-end"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Destination
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Udaipur, Jaipur, Paris..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-label="Travel start date"
                className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-label="Travel end date"
                className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-1 flex items-center gap-1.5">
              <button
                type="submit"
                className="w-full py-2 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
              >
                Check
              </button>
            </div>
          </form>
        </div>

        {(startDate || endDate) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
            <span className="text-slate-600">
              Filtering forecast for travel dates:{' '}
              <span className="font-semibold text-slate-900">
                {startDate || endDate} → {endDate || startDate}
              </span>
            </span>
            <button
              type="button"
              onClick={handleClearDates}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Show upcoming 7-day forecast
            </button>
          </div>
        )}
      </div>

      {/* Quick City Presets */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-400 text-xs font-medium">Quick Explore:</span>
        {[
          'Udaipur, India',
          'Jaipur, India',
          'Delhi, India',
          'Goa, India',
          'Paris, France',
          'Tokyo, Japan',
          'Rome, Italy',
          'Zurich, Switzerland',
        ].map((city) => (
          <button
            key={city}
            type="button"
            onClick={() => {
              setQuery(city);
              loadWeather(city, startDate, endDate);
            }}
            className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
          >
            {city.split(',')[0]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-slate-200">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-500 font-medium">
            Retrieving live Open-Meteo weather data...
          </p>
        </div>
      ) : error ? (
        <div className="p-8 bg-white rounded-3xl border border-rose-200 shadow-xs text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 font-heading">
            Weather Forecast Unavailable
          </h3>
          <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">{error}</p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => loadWeather(query, startDate, endDate)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry Open-Meteo
            </button>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={handleClearDates}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                Reset Dates
              </button>
            )}
          </div>
        </div>
      ) : weather ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Weather Card */}
          <div className="lg:col-span-2 bg-gradient-to-br from-blue-600 via-indigo-600 to-teal-500 text-white p-6 sm:p-8 rounded-3xl shadow-xl flex flex-col justify-between relative overflow-hidden">
            <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />

            <div className="flex items-start justify-between relative z-10 gap-4">
              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-white/20 text-xs font-semibold backdrop-blur-md mb-2">
                  Open-Meteo Live Meteorological Feed
                </span>
                <h2 className="text-3xl sm:text-4xl font-extrabold font-heading">{weather.city}</h2>
                <p className="text-blue-100 text-xs mt-1">
                  {weather.country || 'Verified Coordinates'}
                  {typeof weather.lat === 'number' && typeof weather.lng === 'number'
                    ? ` • ${weather.lat.toFixed(2)}°, ${weather.lng.toFixed(2)}°`
                    : ''}
                </p>
              </div>

              <div className="text-right flex flex-col items-end">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-white/15 backdrop-blur-md">
                    <WeatherConditionIcon
                      weatherCode={weather.weatherCode}
                      className="w-8 h-8 text-white!"
                    />
                  </div>
                  <div className="text-5xl sm:text-6xl font-extrabold font-heading">
                    {weather.temp !== null ? `${weather.temp}°C` : 'N/A'}
                  </div>
                </div>
                <p className="text-xs text-blue-100 mt-1">
                  {weather.feelsLike !== null
                    ? `Feels like ${weather.feelsLike}°C`
                    : 'Apparent temp unavailable'}
                </p>
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-white/20 grid grid-cols-2 sm:grid-cols-4 gap-4 relative z-10">
              <div className="p-3 rounded-2xl bg-white/10 backdrop-blur-md">
                <span className="text-[11px] text-blue-100 flex items-center gap-1">
                  <Sun className="w-3.5 h-3.5" /> Condition
                </span>
                <p className="text-sm font-bold text-white mt-1">{weather.condition}</p>
              </div>

              <div className="p-3 rounded-2xl bg-white/10 backdrop-blur-md">
                <span className="text-[11px] text-blue-100 flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5" /> Humidity
                </span>
                <p className="text-sm font-bold text-white mt-1">
                  {weather.humidity !== null ? `${weather.humidity}%` : 'Unavailable'}
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-white/10 backdrop-blur-md">
                <span className="text-[11px] text-blue-100 flex items-center gap-1">
                  <Wind className="w-3.5 h-3.5" /> Wind Speed
                </span>
                <p className="text-sm font-bold text-white mt-1">
                  {weather.windSpeed !== null ? `${weather.windSpeed} km/h` : 'Unavailable'}
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-white/10 backdrop-blur-md">
                <span className="text-[11px] text-blue-100 flex items-center gap-1">
                  <Thermometer className="w-3.5 h-3.5" /> Max UV Index
                </span>
                <p className="text-sm font-bold text-white mt-1">
                  {weather.uvIndex !== null ? `${weather.uvIndex} / 11+` : 'Unavailable'}
                </p>
              </div>
            </div>
          </div>

          {/* Packing & Traveler Suggestions */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-teal-600 mb-2 font-heading">
                <Shirt className="w-4 h-4" />
                <span>Traveler Clothing & Packing Advice</span>
              </div>
              <h3 className="text-base font-bold text-slate-900 font-heading mb-4">
                What to Wear & Bring
              </h3>

              <div className="space-y-3">
                {getTravelPackingTips(weather).map((tip, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs text-slate-700 flex items-start gap-2.5"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-500 mt-1.5 shrink-0" />
                    <span>{tip}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 p-3 rounded-2xl bg-blue-50 border border-blue-100 text-xs text-blue-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                {weather.forecastWindow
                  ? `Open-Meteo verified window: ${weather.forecastWindow.minDate} to ${weather.forecastWindow.maxDate}.`
                  : 'Forecast data is retrieved directly from Open-Meteo.'}
              </span>
            </div>
          </div>

          {/* Daily Forecast Grid */}
          <div className="lg:col-span-3 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 font-heading flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-600" />
                {weather.requestedStartDate || weather.requestedEndDate
                  ? `Travel Forecast (${weather.requestedStartDate || weather.requestedEndDate} to ${weather.requestedEndDate || weather.requestedStartDate})`
                  : `${weather.forecast.length}-Day Open-Meteo Forecast`}
              </h3>
              {(weather.requestedStartDate || weather.requestedEndDate) && (
                <button
                  type="button"
                  onClick={handleClearDates}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer self-start sm:self-auto"
                >
                  View Next 7 Days Instead
                </button>
              )}
            </div>

            {weather.forecastNotice && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{weather.forecastNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={handleClearDates}
                  className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold text-xs shrink-0 transition-colors cursor-pointer"
                >
                  View Available Forecast
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 gap-3.5">
              {weather.forecast.map((day, idx) =>
                day.available === false ? (
                  <div
                    key={day.date || idx}
                    className="p-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 text-center flex flex-col justify-between min-h-[168px]"
                    title={day.unavailableReason}
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-700">{day.dayName}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">{day.date}</p>
                    </div>
                    <div className="my-2 flex justify-center">
                      <Clock className="w-6 h-6 text-slate-300" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Forecast Unavailable</p>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                        Outside 16-day window
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    key={day.date || idx}
                    className={`p-4 rounded-2xl border text-center transition-all ${
                      idx === 0
                        ? 'bg-blue-50/60 border-blue-200 font-medium'
                        : 'bg-slate-50/60 border-slate-200/70 hover:bg-slate-100/60'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-800">{day.dayName}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{day.date}</p>

                    <div className="my-3 flex justify-center">
                      <WeatherConditionIcon weatherCode={day.weatherCode} className="w-7 h-7" />
                    </div>

                    <p className="text-xs font-semibold text-slate-700 truncate" title={day.condition}>
                      {day.condition}
                    </p>

                    <div className="mt-2 flex items-center justify-center gap-2 text-xs">
                      <span className="font-bold text-slate-900">
                        {day.maxTemp !== null ? `${day.maxTemp}°` : 'N/A'}
                      </span>
                      <span className="text-slate-400 font-medium">
                        {day.minTemp !== null ? `${day.minTemp}°` : 'N/A'}
                      </span>
                    </div>

                    <div className="mt-2 text-[10px] text-blue-600 font-medium flex items-center justify-center gap-1">
                      <CloudRain className="w-3 h-3 shrink-0" />
                      <span>
                        {day.precipitationChance !== null
                          ? `${day.precipitationChance}% rain`
                          : 'Rain N/A'}
                      </span>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
