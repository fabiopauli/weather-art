# Weather Art

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/template/weather-art)

AI-generated artistic weather forecasts in a vintage e-ink aesthetic. Inspired by [Ethan Mollick's TRMNL display](https://x.com/emollick) — weather data reinterpreted as black-and-white illustrations using rotating artistic styles.

![Weather Art preview](https://img.shields.io/badge/style-kindle%20%2F%20e--ink-black?style=flat-square)

## Features

- **AI-generated weather illustrations** via NVIDIA FLUX.1-dev — each request picks a random artistic style (woodcut, ink wash, stipple, etching, lithograph, charcoal sketch, etc.)
- **Live weather data** from Open-Meteo (free, no API key needed)
- **City search + browser geolocation**
- **Imperial / Metric toggle** (defaults to °F)
- **E-ink aesthetic** — paper textures, grayscale palette, Playfair Display typography
- **Image caching** — same city + weather condition serves cached art (6h TTL)
- **Rate limiting** — per-IP and global caps to protect API budget
- **Railway-ready** — Dockerfile included, deploys in one click

## Quick Start

```bash
git clone https://github.com/fabiopauli/weather-art.git
cd weather-art
cp .env.example .env   # add your NVIDIA API key
npm install
npm start              # http://localhost:3000
```

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NVIDIA_API_KEY` | Yes | — | API key from [NVIDIA NIM](https://build.nvidia.com/) |
| `PORT` | No | `3000` | Server port (Railway sets this automatically) |
| `CACHE_DIR` | No | `/tmp/weather-art-cache` | Filesystem path for image cache |

## Deploy to Railway

1. Fork this repo
2. Connect it to [Railway](https://railway.app)
3. Add `NVIDIA_API_KEY` as an environment variable
4. Deploy — Railway auto-detects the Dockerfile

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/template/weather-art)

## Tech Stack

- **Runtime**: Node.js 18+
- **Server**: Express
- **Weather**: [Open-Meteo API](https://open-meteo.com/) (free, no key)
- **Image generation**: [NVIDIA FLUX.1-dev](https://build.nvidia.com/black-forest-labs/flux.1-dev)
- **Frontend**: Vanilla HTML/CSS/JS
- **Dependencies**: express, express-rate-limit, dotenv (3 total)

## Architecture

```
Browser  -->  Express server  -->  Open-Meteo (weather + geocoding)
                              -->  NVIDIA FLUX API (image generation)
                              -->  Filesystem cache (images)
```

All API keys stay server-side. The frontend only talks to the Express backend.

## Artistic Styles

Each image generation randomly selects from: woodcut, ink wash, stipple, vintage engraving, lithograph, etching, pen and ink, charcoal sketch.

## Cost Protection

- **Image cache**: Normalized by city + weather condition (not exact temp), 6-hour TTL, max 200 files with LRU eviction
- **Weather cache**: In-memory, 30-minute TTL per location
- **Rate limits**: 10 image requests/min per IP, 60/hour globally

## License

MIT
