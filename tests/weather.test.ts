import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import {
  fetchLiveWeather,
  clearWeatherCache,
  getWeatherDescription,
  WeatherServiceError,
} from '../src/services/weatherService.js';

function startMockOpenMeteoServer(handler: http.RequestListener): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('WeatherService fetches real Open-Meteo forecast with rainfall probability, UV index, and date-range matching', async () => {
  clearWeatherCache();

  const { server, baseUrl } = await startMockOpenMeteoServer((req, res) => {
    if (req.url?.startsWith('/geocode')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            {
              name: 'Udaipur',
              country: 'India',
              admin1: 'Rajasthan',
              latitude: 24.5854,
              longitude: 73.7125,
              population: 451100,
            },
          ],
        })
      );
      return;
    }

    if (req.url?.startsWith('/forecast')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          current: {
            temperature_2m: 29.4,
            relative_humidity_2m: 44,
            apparent_temperature: 30.2,
            weather_code: 2,
            wind_speed_10m: 11.5,
          },
          daily: {
            time: ['2026-06-01', '2026-06-02', '2026-06-03'],
            weather_code: [0, 61, 95],
            temperature_2m_max: [34.2, 31.0, 29.6],
            temperature_2m_min: [23.1, 22.4, 21.8],
            precipitation_probability_max: [5, 70, 85],
            uv_index_max: [8.4, 6.2, 4.5],
          },
        })
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  try {
    // 1. Partial overlap with travel dates: 2026-06-02..2026-06-04 (June 4 is outside forecast window)
    const data = await fetchLiveWeather('Udaipur, India', {
      geocodeUrl: `${baseUrl}/geocode`,
      forecastUrl: `${baseUrl}/forecast`,
      startDate: '2026-06-02',
      endDate: '2026-06-04',
    });

    assert.equal(data.source, 'open-meteo');
    assert.equal(data.city, 'Udaipur');
    assert.equal(data.country, 'India');
    assert.equal(data.temp, 29);
    assert.equal(data.feelsLike, 30);
    assert.equal(data.humidity, 44);
    assert.equal(data.windSpeed, 12);
    assert.equal(data.uvIndex, 8.4);
    assert.equal(data.condition, 'Partly Cloudy');

    assert.equal(data.forecast.length, 3);
    assert.equal(data.forecast[0].date, '2026-06-02');
    assert.equal(data.forecast[0].available, true);
    assert.equal(data.forecast[0].maxTemp, 31);
    assert.equal(data.forecast[0].minTemp, 22);
    assert.equal(data.forecast[0].precipitationChance, 70);
    assert.equal(data.forecast[0].condition, 'Rain Showers');
    assert.equal(getWeatherDescription(data.forecast[0].weatherCode).icon, 'CloudRain');

    assert.equal(data.forecast[1].date, '2026-06-03');
    assert.equal(data.forecast[1].precipitationChance, 85);
    assert.equal(getWeatherDescription(data.forecast[1].weatherCode).icon, 'CloudLightning');

    // Unavailable date must NOT fabricate temperatures or rain probability
    assert.equal(data.forecast[2].date, '2026-06-04');
    assert.equal(data.forecast[2].available, false);
    assert.equal(data.forecast[2].maxTemp, null);
    assert.equal(data.forecast[2].minTemp, null);
    assert.equal(data.forecast[2].precipitationChance, null);
    assert.deepEqual(data.unavailableDates, ['2026-06-04']);
    assert.ok(data.forecastNotice?.includes('2026-06-03'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('WeatherService rejects empty destination, invalid dates, unknown city, and API/HTML errors without fake fallbacks', async () => {
  clearWeatherCache();

  await assert.rejects(
    () => fetchLiveWeather('   '),
    (err: any) => err instanceof WeatherServiceError && err.code === 'EMPTY_DESTINATION'
  );

  await assert.rejects(
    () =>
      fetchLiveWeather('Paris', {
        startDate: '2026-07-10',
        endDate: '2026-07-05',
      }),
    (err: any) => err instanceof WeatherServiceError && err.code === 'INVALID_DATES'
  );

  const { server, baseUrl } = await startMockOpenMeteoServer((req, res) => {
    if (req.url?.startsWith('/geocode-empty')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ generationtime_ms: 0.2 }));
      return;
    }
    if (req.url?.startsWith('/geocode-html')) {
      res.writeHead(502, { 'Content-Type': 'text/html' });
      res.end('<html><body>Bad Gateway</body></html>');
      return;
    }
    res.writeHead(500);
    res.end();
  });

  try {
    await assert.rejects(
      () =>
        fetchLiveWeather('Paris', {
          geocodeUrl: `${baseUrl}/geocode-empty`,
        }),
      (err: any) => err instanceof WeatherServiceError && err.code === 'LOCATION_NOT_FOUND'
    );

    await assert.rejects(
      () =>
        fetchLiveWeather('Paris', {
          geocodeUrl: `${baseUrl}/geocode-html`,
        }),
      (err: any) => err instanceof WeatherServiceError && err.code === 'API_ERROR'
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Navbar includes Weather Updates in both desktop navigation and mobile hamburger drawer, and App wires weather view across routes', () => {
  const navbarSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Navbar.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const routeMapSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RouteMap.tsx'),
    'utf8'
  );

  // Desktop nav visible from lg upward and mobile drawer below lg
  assert.ok(navbarSrc.includes('hidden lg:flex'), 'Desktop nav should be visible on lg+ screens');
  assert.ok(navbarSrc.includes('flex lg:hidden'), 'Mobile hamburger toggle should render below lg');

  // Weather Updates appears in both desktop nav and mobile drawer
  const weatherButtonMatches = navbarSrc.match(/handleNavClick\('weather'\)/g) || [];
  assert.equal(
    weatherButtonMatches.length,
    2,
    'Weather Updates must exist in both desktop nav and mobile hamburger drawer'
  );
  const weatherLabelMatches = navbarSrc.match(/<span>Weather Updates<\/span>/g) || [];
  assert.equal(weatherLabelMatches.length, 2);

  // App renders WeatherWidget with active trip destination and dates and passes onOpenWeather to RouteMap
  assert.ok(appSrc.includes("activeTab === 'weather'"));
  assert.ok(appSrc.includes('initialStartDate={'));
  assert.ok(appSrc.includes('initialEndDate={'));
  assert.ok(routeMapSrc.includes('onOpenWeather'));
});
