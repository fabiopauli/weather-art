const searchForm = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const geoButton = document.getElementById("geo-button");
const statusMessage = document.getElementById("status-message");
const weatherSection = document.getElementById("weather-section");
const artSection = document.getElementById("art-section");
const locationName = document.getElementById("location-name");
const currentIcon = document.getElementById("current-icon");
const currentTemp = document.getElementById("current-temp");
const currentDescription = document.getElementById("current-description");
const feelsLike = document.getElementById("feels-like");
const humidity = document.getElementById("humidity");
const wind = document.getElementById("wind");
const uvIndex = document.getElementById("uv-index");
const forecastGrid = document.getElementById("forecast-grid");
const generateArtButton = document.getElementById("generate-art-button");
const artLoading = document.getElementById("art-loading");
const artFigure = document.getElementById("art-figure");
const artImage = document.getElementById("art-image");
const artCaption = document.getElementById("art-caption");

const weatherCodeMap = [
  { codes: [0], label: "Sunny", icon: "☀" },
  { codes: [1, 2, 3], label: "Cloudy", icon: "⛅" },
  { codes: [45, 48], label: "Foggy", icon: "〰" },
  { codes: [51, 53, 55, 56, 57], label: "Drizzle", icon: "☂" },
  { codes: [61, 63, 65, 66, 67], label: "Rain", icon: "☔" },
  { codes: [71, 73, 75, 77], label: "Snow", icon: "❄" },
  { codes: [80, 81, 82], label: "Rain showers", icon: "☔" },
  { codes: [85, 86], label: "Snow showers", icon: "❄" },
  { codes: [95, 96, 99], label: "Thunderstorm", icon: "⚡" }
];

let currentForecast = null;
let currentUnits = "imperial"; // default to US system
let lastLocation = null; // { lat, lon, label }

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.style.color = isError ? "#5f3a32" : "";
}

function getWeatherMeta(code) {
  const entry = weatherCodeMap.find((item) => item.codes.includes(Number(code)));
  return entry || { label: "Changeable", icon: "◌" };
}

function tempLabel() {
  return currentUnits === "metric" ? "°C" : "°F";
}

function windLabel() {
  return currentUnits === "metric" ? "km/h" : "mph";
}

function formatTemperature(value) {
  return `${Math.round(value)}${tempLabel()}`;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function formatDayLabel(dateString) {
  const parts = dateString.split("-");
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return DAY_NAMES[d.getDay()];
}

function showWeather(data, locationLabel) {
  const currentMeta = getWeatherMeta(data.current.weather_code);
  const forecastDays = data.daily.time.slice(1, 4).map((day, i) => {
    const meta = getWeatherMeta(data.daily.weather_code[i + 1]);
    return `${formatDayLabel(day)}: ${meta.label} ${Math.round(data.daily.temperature_2m_max[i + 1])}°/${Math.round(data.daily.temperature_2m_min[i + 1])}°`;
  });
  currentForecast = {
    city: locationLabel,
    weatherDescription: currentMeta.label.toLowerCase(),
    temperature: `${Math.round(data.current.temperature_2m)}${tempLabel()}`,
    humidity: `${Math.round(data.current.relative_humidity_2m)}%`,
    wind: `${Math.round(data.current.wind_speed_10m)} ${windLabel()}`,
    uv: `${Math.round(data.daily.uv_index_max[0] || 0)}`,
    forecast: forecastDays.join("; ")
  };

  locationName.textContent = locationLabel;
  currentIcon.textContent = currentMeta.icon;
  currentTemp.textContent = formatTemperature(data.current.temperature_2m);
  currentDescription.textContent = currentMeta.label;
  feelsLike.textContent = formatTemperature(data.current.apparent_temperature);
  humidity.textContent = `${Math.round(data.current.relative_humidity_2m)}%`;
  wind.textContent = `${Math.round(data.current.wind_speed_10m)} ${windLabel()}`;
  uvIndex.textContent = Math.round(data.daily.uv_index_max[0] || 0);

  forecastGrid.innerHTML = "";
  data.daily.time.slice(1, 4).forEach((day, index) => {
    const weatherMeta = getWeatherMeta(data.daily.weather_code[index + 1]);
    const article = document.createElement("article");
    article.className = "forecast-day";
    article.innerHTML = `
      <div class="forecast-symbol">${weatherMeta.icon}</div>
      <div>
        <p class="forecast-dayname">${formatDayLabel(day)}</p>
        <p class="forecast-condition">${weatherMeta.label}</p>
      </div>
      <div class="forecast-range">${Math.round(data.daily.temperature_2m_max[index + 1])}° / ${Math.round(data.daily.temperature_2m_min[index + 1])}°</div>
    `;
    forecastGrid.appendChild(article);
  });

  weatherSection.classList.remove("hidden");
  artSection.classList.remove("hidden");
  artFigure.classList.add("hidden");
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  let payload = null;

  try {
    payload = await response.json();
  } catch (_error) {
    payload = { error: "Unexpected server response." };
  }

  if (!response.ok) {
    throw new Error(payload.error || "Request failed.");
  }

  return payload;
}

async function loadWeatherByCoordinates(lat, lon, labelText) {
  lastLocation = { lat, lon, label: labelText };
  setStatus("Fetching forecast...");
  const data = await fetchJson(`/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&units=${currentUnits}`);
  showWeather(data, labelText);
  setStatus("Forecast ready. Generate a weather plate when you want one.");
}

async function searchCity(city) {
  const geocode = await fetchJson(`/api/geocode?city=${encodeURIComponent(city)}`);
  const firstResult = geocode.results && geocode.results[0];

  if (!firstResult) {
    throw new Error("No matching city was found.");
  }

  const labelParts = [firstResult.name, firstResult.admin1, firstResult.country].filter(Boolean);
  await loadWeatherByCoordinates(firstResult.latitude, firstResult.longitude, labelParts.join(", "));
}

async function generateArt() {
  if (!currentForecast) {
    setStatus("Load a forecast before generating art.", true);
    return;
  }

  generateArtButton.disabled = true;
  artLoading.classList.remove("hidden");
  artFigure.classList.add("hidden");
  setStatus("Generating artwork...");

  try {
    const result = await fetchJson("/api/generate-image", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        city: currentForecast.city,
        weather_description: currentForecast.weatherDescription,
        temperature: currentForecast.temperature,
        humidity: currentForecast.humidity,
        wind: currentForecast.wind,
        uv: currentForecast.uv,
        forecast: currentForecast.forecast
      })
    });

    artImage.src = `data:image/png;base64,${result.image}`;
    artCaption.textContent = `${currentForecast.city} in a ${result.style} study${result.cached ? " from cache" : ""}.`;
    artFigure.classList.remove("hidden");
    setStatus("Artwork ready.");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    generateArtButton.disabled = false;
    artLoading.classList.add("hidden");
  }
}

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const city = cityInput.value.trim();
  if (!city) {
    setStatus("Enter a city name first.", true);
    return;
  }

  try {
    await searchCity(city);
  } catch (error) {
    setStatus(error.message, true);
  }
});

geoButton.addEventListener("click", () => {
  if (!navigator.geolocation) {
    setStatus("Geolocation is not available in this browser.", true);
    return;
  }

  setStatus("Locating your forecast...");
  navigator.geolocation.getCurrentPosition(
    async (position) => {
      try {
        await loadWeatherByCoordinates(
          position.coords.latitude,
          position.coords.longitude,
          "Your Location"
        );
      } catch (error) {
        setStatus(error.message, true);
      }
    },
    () => {
      setStatus("Location access was unavailable.", true);
    },
    {
      enableHighAccuracy: true,
      timeout: 10000
    }
  );
});

generateArtButton.addEventListener("click", generateArt);

const unitToggle = document.getElementById("unit-toggle");
if (unitToggle) {
  unitToggle.addEventListener("click", async () => {
    currentUnits = currentUnits === "imperial" ? "metric" : "imperial";
    unitToggle.textContent = currentUnits === "imperial" ? "Switch to °C" : "Switch to °F";
    if (lastLocation) {
      try {
        await loadWeatherByCoordinates(lastLocation.lat, lastLocation.lon, lastLocation.label);
      } catch (error) {
        setStatus(error.message, true);
      }
    }
  });
}
