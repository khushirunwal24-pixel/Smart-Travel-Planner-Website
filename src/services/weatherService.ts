import { WeatherData, DailyForecast } from '../types';

const weatherCache = new Map<string, { data: WeatherData; expiresAt: number }>();
const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export type WeatherErrorCode =
  | 'EMPTY_DESTINATION'
  | 'INVALID_DATES'
  | 'LOCATION_NOT_FOUND'
  | 'API_ERROR'
  | 'NETWORK_ERROR';

export class WeatherServiceError extends Error {
  code: WeatherErrorCode;
  statusCode?: number;

  constructor(code: WeatherErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = 'WeatherServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function clearWeatherCache(): void {
  weatherCache.clear();
}

// Map WMO weather codes to human descriptions and Lucide icon names
export function getWeatherDescription(code: number): { label: string; icon: string } {
  if (code === 0) return { label: 'Clear Sky', icon: 'Sun' };
  if (code === 1 || code === 2) return { label: 'Partly Cloudy', icon: 'CloudSun' };
  if (code === 3) return { label: 'Overcast', icon: 'Cloud' };
  if (code >= 45 && code <= 48) return { label: 'Foggy / Haze', icon: 'CloudFog' };
  if (code >= 51 && code <= 55) return { label: 'Light Drizzle', icon: 'CloudDrizzle' };
  if (code >= 56 && code <= 57) return { label: 'Freezing Drizzle', icon: 'CloudDrizzle' };
  if (code >= 61 && code <= 65) return { label: 'Rain Showers', icon: 'CloudRain' };
  if (code >= 66 && code <= 67) return { label: 'Freezing Rain', icon: 'CloudRain' };
  if (code >= 71 && code <= 77) return { label: 'Snowfall', icon: 'CloudSnow' };
  if (code >= 80 && code <= 82) return { label: 'Heavy Rain Showers', icon: 'CloudRainWind' };
  if (code >= 85 && code <= 86) return { label: 'Snow Showers', icon: 'CloudSnow' };
  if (code >= 95 && code <= 99) return { label: 'Thunderstorms', icon: 'CloudLightning' };
  return { label: 'Mild / Pleasant', icon: 'CloudSun' };
}

export interface WeatherServiceOptions {
  geocodeUrl?: string;
  forecastUrl?: string;
  startDate?: string;
  endDate?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function enumerateDateRange(startDate: string, endDate: string, maxDays = 16): string[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
    return [];
  }
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && dates.length < maxDays) {
    dates.push(cursor.toISOString().split('T')[0]);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function formatDayName(dateStr: string, todayIso?: string): string {
  if (todayIso && dateStr === todayIso) {
    return 'Today';
  }
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

async function parseOpenMeteoJson(res: Response, contextLabel: string): Promise<any> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<')
  ) {
    throw new WeatherServiceError(
      'API_ERROR',
      `${contextLabel} returned an unexpected HTML response (HTTP ${res.status}).`,
      res.status
    );
  }

  let parsed: any = null;
  try {
    parsed = trimmed ? JSON.parse(trimmed) : null;
  } catch {
    throw new WeatherServiceError(
      'API_ERROR',
      `${contextLabel} returned invalid JSON (HTTP ${res.status}).`,
      res.status
    );
  }

  if (!res.ok) {
    const reason =
      parsed?.reason || parsed?.error || `${contextLabel} failed with HTTP ${res.status}.`;
    throw new WeatherServiceError('API_ERROR', String(reason), res.status);
  }

  if (parsed && parsed.error === true) {
    throw new WeatherServiceError(
      'API_ERROR',
      String(parsed.reason || `${contextLabel} returned an error.`),
      res.status
    );
  }

  return parsed;
}

export async function fetchLiveWeather(
  destination: string,
  options?: WeatherServiceOptions
): Promise<WeatherData> {
  const trimmedDest = (destination || '').trim();
  if (!trimmedDest) {
    throw new WeatherServiceError(
      'EMPTY_DESTINATION',
      'Please enter a destination city to view live weather forecasts.'
    );
  }

  const startDate =
    options?.startDate && ISO_DATE_RE.test(options.startDate.trim())
      ? options.startDate.trim()
      : undefined;
  const endDate =
    options?.endDate && ISO_DATE_RE.test(options.endDate.trim())
      ? options.endDate.trim()
      : undefined;

  if (startDate && endDate && endDate < startDate) {
    throw new WeatherServiceError(
      'INVALID_DATES',
      'Travel end date cannot be earlier than the start date.'
    );
  }

  const parts = trimmedDest
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const cleanCity = parts[0] || trimmedDest;
  const regionHint = parts.slice(1).join(' ').toLowerCase();
  const lowerKey = cleanCity.toLowerCase();

  const geocodeEndpoint =
    options?.geocodeUrl || 'https://geocoding-api.open-meteo.com/v1/search';
  const forecastEndpoint =
    options?.forecastUrl || 'https://api.open-meteo.com/v1/forecast';

  const cacheKey = `${geocodeEndpoint}|${forecastEndpoint}|${trimmedDest.toLowerCase()}|${startDate || ''}|${endDate || ''}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  // 1. Geocode city name via Open-Meteo Geocoding API
  let geoData: any;
  try {
    const geoUrl = `${geocodeEndpoint}?name=${encodeURIComponent(
      cleanCity
    )}&count=6&language=en&format=json`;
    const geoRes = await fetch(geoUrl, { headers: { Accept: 'application/json' } });
    geoData = await parseOpenMeteoJson(geoRes, 'Open-Meteo Geocoding');
  } catch (err) {
    if (err instanceof WeatherServiceError) throw err;
    throw new WeatherServiceError(
      'NETWORK_ERROR',
      'Unable to reach Open-Meteo geocoding service. Please check your connection and try again.'
    );
  }

  if (!geoData?.results || geoData.results.length === 0) {
    throw new WeatherServiceError(
      'LOCATION_NOT_FOUND',
      `Could not find weather coordinates for "${trimmedDest}". Please check the city name or try a nearby major city.`
    );
  }

  const ranked = [...geoData.results].sort((a: any, b: any) => {
    const score = (item: any) => {
      let s = 0;
      if ((item.name || '').toLowerCase() === lowerKey) s += 100;
      if (
        regionHint &&
        ((item.country || '').toLowerCase().includes(regionHint) ||
          (item.admin1 || '').toLowerCase().includes(regionHint))
      ) {
        s += 200;
      }
      if (item.population) {
        s += Math.min(80, Math.log10(Math.max(10, item.population)) * 12);
      }
      return s;
    };
    return score(b) - score(a);
  });

  const { latitude, longitude, country, name } = ranked[0];

  // 2. Query Open-Meteo Forecast API (16-day verified horizon + current conditions)
  let data: any;
  try {const weatherUrl =
   `${forecastEndpoint}?latitude=${latitude}&longitude=${longitude}` +
   `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
   `&current_weather=true` +
   `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,relative_humidity_2m_mean` +
   `&forecast_days=16&timezone=auto`;
    const weatherRes = await fetch(weatherUrl, { headers: { Accept: 'application/json' } });
    data = await parseOpenMeteoJson(weatherRes, 'Open-Meteo Forecast');
  } catch (err) {
    if (err instanceof WeatherServiceError) throw err;
    throw new WeatherServiceError(
      'NETWORK_ERROR',
      'Unable to fetch forecast data from Open-Meteo right now. Please try again shortly.'
    );
  }

  const current = data?.current;
  const legacyCurrent = data?.current_weather;

  if (!current && !legacyCurrent && !data?.daily?.time?.length) {
    throw new WeatherServiceError(
      'API_ERROR',
      'Open-Meteo returned no current weather or daily forecast data for this location.'
    );
  }

  const rawTemp =
    typeof current?.temperature_2m === 'number'
      ? current.temperature_2m
      : typeof legacyCurrent?.temperature === 'number'
      ? legacyCurrent.temperature
      : null;

  const rawCode =
    typeof current?.weather_code === 'number'
      ? current.weather_code
      : typeof legacyCurrent?.weathercode === 'number'
      ? legacyCurrent.weathercode
      : typeof data?.daily?.weather_code?.[0] === 'number'
      ? data.daily.weather_code[0]
      : typeof data?.daily?.weathercode?.[0] === 'number'
      ? data.daily.weathercode[0]
      : 0;
  
  const rawWind =
    typeof current?.wind_speed_10m === 'number'
      ? current.wind_speed_10m
      : typeof legacyCurrent?.windspeed === 'number'
      ? legacyCurrent.windspeed
      : null;

  const rawHumidity =
    typeof current?.relative_humidity_2m === 'number'
      ? Math.round(current.relative_humidity_2m)
      : typeof data?.daily?.relative_humidity_2m_mean?.[0] === 'number'
      ? Math.round(data.daily.relative_humidity_2m_mean[0])
      : null;

  const rawFeelsLike =
    typeof current?.apparent_temperature === 'number'
      ? Math.round(current.apparent_temperature)
      : rawTemp !== null
      ? Math.round(rawTemp)
      : null;

  const rawUv =
    typeof data?.daily?.uv_index_max?.[0] === 'number'
      ? Math.round(data.daily.uv_index_max[0] * 10) / 10
      : null;

  // Map all daily forecasts returned by Open-Meteo
  const dailyTimes: string[] = Array.isArray(data?.daily?.time) ? data.daily.time : [];
  const todayIso = dailyTimes[0];
  const dailyByDate = new Map<string, DailyForecast>();

  for (let i = 0; i < dailyTimes.length; i++) {
    const dateStr = dailyTimes[i];
    const dayCodeRaw = data.daily.weather_code?.[i] ?? data.daily.weathercode?.[i] ?? rawCode;
    const dayCode = typeof dayCodeRaw === 'number' ? dayCodeRaw : 0;
    const maxRaw = data.daily.temperature_2m_max?.[i];
    const minRaw = data.daily.temperature_2m_min?.[i];
    const precipRaw = data.daily.precipitation_probability_max?.[i];

    dailyByDate.set(dateStr, {
      date: dateStr,
      dayName: formatDayName(dateStr, todayIso),
      maxTemp: typeof maxRaw === 'number' ? Math.round(maxRaw) : null,
      minTemp: typeof minRaw === 'number' ? Math.round(minRaw) : null,
      condition: getWeatherDescription(dayCode).label,
      precipitationChance: typeof precipRaw === 'number' ? Math.round(precipRaw) : null,
      weatherCode: dayCode,
      available: true,
    });
  }

  const minDate = dailyTimes[0];
  const maxDate = dailyTimes[dailyTimes.length - 1];
  const forecastWindow = minDate && maxDate ? { minDate, maxDate } : undefined;

  let forecast: DailyForecast[] = [];
  const unavailableDates: string[] = [];
  let forecastNotice: string | undefined;

  if (startDate || endDate) {
    const effectiveStart = startDate || endDate!;
    const effectiveEnd = endDate || startDate!;
    const requestedDates = enumerateDateRange(effectiveStart, effectiveEnd, 16);

    for (const dateStr of requestedDates) {
      const match = dailyByDate.get(dateStr);
      if (match) {
        forecast.push(match);
      } else {
        unavailableDates.push(dateStr);
        const reason =
          minDate && dateStr < minDate
            ? 'Past date outside live forecast window'
            : maxDate
            ? `Beyond Open-Meteo forecast horizon (available through ${maxDate})`
            : 'Forecast unavailable for this date';

        forecast.push({
          date: dateStr,
          dayName: formatDayName(dateStr, todayIso),
          maxTemp: null,
          minTemp: null,
          condition: 'Forecast Unavailable',
          precipitationChance: null,
          weatherCode: -1,
          available: false,
          unavailableReason: reason,
        });
      }
    }

    if (unavailableDates.length > 0) {
      if (unavailableDates.length === requestedDates.length) {
        forecastNotice = maxDate
          ? `Daily forecasts for ${effectiveStart} to ${effectiveEnd} are not yet available. Open-Meteo provides verified forecasts up to ${maxDate} (16-day horizon). Showing current live conditions for ${name || cleanCity}.`
          : `Daily forecasts for ${effectiveStart} to ${effectiveEnd} are currently unavailable from Open-Meteo.`;
      } else {
        forecastNotice = maxDate
          ? `Showing Open-Meteo forecasts for available travel dates (${minDate} to ${maxDate}). Forecasts for ${unavailableDates.length} remaining date(s) are not yet published.`
          : `Forecasts are unavailable for ${unavailableDates.length} selected travel date(s).`;
      }
    }
  } else {
    forecast = dailyTimes.slice(0, 7).map((d) => dailyByDate.get(d)!).filter(Boolean);
  }

  const desc = getWeatherDescription(rawCode);

  const result: WeatherData = {
    city: name || cleanCity,
    country: country || '',
    lat: latitude,
    lng: longitude,
    temp: rawTemp !== null ? Math.round(rawTemp) : null,
    feelsLike: rawFeelsLike,
    condition: desc.label,
    weatherCode: rawCode,
    humidity: rawHumidity,
    windSpeed: rawWind !== null ? Math.round(rawWind) : null,
    uvIndex: rawUv,
    forecast,
    requestedStartDate: startDate,
    requestedEndDate: endDate,
    unavailableDates: unavailableDates.length > 0 ? unavailableDates : undefined,
    forecastNotice,
    forecastWindow,
    source: 'open-meteo',
  };

  weatherCache.set(cacheKey, {
    data: result,
    expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
  });
  return result;
}
