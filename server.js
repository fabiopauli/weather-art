const express = require("express");
const rateLimit = require("express-rate-limit");
const dotenv = require("dotenv");
const fs = require("fs");
const path = require("path");

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const CACHE_DIR = process.env.CACHE_DIR || "/tmp/weather-art-cache/";
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
const IMAGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_FILES = 200;
const weatherCache = new Map();
const artisticStyles = [
  "woodcut",
  "ink wash",
  "stipple",
  "vintage engraving",
  "lithograph",
  "etching",
  "pen and ink",
  "charcoal sketch"
];

let hasLoggedNvidiaResponse = false;

fs.mkdirSync(CACHE_DIR, { recursive: true });

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const jsonRateLimitHandler = (_req, res) => {
  res.status(429).json({ error: "Too many requests. Please wait a moment." });
};

const locationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: jsonRateLimitHandler
});

const imageIpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: jsonRateLimitHandler
});

const imageGlobalLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: () => "global-image-limit",
  handler: jsonRateLimitHandler
});

function normalizeCacheKey(input) {
  return String(input || "")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9_-]/g, "");
}

function getWeatherCacheKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
}

function weatherCodeToCondition(code) {
  const value = Number(code);
  if (value === 0) return "sunny";
  if (value >= 1 && value <= 3) return "cloudy";
  if (value === 45 || value === 48) return "foggy";
  if (value >= 51 && value <= 57) return "drizzle";
  if (value >= 61 && value <= 67) return "rain";
  if (value >= 71 && value <= 77) return "snow";
  if (value >= 80 && value <= 82) return "rain showers";
  if (value >= 85 && value <= 86) return "snow showers";
  if (value === 95 || value === 96 || value === 99) return "thunderstorm";
  return "changeable";
}

function getCachePath(cacheKey) {
  return path.join(CACHE_DIR, `${cacheKey}.json`);
}

function readImageCache(cacheKey) {
  const filePath = getCachePath(cacheKey);
  if (!fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    const isFresh = Date.now() - Number(parsed.timestamp) < IMAGE_CACHE_TTL_MS;

    if (!isFresh) {
      fs.rmSync(filePath, { force: true });
      return null;
    }

    const now = new Date();
    fs.utimesSync(filePath, now, now);
    return parsed;
  } catch (error) {
    console.error("Failed to read cached image:", error);
    fs.rmSync(filePath, { force: true });
    return null;
  }
}

function pruneImageCache() {
  const files = fs
    .readdirSync(CACHE_DIR)
    .filter((file) => file.endsWith(".json"))
    .map((file) => {
      const fullPath = path.join(CACHE_DIR, file);
      const stats = fs.statSync(fullPath);
      return { fullPath, mtimeMs: stats.mtimeMs };
    })
    .sort((a, b) => a.mtimeMs - b.mtimeMs);

  while (files.length > MAX_CACHE_FILES) {
    const oldest = files.shift();
    if (oldest) {
      fs.rmSync(oldest.fullPath, { force: true });
    }
  }
}

function writeImageCache(cacheKey, entry) {
  fs.writeFileSync(getCachePath(cacheKey), JSON.stringify(entry, null, 2), "utf8");
  pruneImageCache();
}

function extractBase64Image(payload) {
  const candidates = [
    payload?.image,
    payload?.data?.[0]?.b64_json,
    payload?.data?.[0]?.image,
    payload?.artifacts?.[0]?.base64,
    payload?.artifacts?.[0]?.b64_json,
    payload?.images?.[0]?.base64,
    payload?.output?.[0]?.image_base64,
    payload?.result?.image,
    payload?.response?.image
  ];

  return candidates.find((value) => typeof value === "string" && value.length > 100);
}

async function fetchJson(url, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal
    });
    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const error = new Error(`Request failed with status ${response.status}`);
      error.status = response.status;
      error.payload = payload;
      throw error;
    }

    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error("Upstream request timed out.");
      timeoutError.status = 504;
      throw timeoutError;
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

app.get("/api/geocode", locationLimiter, async (req, res) => {
  const city = String(req.query.city || "").trim();
  if (!city) {
    return res.status(400).json({ error: "City is required." });
  }

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=en&format=json`;
    const data = await fetchJson(url);
    res.json(data);
  } catch (error) {
    console.error("Geocode error:", error.payload || error.message);
    res.status(502).json({ error: "Unable to fetch location data right now." });
  }
});

app.get("/api/weather", locationLimiter, async (req, res) => {
  const { lat, lon } = req.query;
  if (!lat || !lon || Number.isNaN(Number(lat)) || Number.isNaN(Number(lon))) {
    return res.status(400).json({ error: "Valid lat and lon are required." });
  }

  const unitsParam = req.query.units === "metric" ? "metric" : "imperial";
  const cacheKey = `${getWeatherCacheKey(lat, lon)}_${unitsParam}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < WEATHER_CACHE_TTL_MS) {
    return res.json(cached.data);
  }

  try {
    const units = req.query.units === "metric" ? "metric" : "imperial";
    const tempUnit = units === "metric" ? "celsius" : "fahrenheit";
    const windUnit = units === "metric" ? "kmh" : "mph";
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max&timezone=auto&forecast_days=4&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}`;
    const data = await fetchJson(url);
    weatherCache.set(cacheKey, { data, timestamp: Date.now() });
    res.json(data);
  } catch (error) {
    console.error("Weather error:", error.payload || error.message);
    res.status(502).json({ error: "Unable to fetch weather data right now." });
  }
});

app.post("/api/generate-image", imageIpLimiter, imageGlobalLimiter, async (req, res) => {
  const { city, weather_description: weatherDescription, temperature, humidity: bodyHumidity, wind: bodyWind, uv: bodyUv, forecast: bodyForecast } = req.body || {};
  const trimmedCity = String(city || "").trim();
  const trimmedDescription = String(weatherDescription || "").trim();
  const trimmedTemperature = String(temperature || "").trim();

  if (!trimmedCity || !trimmedDescription || !trimmedTemperature) {
    return res.status(400).json({ error: "city, weather_description, and temperature are required." });
  }

  if (!process.env.NVIDIA_API_KEY) {
    return res.status(500).json({ error: "Image generation is not configured on the server." });
  }

  const weatherCondition = /^-?\d+$/.test(trimmedDescription)
    ? weatherCodeToCondition(trimmedDescription)
    : trimmedDescription.toLowerCase();
  const cacheKey = normalizeCacheKey(`${trimmedCity}_${weatherCondition}`);
  const cached = readImageCache(cacheKey);

  if (cached) {
    return res.json({
      image: cached.base64,
      style: cached.style,
      cached: true
    });
  }

  const style = artisticStyles[Math.floor(Math.random() * artisticStyles.length)];

  const prompt = `A beautiful ${style} illustration of the ${trimmedCity} skyline and landmarks on a ${trimmedDescription} day, with the number "${trimmedTemperature}" displayed prominently. Moody atmospheric scene, dramatic sky, architectural details, black and white, e-ink kindle aesthetic, museum-quality print, masterful composition`;

  try {
    const payload = await fetchJson("https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev", {
      method: "POST",
      timeoutMs: 45000,
      headers: {
        Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        mode: "base",
        cfg_scale: 3.5,
        width: 768,
        height: 768,
        seed: 0,
        steps: 28
      })
    });

    if (!hasLoggedNvidiaResponse) {
      console.log("First NVIDIA FLUX response payload:", JSON.stringify(payload, null, 2));
      hasLoggedNvidiaResponse = true;
    }

    const base64 = extractBase64Image(payload);
    if (!base64) {
      console.error("Unexpected NVIDIA response shape:", payload);
      return res.status(502).json({ error: "Image provider returned an unexpected response." });
    }

    writeImageCache(cacheKey, {
      base64,
      timestamp: Date.now(),
      style
    });

    res.json({ image: base64, style, cached: false });
  } catch (error) {
    console.error("Image generation error:", error.payload || error.message);
    res.status(502).json({ error: "Unable to generate artwork right now." });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Weather Art server listening on port ${PORT}`);
});
