<div align="center">

<img src="assets/banner.svg" alt="City Dashboard — Maps, Wikipedia Insights & Live FX" width="100%" />

<br /><br />

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-0F172A?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![Leaflet](https://img.shields.io/badge/Map-Leaflet%20%2B%20OSM-199900?style=flat-square&logo=leaflet&logoColor=white)](https://leafletjs.com/)
[![Tests](https://img.shields.io/badge/Tests-7%20node%3Atest-2563EB?style=flat-square)](tests/server.test.js)
[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8?style=flat-square)](LICENSE)

**Interactive full-stack City Dashboard combining global geocoding, Leaflet maps, Wikipedia city briefs, and dynamic country currency exchange rates via an Express REST proxy.**  
Works **out of the box with zero API keys** (OpenStreetMap Nominatim + Leaflet) and seamlessly upgrades to **2GIS Catalog API** when `DGIS_API_KEY` is configured.

[Quick Start](#quick-start) · [Dashboard Previews](#dashboard-previews) · [Architecture](#architecture) · [API Reference](#api-reference) · [Testing](#testing)

</div>

---

<p align="center">
  <img src="assets/showcase.jpg" alt="City Dashboard Showcase — Tokyo, Dynamic FX Cards, and REST API" width="100%" />
</p>

## Key Highlights

- **Zero-Config Global Geocoding:** Works immediately after `npm start` via OpenStreetMap Nominatim (returning coordinates + ISO `countryCode`). Optionally uses **2GIS Catalog API 3.0** when `DGIS_API_KEY` is set in `.env`, with automatic fallback.
- **Dynamic Country Currency & Live FX:** Resolves the searched city's real `countryCode` → fetches its official currency via **REST Countries** → computes live `USD`, `EUR`, and cross-currency rates via **open.er-api.com** for *any* country (`KZT`, `JPY`, `GBP`, `EUR`, `USD`, etc.).
- **Resilient Parallel Loading:** Facts (`Wikipedia REST v1`) and Currency load in parallel via `Promise.allSettled` — if a small city lacks an English Wikipedia article, the map and currency rates still render cleanly.
- **Safe Vanilla Frontend:** Interactive Leaflet map, quick-try city chips, XSS-safe DOM rendering (`textContent` / `createElement`), and responsive dark-mode layout.
- **Deterministic Test Suite:** 7 unit and Express HTTP integration tests using Node's native `node:test` with injected mock `fetch` (`npm test`, 0 vulnerabilities).

---

## Dashboard Previews

<table>
  <tr>
    <td width="50%">
      <img src="assets/screens/tokyo-dashboard.jpg" alt="City Dashboard — Tokyo, Japan" width="100%" />
      <p align="center"><strong>Tokyo, Japan (<code>JP · JPY</code>)</strong><br />Nominatim geocoding, Wikipedia summary, live JPY exchange rates &amp; Leaflet pin.</p>
    </td>
    <td width="50%">
      <img src="assets/screens/almaty-dashboard.jpg" alt="City Dashboard — Almaty, Kazakhstan" width="100%" />
      <p align="center"><strong>Almaty, Kazakhstan (<code>KZ · KZT</code>)</strong><br />2GIS / Nominatim geocoding with dynamic tenge FX breakdown and coordinate badge.</p>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
    UI["Browser UI (Leaflet + app.js)"] -->|"GET /api/city?city=..."| City["Express /api/city"]
    City -->|"If DGIS_API_KEY set"| DGIS["2GIS Catalog API 3.0"]
    City -->|"Default / Fallback"| OSM["OpenStreetMap Nominatim"]
    UI -->|"Promise.allSettled → /api/facts"| Facts["Express /api/facts"]
    Facts --> Wiki["Wikipedia REST v1"]
    UI -->|"Promise.allSettled → /api/currency"| Cur["Express /api/currency"]
    Cur --> RC["REST Countries v3.1"]
    Cur --> FX["open.er-api.com (USD Base)"]
```

---

## API Reference

| Method | Endpoint | Query Params | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | — | Health check and active geocoder mode (`nominatim` or `2gis+nominatim`) |
| `GET` | `/api/city` | `city` (required, ≤120 chars) | Resolves coordinates (`lat`, `lon`), `fullName`, `country`, and 2-letter `countryCode` |
| `GET` | `/api/facts` | `city` (required) | Fetches Wikipedia `title`, `description`, `extract`, `thumbnail`, and `wikipediaUrl` |
| `GET` | `/api/currency` | `countryCode` (required, 2-letter ISO) | Resolves country currency metadata and live rates (`perUSD`, `perEUR`, `toUSD`, `toEUR`, `toKZT`) |

### Example Requests

```bash
# 1) Geocode any city
curl "http://localhost:3000/api/city?city=Tokyo"

# 2) Fetch Wikipedia summary
curl "http://localhost:3000/api/facts?city=Tokyo"

# 3) Fetch country currency & live FX rates
curl "http://localhost:3000/api/currency?countryCode=JP"
```

---

## Quick Start

### Prerequisites
- **Node.js 18+** (uses native `fetch`, `AbortSignal.timeout`, and `node:test`)

### Run Locally

```bash
git clone https://github.com/Alizhan-T/city-dashboard.git
cd city-dashboard
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Optional 2GIS Configuration

Copy `.env.example` to `.env` if you want to prioritize 2GIS geocoding:

```bash
cp .env.example .env
# Edit .env and set DGIS_API_KEY=your_key_here
```

---

## Testing

Run the unit and HTTP integration test suite (uses mocked upstream responses for fast, deterministic offline execution):

```bash
npm test
```

Covers **7 automated tests** across 2 suites:
- **Helper unit tests (2):** ISO country code normalization and dynamic FX calculation across arbitrary currencies.
- **HTTP integration tests (5):** `GET /`, `GET /health`, `GET /api/city` (Nominatim, 2GIS + reverse enrichment, fallback on 500, 400/404 validation), `GET /api/facts`, and `GET /api/currency`.

---

## Project Structure

```text
city-dashboard/
├── server.js               # Express server, 2GIS + Nominatim geocoder, Wikipedia & FX proxy
├── public/
│   ├── index.html          # Responsive dashboard shell + Leaflet map
│   ├── app.js              # Parallel API fetching, XSS-safe DOM rendering & map controls
│   └── styles.css          # Dark-mode 12-column CSS grid & glass cards
├── tests/
│   └── server.test.js      # 7 unit & HTTP integration tests (node:test)
├── assets/
│   ├── banner.svg          # Repository hero banner
│   ├── showcase.jpg        # Multi-panel dashboard & API showcase
│   └── screens/            # Standalone Tokyo & Almaty dashboard previews
├── .env.example            # Optional PORT & DGIS_API_KEY configuration
├── package.json
└── LICENSE
```

---

## License & Author

Released under the [MIT License](LICENSE).  
Built by **[Alizhan Toleukhan](https://alizhan-t.github.io/)** ([`@Alizhan-T`](https://github.com/Alizhan-T)).
