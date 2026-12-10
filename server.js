const express = require('express');
const cors = require('cors');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const spaceTargets = require('./data/spaceTargets.json');
const earthCandidates = require('./data/earthCandidates.json');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// BASE DE DATOS PERSISTENTE Y SOSTENIBLE (ESCRITURA ATÓMICA + RESPALDO AUTOMÁTICO)
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const DB_BACKUP_FILE = path.join(DATA_DIR, 'database.backup.json');
const DB_TMP_FILE = path.join(DATA_DIR, 'database.tmp.json');

function buildSeedDatabase() {
  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    users: [
      {
        id: 'user-demo-1',
        name: 'Investigador invitado',
        email: 'demo@terratwin.space',
        password: 'demo',
        institution: 'Laboratorio de Exploración Planetaria'
      }
    ],
    discoveries: [
      {
        id: 'db-seed-durango-brena',
        userId: 'user-demo-1',
        name: 'Campo Volcánico La Breña — El Jagüey, Durango',
        country: 'Durango, México · Altitud: 2045 m · Pendiente: 16.4°',
        category: 'custom',
        isCustom: true,
        isWaterBody: false,
        elevation: 2045,
        slopeDegrees: 16.4,
        lat: 24.4167,
        lon: -104.5833,
        geologyType: 'basaltic-volcanic',
        hasCaves: true,
        slopeIndex: 66,
        logisticViability: 89,
        highlights: 'Maares volcánicos y derrames basálticos cuaternarios en Durango con tubos de lava someros y baja humedad atmosférica.',
        logisticNotes: 'Acceso carretero directo a 45 km de Durango capital; ideal para pruebas de rovers y LiDAR subterráneo.',
        climateData: {
          tMin: 4.8,
          tMax: 27.4,
          solar: 6.12,
          precip: 1.18,
          source: 'NASA POWER Satelital (verificado)'
        },
        scores: {
          planetarySimilarity: 76.2,
          logisticViability: 89,
          missionReadinessScore: 80.7
        },
        critique: {
          strongAnalogies: [
            {
              dimension: 'Tipo de roca y suelo',
              matchPct: 100,
              userWeight: 95,
              detail: 'Basalto alcalino y escoria volcánica equivalentes a los domos de Marius Hills.'
            },
            {
              dimension: 'Cuevas y refugios',
              matchPct: 100,
              userWeight: 100,
              detail: 'Conductos volcánicos naturales para validar navegación autónoma sin GNSS.'
            },
            {
              dimension: 'Luz y energía solar',
              matchPct: 95,
              userWeight: 85,
              detail: 'Alta irradiancia anual (6.12 kWh/m²/día) para calibrar arreglos fotovoltaicos.'
            }
          ],
          analogyGaps: [
            {
              dimension: 'Frío extremo',
              matchPct: 19,
              userWeight: 80,
              detail: 'Requiere pruebas complementarias en cámara térmica criogénica.'
            },
            {
              dimension: 'Sequedad del terreno',
              matchPct: 61,
              userWeight: 90,
              detail: 'Temporada estival con lluvias moderadas; programar campañas entre noviembre y mayo.'
            }
          ],
          planetaryLimitations: [
            'Gravedad reducida (1/6 g en Luna / 0.38 g en Marte): altera la mecánica de excavación y tracción.',
            'Vacío ultra-alto o atmósfera tenue de CO₂ no reproducibles a cielo abierto.'
          ],
          validationProtocols: [
            'Mapeo LiDAR 3D autónomo en conductos volcánicos sin señal satelital.',
            'Ensayos de espectrometría mineral y extracción ISRU sobre basalto vesicular.'
          ]
        },
        radarComparison: {
          labels: ['Frío extremo', 'Luz solar', 'Sequedad', 'Relieve', 'Tipo de roca', 'Cuevas'],
          targetValues: [95, 72, 100, 72, 98, 100],
          earthValues: [14, 77, 61, 66, 98, 100]
        },
        savedAt: '14 nov 2026',
        matchedTargetName: 'Tubos de Lava de Marius Hills',
        authorName: 'Investigador invitado',
        authorInstitution: 'Laboratorio de Exploración Planetaria'
      }
    ]
  };
}

function writeDB(data) {
  const payload = {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    users: Array.isArray(data.users) ? data.users : [],
    discoveries: Array.isArray(data.discoveries) ? data.discoveries : []
  };

  if (fs.existsSync(DB_FILE)) {
    try {
      fs.copyFileSync(DB_FILE, DB_BACKUP_FILE);
    } catch {
      // Continuar si el respaldo previo no puede copiarse
    }
  }

  fs.writeFileSync(DB_TMP_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  fs.renameSync(DB_TMP_FILE, DB_FILE);
}

function initDB() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    if (fs.existsSync(DB_BACKUP_FILE)) {
      fs.copyFileSync(DB_BACKUP_FILE, DB_FILE);
      return;
    }
    writeDB(buildSeedDatabase());
  }
}

initDB();

function readDB() {
  try {
    initDB();
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      schemaVersion: parsed.schemaVersion || 2,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      users: Array.isArray(parsed.users) ? parsed.users : [],
      discoveries: Array.isArray(parsed.discoveries) ? parsed.discoveries : []
    };
  } catch {
    if (fs.existsSync(DB_BACKUP_FILE)) {
      try {
        const backupRaw = fs.readFileSync(DB_BACKUP_FILE, 'utf-8');
        const restored = JSON.parse(backupRaw);
        writeDB(restored);
        return restored;
      } catch {
        // Reconstruir semilla si ambos archivos están dañados
      }
    }
    const seed = buildSeedDatabase();
    writeDB(seed);
    return seed;
  }
}

const nasaClimateCache = new Map();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ENLACES DE GOOGLE MAPS Y COORDENADAS DIRECTAS
function parseGoogleMapsOrCoords(rawInput) {
  const text = rawInput.trim();

  const exactPinMatch = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  const atCoordsMatch = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  const queryCoordsMatch = text.match(/[?&](?:q|ll)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i);
  const plainCoordsMatch = text.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);

  const match = exactPinMatch || queryCoordsMatch || atCoordsMatch || plainCoordsMatch;
  if (!match) return null;

  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }

  let extractedName = '';
  const placeMatch = text.match(/\/place\/([^/@]+)/);
  if (placeMatch && placeMatch[1]) {
    try {
      extractedName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      extractedName = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  return { lat, lon, extractedName };
}

// GEOCODIFICACIÓN INVERSA Y BÚSQUEDA MULTI-FUENTE
async function reverseGeocodeCoords(lat, lon) {
  try {
    const response = await axios.get('https://nominatim.openstreetmap.org/reverse', {
      params: {
        format: 'jsonv2',
        lat: lat.toFixed(5),
        lon: lon.toFixed(5),
        'accept-language': 'es'
      },
      headers: {
        'User-Agent': 'TerraTwin-NASA-SpaceApps/3.4 (educational-project)'
      },
      timeout: 4500
    });

    const addr = response.data?.address || {};
    const category = response.data?.category || '';
    const type = response.data?.type || '';
    const specificFeature =
      response.data?.name ||
      addr.natural ||
      addr.volcano ||
      addr.peak ||
      addr.protected_area ||
      addr.desert ||
      '';

    let city =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      addr.county ||
      addr.region ||
      '';

    if (city.toLowerCase().includes('victoria de durango')) {
      city = 'Durango';
    }

    const state = addr.state || '';
    const country = addr.country || '';

    const parts = [specificFeature, city, state, country].filter(
      (p, idx, arr) => p && arr.indexOf(p) === idx
    );

    if (parts.length > 0) {
      return {
        placeName: parts.slice(0, 3).join(', '),
        regionSubtitle: [state, country].filter(Boolean).join(', ') || 'Coordenada satelital',
        osmTag: `${category}:${type}`.toLowerCase()
      };
    }

    return {
      placeName: `Sector (${lat.toFixed(4)}°, ${lon.toFixed(4)}°)`,
      regionSubtitle: 'Coordenada satelital',
      osmTag: ''
    };
  } catch {
    return {
      placeName: `Sector (${lat.toFixed(4)}°, ${lon.toFixed(4)}°)`,
      regionSubtitle: 'Coordenada satelital',
      osmTag: ''
    };
  }
}

// 1. NASA POWER con validación completa de los 4 parámetros y caché por cuadrícula
async function fetchNasaPowerByCoords(lat, lon, cacheKey = null, fallback = null) {
  const effectiveKey = cacheKey || `grid-${lat.toFixed(2)}-${lon.toFixed(2)}`;
  if (nasaClimateCache.has(effectiveKey)) {
    return { ...nasaClimateCache.get(effectiveKey), source: 'NASA POWER (caché)' };
  }

  try {
    const url = 'https://power.larc.nasa.gov/api/temporal/climatology/point';
    const response = await axios.get(url, {
      params: {
        parameters: 'T2M_MIN,T2M_MAX,ALLSKY_SFC_SW_DWN,PRECTOTCORR',
        community: 'RE',
        longitude: Number(lon.toFixed(4)),
        latitude: Number(lat.toFixed(4)),
        format: 'JSON'
      },
      timeout: 5500
    });

    const p = response.data?.properties?.parameter;
    const tMinRaw = p?.T2M_MIN?.ANN;
    const tMaxRaw = p?.T2M_MAX?.ANN;
    const solarRaw = p?.ALLSKY_SFC_SW_DWN?.ANN;
    const precipRaw = p?.PRECTOTCORR?.ANN;

    const isValid = [tMinRaw, tMaxRaw, solarRaw, precipRaw].every(
      (v) => typeof v === 'number' && Number.isFinite(v) && v > -900
    );

    if (!isValid) {
      throw new Error('Parámetros incompletos (-999) en NASA POWER');
    }

    const climateData = {
      tMin: Number(tMinRaw.toFixed(2)),
      tMax: Number(tMaxRaw.toFixed(2)),
      solar: Number(solarRaw.toFixed(2)),
      precip: Number(Math.max(0, precipRaw).toFixed(2))
    };

    nasaClimateCache.set(effectiveKey, climateData);
    return { ...climateData, source: 'NASA POWER Satelital (en vivo)' };
  } catch {
    if (fallback) {
      return { ...fallback, source: 'Base científica local' };
    }
    const absLat = Math.abs(lat);
    return {
      tMin: Number((22 - absLat * 0.65).toFixed(1)),
      tMax: Number((38 - absLat * 0.45).toFixed(1)),
      solar: Number(clamp(6.8 - absLat * 0.05, 2.1, 7.2).toFixed(2)),
      precip: 1.2,
      source: 'Estimación orbital local'
    };
  }
}

// 2. Elevación y pendiente topográfica real mediante gradiente DEM de 5 puntos
async function fetchTerrainMetricsByCoords(lat, lon) {
  const delta = 0.01;
  const lats = [lat, clamp(lat + delta, -89.9, 89.9), clamp(lat - delta, -89.9, 89.9), lat, lat]
    .map((v) => v.toFixed(4))
    .join(',');
  const lons = [lon, lon, lon, clamp(lon + delta, -179.9, 179.9), clamp(lon - delta, -179.9, 179.9)]
    .map((v) => v.toFixed(4))
    .join(',');

  try {
    const res = await axios.get('https://api.open-meteo.com/v1/elevation', {
      params: { latitude: lats, longitude: lons },
      timeout: 4000
    });
    const elevs = res.data?.elevation;
    if (Array.isArray(elevs) && elevs.length === 5 && typeof elevs[0] === 'number') {
      const centerElev = Math.round(elevs[0]);
      const dLatMeters = 2 * delta * 111320;
      const dLonMeters = Math.max(100, 2 * delta * 111320 * Math.cos((lat * Math.PI) / 180));
      const dzDy = (elevs[1] - elevs[2]) / dLatMeters;
      const dzDx = (elevs[3] - elevs[4]) / dLonMeters;
      const slopeRad = Math.atan(Math.sqrt(dzDx * dzDx + dzDy * dzDy));
      const slopeDeg = Number(((slopeRad * 180) / Math.PI).toFixed(1));
      const slopeIndex = clamp(Math.round((slopeDeg / 25) * 100), 2, 98);
      return { elevation: centerElev, slopeIndex, slopeDegrees: slopeDeg };
    }
  } catch {
    // Fallback a Open-Elevation puntual
  }

  try {
    const response = await axios.get('https://api.open-elevation.com/api/v1/lookup', {
      params: { locations: `${lat.toFixed(4)},${lon.toFixed(4)}` },
      timeout: 3500
    });
    const elev = response.data?.results?.[0]?.elevation;
    if (typeof elev === 'number') {
      return { elevation: Math.round(elev), slopeIndex: 48, slopeDegrees: 12.0 };
    }
  } catch {
    // Sin datos DEM disponibles
  }

  return { elevation: null, slopeIndex: 48, slopeDegrees: 12.0 };
}

// Inferencia geológica y espeleológica realista a partir de telemetría, altitud y topografía
function inferSiteGeologyAndCaves(lat, lon, placeText, climate, terrain) {
  const text = (placeText || '').toLowerCase();
  const absLat = Math.abs(lat);
  const elev = typeof terrain.elevation === 'number' ? terrain.elevation : 500;
  const slope = typeof terrain.slopeDegrees === 'number' ? terrain.slopeDegrees : 5;

  const hasCaveKeyword =
    /(cueva|caverna|gruta|tubo|lava|maar|breña|volcán|volcan|cráter|crater|teide|krafla|pinacate|suchiooc|tayos|claraboya|sima)/i.test(
      text
    );

  if (
    absLat >= 62 ||
    climate.tMin <= -12 ||
    /(glaciar|permafrost|ártico|artico|antártida|antartida|mcmurdo|haughton|tundra|nevado|siberia|groenlandia)/i.test(
      text
    )
  ) {
    return {
      geologyType: 'permafrost-regolith',
      hasCaves: hasCaveKeyword
    };
  }

  if (
    /(volcán|volcan|cráter|crater|lava|basalt|breña|pinacate|teide|krafla|lonar|mojave|pómez|pomez|etna|kilauea|mauna|fuego|popocatépetl|pico de orizaba)/i.test(
      text
    )
  ) {
    return {
      geologyType: 'basaltic-volcanic',
      hasCaves: hasCaveKeyword || slope >= 8
    };
  }

  if (
    /(salar|salina|uyuni|atacama|mapimí|mapimi|bolsón|bolson|desierto|duna|cañón|canon|valle|cuenca|laguna|playa|evaporit|yeso|arcilla|ischigualasto|sahara|gobi|sonora|chihuahua)/i.test(
      text
    )
  ) {
    return {
      geologyType: 'sedimentary-evaporite',
      hasCaves: hasCaveKeyword
    };
  }

  if (elev >= 1500 && climate.precip <= 1.8) {
    return {
      geologyType: 'basaltic-volcanic',
      hasCaves: hasCaveKeyword || slope >= 12
    };
  }

  if (climate.precip <= 1.2 && slope < 6) {
    return {
      geologyType: 'sedimentary-evaporite',
      hasCaves: hasCaveKeyword
    };
  }

  if (elev >= 2600 && slope >= 14) {
    return {
      geologyType: 'anorthosite-regolith',
      hasCaves: hasCaveKeyword
    };
  }

  return {
    geologyType: 'sedimentary-evaporite',
    hasCaves: hasCaveKeyword
  };
}

function parseNumericTempRange(tempRangeStr = '') {
  const matches = String(tempRangeStr).match(/([+-]?\d+(?:\.\d+)?)\s*°?C/gi);
  if (!matches || matches.length === 0) return null;
  const nums = matches.map((m) => parseFloat(m));
  if (nums.length >= 2) {
    return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
  }
  return { min: nums[0], max: nums[0] };
}

function parseNumericSolar(solarStr = '') {
  const match = String(solarStr).match(/(\d+(?:\.\d+)?)\s*kWh/i);
  return match ? parseFloat(match[1]) : null;
}

// 3. Perfil físico normalizado unificado (misma escala física para Tierra y Destino Espacial)
function buildUnifiedTargetProfile(target) {
  const tempNums = parseNumericTempRange(target.rawSpecs?.tempRange);
  const solarNum = parseNumericSolar(target.rawSpecs?.solarIrradiance);

  const thermal =
    tempNums !== null
      ? Math.round(clamp(((35 - tempNums.min) / 215) * 100, 0, 100))
      : target.profile.thermal;

  const radiation =
    solarNum !== null
      ? Math.round(clamp(((solarNum - 1.5) / 6.0) * 100, 0, 100))
      : target.profile.radiation;

  return {
    thermal,
    radiation,
    aridity: target.profile.aridity,
    topography: target.profile.topography,
    geology: target.profile.geology,
    subsurface: target.profile.subsurface
  };
}

function buildEarthNormalizedProfile(site, climate, target, unifiedTargetProfile = null) {
  const targetProf = unifiedTargetProfile || buildUnifiedTargetProfile(target);

  // Misma escala física de frío extremo (+35 °C = 0 hasta -180 °C = 100)
  const thermal = clamp(((35 - climate.tMin) / 215) * 100, 0, 100);
  // Misma escala física de irradiancia solar (1.5 a 7.5 kWh/m²/día)
  const radiation = clamp(((climate.solar - 1.5) / 6.0) * 100, 0, 100);
  // Sequedad superficial (0 mm/día = 100, >= 3.0 mm/día = 0)
  const aridity = clamp(((3.0 - Math.min(climate.precip, 3.0)) / 3.0) * 100, 0, 100);
  // Relieve topográfico real (pendiente 0° a 25°)
  const topography = clamp(
    typeof site.slopeDegrees === 'number'
      ? Math.round((site.slopeDegrees / 25) * 100)
      : site.slopeIndex,
    2,
    98
  );

  let geology = 35;
  if (site.geologyType === target.requiredGeology) {
    geology = targetProf.geology;
  } else if (
    (site.geologyType === 'basaltic-volcanic' && target.requiredGeology === 'anorthosite-regolith') ||
    (site.geologyType === 'anorthosite-regolith' && target.requiredGeology === 'basaltic-volcanic')
  ) {
    geology = Math.max(0, targetProf.geology - 22);
  }

  let subsurface = targetProf.subsurface;
  if (target.requiresCaves) {
    subsurface = site.hasCaves ? targetProf.subsurface : 10;
  } else {
    subsurface = site.hasCaves ? Math.min(100, targetProf.subsurface + 20) : targetProf.subsurface;
  }

  return {
    thermal: Math.round(thermal),
    radiation: Math.round(radiation),
    aridity: Math.round(aridity),
    topography: Math.round(topography),
    geology: Math.round(geology),
    subsurface: Math.round(subsurface)
  };
}

function normalizeUserWeights(weights = {}) {
  return {
    thermal: typeof weights.thermal === 'number' ? clamp(weights.thermal, 0, 100) : 80,
    radiation: typeof weights.radiation === 'number' ? clamp(weights.radiation, 0, 100) : 85,
    aridity: typeof weights.aridity === 'number' ? clamp(weights.aridity, 0, 100) : 90,
    topography: typeof weights.topography === 'number' ? clamp(weights.topography, 0, 100) : 70,
    geology: typeof weights.geology === 'number' ? clamp(weights.geology, 0, 100) : 95,
    subsurface: typeof weights.subsurface === 'number' ? clamp(weights.subsurface, 0, 100) : 100
  };
}

function calculateSimilarity(targetProfile, earthProfile, weights) {
  const dimensions = ['thermal', 'radiation', 'aridity', 'topography', 'geology', 'subsurface'];
  const cleanWeights = normalizeUserWeights(weights);
  let weightedMatchSum = 0;
  let totalWeight = 0;

  for (const dim of dimensions) {
    const w = cleanWeights[dim];
    const matchPct = Math.max(0, 100 - Math.abs(targetProfile[dim] - earthProfile[dim]));
    weightedMatchSum += w * matchPct;
    totalWeight += w;
  }

  if (totalWeight === 0) {
    const meanMatch =
      dimensions.reduce(
        (acc, dim) => acc + Math.max(0, 100 - Math.abs(targetProfile[dim] - earthProfile[dim])),
        0
      ) / dimensions.length;
    return Number(clamp(meanMatch, 0, 100).toFixed(1));
  }

  return Number(clamp(weightedMatchSum / totalWeight, 0, 100).toFixed(1));
}

function formatGeologySpanish(geologyType) {
  const map = {
    'basaltic-volcanic': 'Basalto volcánico',
    'anorthosite-regolith': 'Anortosita cristalina',
    'sedimentary-evaporite': 'Sedimentos, arcillas y evaporitas',
    'permafrost-regolith': 'Permafrost y regolito helado'
  };
  return map[geologyType] || geologyType || 'Suelo terrestre';
}

function estimatePressureMbar(elevationMeters) {
  if (typeof elevationMeters !== 'number' || !Number.isFinite(elevationMeters)) {
    return 1013.2;
  }
  const h = clamp(elevationMeters, -400, 9000);
  const p = 1013.25 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
  return Number(p.toFixed(1));
}

// 4. Diagnóstico científico real cruzando las 6 métricas del punto terrestre + barras del usuario
function generateScientificCritique(
  target,
  earthProfile,
  climate,
  site = {},
  planetarySimilarity = null,
  weights = {},
  unifiedTargetProfile = null
) {
  const targetProf = unifiedTargetProfile || buildUnifiedTargetProfile(target);
  const cleanWeights = normalizeUserWeights(weights);
  const totalWeight =
    Object.values(cleanWeights).reduce((acc, v) => acc + v, 0) || 1;

  const siteName = site.name || 'el punto seleccionado';
  const siteGeologyName = formatGeologySpanish(site.geologyType);
  const targetGeologyName = formatGeologySpanish(target.requiredGeology);
  const hasElevation = typeof site.elevation === 'number' && Number.isFinite(site.elevation);
  const hasSlope = typeof site.slopeDegrees === 'number' && Number.isFinite(site.slopeDegrees);

  const earthPressureMbar = estimatePressureMbar(hasElevation ? site.elevation : 0);
  const earthThermalAmplitude = Number((climate.tMax - climate.tMin).toFixed(1));
  const annualPrecipMm = Math.round(climate.precip * 365);

  const targetTempNums = parseNumericTempRange(target.rawSpecs.tempRange);
  const targetSolarNum = parseNumericSolar(target.rawSpecs.solarIrradiance);

  const thermalDeltaText = targetTempNums
    ? ` (diferencia de ${Math.abs(climate.tMin - targetTempNums.min).toFixed(1)} °C en mínima frente a ${targetTempNums.min} °C en ${target.celestialBody})`
    : '';

  const solarDeltaText =
    targetSolarNum !== null
      ? ` (diferencia de ${Math.abs(climate.solar - targetSolarNum).toFixed(2)} kWh/m²/día frente a ${targetSolarNum} kWh/m²/día en ${target.name})`
      : '';

  const earthTerrainSummary =
    hasElevation && hasSlope
      ? `Altitud ${site.elevation} m s.n.m. · Pendiente ${site.slopeDegrees}°`
      : `Índice de relieve ${earthProfile.topography}/100`;

  const dimMeta = [
    {
      key: 'thermal',
      name: 'Frío extremo (Régimen térmico)',
      earthMetric: `${climate.tMin} °C a ${climate.tMax} °C (ΔT ${earthThermalAmplitude} °C)`,
      targetMetric: target.rawSpecs.tempRange,
      strong: `En ${siteName}, las mínimas de ${climate.tMin} °C y amplitud térmica de ${earthThermalAmplitude} °C reproducen estrés térmico relevante frente a ${target.name} (${target.rawSpecs.tempRange}), validando sellos, baterías y lubricantes en frío.`,
      weak: `En ${siteName}, la temperatura oscila entre ${climate.tMin} °C y ${climate.tMax} °C${thermalDeltaText}, lejos del frío extremo real de ${target.name} (${target.rawSpecs.tempRange}); exige cámaras térmicas criogénicas complementarias.`
    },
    {
      key: 'radiation',
      name: 'Luz solar (Irradiancia)',
      earthMetric: `${climate.solar} kWh/m²/día`,
      targetMetric: target.rawSpecs.solarIrradiance,
      strong: `La irradiancia satelital medida en ${siteName} (${climate.solar} kWh/m²/día) coincide con el flujo energético de ${target.name} (${target.rawSpecs.solarIrradiance})${solarDeltaText}, permitiendo calibrar paneles solares y balances de potencia reales.`,
      weak: `La disponibilidad solar en ${siteName} (${climate.solar} kWh/m²/día) diverge del régimen lumínico de ${target.name} (${target.rawSpecs.solarIrradiance})${solarDeltaText}, alterando las pruebas de generación fotovoltaica.`
    },
    {
      key: 'aridity',
      name: 'Sequedad del terreno',
      earthMetric: `${climate.precip} mm/día (~${annualPrecipMm} mm/año)`,
      targetMetric: `0.00 mm/día (Sin lluvia líquida · ${target.celestialBody})`,
      strong: `Con ${climate.precip} mm/día (~${annualPrecipMm} mm/año) en ${siteName}, la aridez conserva el suelo seco, evita interferencias por humedad en espectrómetros y preserva la mecánica granular del regolito.`,
      weak: `La precipitación medida en ${siteName} (${climate.precip} mm/día, ~${annualPrecipMm} mm/año) introduce humedad y erosión hídrica inexistentes en ${target.celestialBody} (0.00 mm/día).`
    },
    {
      key: 'topography',
      name: 'Relieve e inclinación',
      earthMetric: earthTerrainSummary,
      targetMetric: target.rawSpecs.terrain,
      strong: `La topografía real de ${siteName} (${earthTerrainSummary}) reproduce la geometría de pendientes necesaria para ensayar tracción de rovers, estabilidad de aterrizadores y navegación LiDAR/VO comparables a ${target.name} (${target.rawSpecs.terrain}).`,
      weak: `El relieve medido en ${siteName} (${earthTerrainSummary}) difiere de la morfología real de ${target.name} (${target.rawSpecs.terrain}), limitando la validación cinemática de suspensión y ascenso.`
    },
    {
      key: 'geology',
      name: 'Tipo de roca y suelo',
      earthMetric: siteGeologyName,
      targetMetric: targetGeologyName,
      strong: `La litología de ${siteName} (${siteGeologyName}) coincide con la composición de ${target.name} (${targetGeologyName}), ideal para validar taladros rotativos, espectrómetros Raman/LIBS y extracción ISRU.`,
      weak: `El suelo de ${siteName} (${siteGeologyName}) difiere de la roca predominante en ${target.name} (${targetGeologyName}); requiere emplear simulantes de regolito en laboratorio.`
    },
    {
      key: 'subsurface',
      name: 'Cuevas y refugios',
      earthMetric: site.hasCaves ? 'Con cavidades / tubos volcánicos' : 'Superficie abierta sin cuevas',
      targetMetric: target.requiresCaves ? 'Requiere tubos de lava / claraboyas' : 'Operación en superficie abierta',
      strong: target.requiresCaves
        ? `${siteName} posee cavidades o tubos volcánicos reales que permiten ensayar exploración subterránea autónoma sin señal GNSS y blindaje contra radiación como en ${target.name}.`
        : `${siteName} ofrece superficie abierta despejada, coherente con el perfil operativo en superficie de ${target.name}.`,
      weak: target.requiresCaves
        ? `${siteName} carece de cavidades o tubos de lava naturales para simular el descenso y exploración subterránea requeridos en ${target.name}.`
        : `${siteName} presenta sistemas subterráneos que no son necesarios para las operaciones superficiales de ${target.name}.`
    }
  ];

  const dimensionComparisons = dimMeta.map((d) => {
    const earthScore = earthProfile[d.key];
    const targetScore = targetProf[d.key];
    const diff = Math.abs(targetScore - earthScore);
    const matchPct = Math.max(0, 100 - diff);
    const userWeight = cleanWeights[d.key];
    const weightedContribution = Number(((matchPct * userWeight) / totalWeight).toFixed(1));
    const status =
      userWeight === 0
        ? 'excluded'
        : matchPct >= 65
          ? 'strong'
          : matchPct >= 45
            ? 'moderate'
            : 'weak';

    return {
      key: d.key,
      dimension: d.name,
      earthMetric: d.earthMetric,
      targetMetric: d.targetMetric,
      earthScore,
      targetScore,
      matchPct,
      userWeight,
      weightedContribution,
      status,
      detail: matchPct >= 65 ? d.strong : d.weak
    };
  });

  const isWaterBody = Boolean(site.isWaterBody);
  const VALID_THRESHOLD = 65;

  let strongAnalogies = [];
  let analogyGaps = [];

  if (isWaterBody) {
    strongAnalogies = [];
    analogyGaps = [
      {
        dimension: 'Superficie oceánica / Cuerpo de agua',
        matchPct: 0,
        userWeight: 100,
        detail: `La coordenada (${site.lat}°, ${site.lon}°) se ubica sobre agua (elevación ≤ 0 m). No existe suelo continental firme para aterrizadores, excavación ni tracción de rovers.`
      },
      ...dimensionComparisons
        .filter((d) => d.userWeight > 0)
        .sort((a, b) => a.matchPct - b.matchPct)
        .slice(0, 3)
        .map((d) => ({
          dimension: d.dimension,
          matchPct: d.matchPct,
          userWeight: d.userWeight,
          detail: `${d.detail} [Prioridad asignada: ${d.userWeight}%]`
        }))
    ];
  } else {
    const activeDims = dimensionComparisons.filter((d) => d.userWeight > 0);
    const evaluatedPool = activeDims.length > 0 ? activeDims : dimensionComparisons;

    strongAnalogies = evaluatedPool
      .filter((d) => d.matchPct >= VALID_THRESHOLD)
      .sort((a, b) => b.matchPct * b.userWeight - a.matchPct * a.userWeight)
      .map((d) => ({
        dimension: d.dimension,
        matchPct: d.matchPct,
        userWeight: d.userWeight,
        detail: `${d.detail} [Criterio usuario: ${d.userWeight}% · Aporte real: +${d.weightedContribution}%]`
      }));

    analogyGaps = evaluatedPool
      .filter((d) => d.matchPct < VALID_THRESHOLD)
      .sort((a, b) => (100 - b.matchPct) * b.userWeight - (100 - a.matchPct) * a.userWeight)
      .map((d) => ({
        dimension: d.dimension,
        matchPct: d.matchPct,
        userWeight: d.userWeight,
        detail: `${d.detail} [Criterio usuario: ${d.userWeight}% · Aporte real: +${d.weightedContribution}%]`
      }));
  }

  const effectiveScore =
    typeof planetarySimilarity === 'number'
      ? planetarySimilarity
      : calculateSimilarity(targetProf, earthProfile, cleanWeights);

  const activeCount = dimensionComparisons.filter((d) => d.userWeight > 0).length || 6;

  let verdict;
  if (isWaterBody) {
    verdict = {
      status: 'no-viable',
      title: `No funciona como análogo terrestre (${siteName} es cuerpo de agua)`,
      summary: `La coordenada (${site.lat}°, ${site.lon}°) cae sobre océano o agua y no permite validar operaciones terrestres frente a ${target.name}.`
    };
  } else if (effectiveScore >= 75 && strongAnalogies.length >= 2) {
    verdict = {
      status: 'high',
      title: `Funciona como análogo de alta fidelidad (${effectiveScore}% de similitud real)`,
      summary: `${siteName} cumple ${strongAnalogies.length} de ${activeCount} criterios activos frente a ${target.name} (${target.celestialBody}) según tus barras de prioridad.`
    };
  } else if (effectiveScore >= 52 && strongAnalogies.length >= 1) {
    verdict = {
      status: 'moderate',
      title: `Funciona parcialmente como análogo específico (${effectiveScore}% de similitud real)`,
      summary: `${siteName} valida ${strongAnalogies.length} criterio(s) real(es) en campo, pero presenta ${analogyGaps.length} brecha(s) cuantitativa(s) frente a ${target.name}.`
    };
  } else {
    verdict = {
      status: 'low',
      title: `No funciona como análogo principal (${effectiveScore}% de similitud real)`,
      summary:
        strongAnalogies.length === 0
          ? `Ninguno de los ${activeCount} criterios activos de ${siteName} alcanza el umbral mínimo (≥ 65%) frente a ${target.name}.`
          : `${siteName} solo cumple ${strongAnalogies[0].dimension.toLowerCase()} (${strongAnalogies[0].matchPct}%), divergiendo en los criterios prioritarios de ${target.name}.`
    };
  }

  const elevText = hasElevation ? `${site.elevation} m s.n.m.` : 'nivel de referencia';
  const planetaryLimitations =
    target.celestialBody === 'Luna'
      ? [
          `Gravedad terrestre en ${siteName} (9.81 m/s² · 1 g) frente a gravedad lunar en ${target.name} (1.62 m/s² · 1/6 g): altera en un 83.5% el peso efectivo de rovers, el anclaje de taladros y la mecánica del regolito.`,
          `Presión atmosférica en ${siteName} (~${earthPressureMbar} mbar a ${elevText}) frente al vacío ultra-alto de ${target.name} (${target.rawSpecs.atmosphere}): en la Tierra existe convección térmica y resistencia aerodinámica ausentes en la Luna.`,
          `Exposición ambiental: en ${siteName} la atmósfera y magnetosfera filtran rayos cósmicos y viento solar, mientras que en ${target.name} el regolito sufre carga electrostática y radiación UV/ionizante directa.`
        ]
      : [
          `Gravedad terrestre en ${siteName} (9.81 m/s² · 1 g) frente a gravedad marciana en ${target.name} (3.72 m/s² · 0.38 g): modifica en un 62% la tracción en pendientes y la carga estructural de aterrizadores.`,
          `Presión atmosférica en ${siteName} (~${earthPressureMbar} mbar a ${elevText}) frente a la atmósfera tenue de CO₂ en ${target.name} (${target.rawSpecs.atmosphere}): la densidad aérea en ${siteName} es más de 100 veces superior, impidiendo probar paracaídas o rotores marcianos a escala real.`,
          `Química superficial y radiación: ${siteName} carece de los percloratos oxidantes, tormentas de polvo global y flujo UV sin capa de ozono presentes en ${target.name}.`
        ];

  const validationProtocols = isWaterBody
    ? [
        'Reubicar el punto de prospección hacia terreno continental firme con elevación > 0 m antes de ejecutar campañas de campo.'
      ]
    : [
        target.requiresCaves && site.hasCaves
          ? `Exploración subterránea en ${siteName}: despliegue de rovers con tethering y mapeo LiDAR 3D SLAM sin señal GNSS para simular ${target.name}.`
          : `Navegación autónoma en ${siteName} (${earthTerrainSummary}): pruebas de odometría visual (VO) y evasión de obstáculos alineadas con el objetivo de ${target.name}.`,
        `Instrumentación y muestreo sobre ${siteGeologyName} en ${siteName}: calibración de espectrómetros Raman/LIBS y ensayos de perforación/ISRU frente a ${targetGeologyName}.`,
        `Balance energético y térmico: validación de ciclos fotovoltaicos a ${climate.solar} kWh/m²/día y compensación en cámara térmica para cubrir la brecha desde ${climate.tMin} °C hasta ${target.rawSpecs.tempRange}.`
      ];

  return {
    verdict,
    dimensionComparisons,
    strongAnalogies,
    analogyGaps,
    planetaryLimitations,
    validationProtocols
  };
}

// AUTENTICACIÓN DE USUARIOS
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, institution } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Completa tu nombre, correo electrónico y contraseña.' });
  }

  const db = readDB();
  const exists = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
  if (exists) {
    return res.status(400).json({ error: 'Ese correo ya está registrado. Inicia sesión con tu cuenta.' });
  }

  const newUser = {
    id: `user-${Date.now()}`,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password: password.trim(),
    institution: (institution || 'Investigación independiente').trim()
  };

  db.users.push(newUser);
  writeDB(db);

  const { password: _, ...safeUser } = newUser;
  res.json(safeUser);
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresa tu correo y contraseña.' });
  }

  const db = readDB();
  const user = db.users.find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password.trim()
  );

  if (!user) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }

  const { password: _, ...safeUser } = user;
  res.json(safeUser);
});

app.post('/api/auth/demo', (req, res) => {
  const db = readDB();
  let demoUser = db.users.find((u) => u.id === 'user-demo-1');
  if (!demoUser) {
    demoUser = {
      id: 'user-demo-1',
      name: 'Investigador invitado',
      email: 'demo@terratwin.space',
      password: 'demo',
      institution: 'Laboratorio de Exploración Planetaria'
    };
    db.users.push(demoUser);
    writeDB(db);
  }
  const { password: _, ...safeUser } = demoUser;
  res.json(safeUser);
});

// BUSCADOR DE UBICACIONES
function translatePlaceCategory(rawType = '') {
  const t = String(rawType).toLowerCase();
  if (t.includes('volcano') || t.includes('peak') || t.includes('mountain')) return 'Formación volcánica / montaña';
  if (t.includes('desert') || t.includes('natural') || t.includes('park') || t.includes('reserve')) return 'Área natural';
  if (t.includes('city') || t.includes('town') || t.includes('municipality') || t.includes('locality')) return 'Ciudad / Municipio';
  if (t.includes('village') || t.includes('hamlet')) return 'Localidad';
  if (t.includes('university') || t.includes('college') || t.includes('school')) return 'Institución';
  if (t.includes('admin') || t.includes('state') || t.includes('region')) return 'Región / Estado';
  return 'Ubicación geográfica';
}

app.get('/api/geocode', async (req, res) => {
  const q = req.query.q;
  if (!q || typeof q !== 'string' || q.trim().length < 2) {
    return res.status(400).json({ error: 'Escribe al menos 2 letras del lugar que deseas buscar.' });
  }

  const rawQuery = q.trim();

  try {
    const directCoords = parseGoogleMapsOrCoords(rawQuery);
    if (directCoords) {
      const rev = await reverseGeocodeCoords(directCoords.lat, directCoords.lon);
      const label = directCoords.extractedName || rev.placeName;
      return res.json({
        query: rawQuery,
        results: [
          {
            name: label,
            subtitle: rev.regionSubtitle,
            fullName: `${label} (${directCoords.lat.toFixed(4)}°, ${directCoords.lon.toFixed(4)}°)`,
            lat: Number(directCoords.lat.toFixed(5)),
            lon: Number(directCoords.lon.toFixed(5)),
            type: 'Coordenada / Enlace de mapa'
          }
        ]
      });
    }

    const [arcgisRes, openMeteoRes, photonRes] = await Promise.allSettled([
      axios.get('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates', {
        params: {
          SingleLine: rawQuery,
          outFields: 'Match_addr,PlaceName,Region,Country,Type',
          maxLocations: 7,
          langCode: 'ES',
          f: 'json'
        },
        timeout: 4500
      }),
      axios.get('https://geocoding-api.open-meteo.com/v1/search', {
        params: {
          name: rawQuery,
          count: 7,
          language: 'es',
          format: 'json'
        },
        timeout: 4500
      }),
      axios.get('https://photon.komoot.io/api/', {
        params: {
          q: rawQuery,
          limit: 6
        },
        timeout: 4500
      })
    ]);

    const candidates = [];

    const addCandidate = (name, subtitle, lat, lon, rawType) => {
      if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
        return;
      }
      const cleanLat = Number(lat.toFixed(5));
      const cleanLon = Number(lon.toFixed(5));
      const isDuplicate = candidates.some(
        (c) => Math.abs(c.lat - cleanLat) < 0.02 && Math.abs(c.lon - cleanLon) < 0.02
      );
      if (isDuplicate) return;

      const cleanName = (name || rawQuery).trim();
      const cleanSub = (subtitle || '').trim();
      const fullName = cleanSub && !cleanName.includes(cleanSub)
        ? `${cleanName}, ${cleanSub}`
        : cleanName;

      candidates.push({
        name: cleanName,
        subtitle: cleanSub || 'Coordenada global',
        fullName,
        lat: cleanLat,
        lon: cleanLon,
        type: translatePlaceCategory(rawType)
      });
    };

    if (arcgisRes.status === 'fulfilled' && Array.isArray(arcgisRes.value.data?.candidates)) {
      for (const item of arcgisRes.value.data.candidates) {
        const attr = item.attributes || {};
        const loc = item.location || {};
        const placeName = attr.PlaceName || (attr.Match_addr ? attr.Match_addr.split(',')[0] : rawQuery);
        const subParts = [attr.Region, attr.Country].filter(
          (v, i, arr) => v && v !== placeName && arr.indexOf(v) === i
        );
        addCandidate(placeName, subParts.join(', '), loc.y, loc.x, attr.Type);
      }
    }

    if (openMeteoRes.status === 'fulfilled' && Array.isArray(openMeteoRes.value.data?.results)) {
      for (const item of openMeteoRes.value.data.results) {
        const subParts = [item.admin1, item.country].filter(
          (v, i, arr) => v && v !== item.name && arr.indexOf(v) === i
        );
        addCandidate(item.name, subParts.join(', '), item.latitude, item.longitude, item.feature_code);
      }
    }

    if (photonRes.status === 'fulfilled' && Array.isArray(photonRes.value.data?.features)) {
      for (const feat of photonRes.value.data.features) {
        const props = feat.properties || {};
        const coords = feat.geometry?.coordinates || [];
        if (coords.length < 2) continue;
        const primary = props.name || props.city || props.state || rawQuery;
        const subParts = [props.city !== primary ? props.city : '', props.state, props.country].filter(
          (v, i, arr) => v && v !== primary && arr.indexOf(v) === i
        );
        addCandidate(primary, subParts.join(', '), Number(coords[1]), Number(coords[0]), props.osm_value);
      }
    }

    res.json({
      query: rawQuery,
      results: candidates.slice(0, 8)
    });
  } catch (err) {
    console.error('Error en /api/geocode:', err.message);
    res.status(500).json({ error: 'No se pudo consultar el servicio de ubicaciones.' });
  }
});

// SIMULACIÓN Y PROSPECCIÓN NASA
app.get('/api/health', (req, res) => {
  const db = readDB();
  res.json({
    status: 'OK',
    schemaVersion: db.schemaVersion,
    updatedAt: db.updatedAt,
    databaseFile: DB_FILE,
    backupFile: DB_BACKUP_FILE,
    targetsCount: spaceTargets.length,
    catalogCount: earthCandidates.length,
    usersCount: db.users.length,
    discoveriesCount: db.discoveries.length
  });
});

app.get('/api/targets', (req, res) => {
  res.json(spaceTargets);
});

app.post('/api/match', async (req, res) => {
  try {
    const { targetId, weights = {} } = req.body;
    const target = spaceTargets.find((t) => t.id === targetId) || spaceTargets[0];
    const unifiedTargetProfile = buildUnifiedTargetProfile(target);

    const evaluatedSites = await Promise.all(
      earthCandidates.map(async (site) => {
        const climate = await fetchNasaPowerByCoords(site.lat, site.lon, site.id, site.fallbackClimate);
        const estimatedSlopeDeg = Number(((site.slopeIndex / 100) * 25).toFixed(1));
        const enrichedSite = {
          ...site,
          slopeDegrees: estimatedSlopeDeg
        };
        const earthProfile = buildEarthNormalizedProfile(
          enrichedSite,
          climate,
          target,
          unifiedTargetProfile
        );
        const planetarySimilarity = calculateSimilarity(unifiedTargetProfile, earthProfile, weights);

        const missionReadinessScore = Number(
          (planetarySimilarity * 0.65 + site.logisticViability * 0.35).toFixed(1)
        );

        return {
          id: site.id,
          name: site.name,
          country: site.country,
          category: site.category || 'understudied',
          isCustom: false,
          slopeDegrees: estimatedSlopeDeg,
          lat: site.lat,
          lon: site.lon,
          geologyType: site.geologyType,
          hasCaves: site.hasCaves,
          highlights: site.highlights,
          logisticNotes: site.logisticNotes,
          climateData: climate,
          scores: {
            planetarySimilarity,
            logisticViability: site.logisticViability,
            missionReadinessScore
          },
          critique: generateScientificCritique(
            target,
            earthProfile,
            climate,
            enrichedSite,
            planetarySimilarity,
            weights,
            unifiedTargetProfile
          ),
          radarComparison: {
            labels: ['Frío extremo', 'Luz solar', 'Sequedad', 'Relieve', 'Tipo de roca', 'Cuevas'],
            targetValues: [
              unifiedTargetProfile.thermal,
              unifiedTargetProfile.radiation,
              unifiedTargetProfile.aridity,
              unifiedTargetProfile.topography,
              unifiedTargetProfile.geology,
              unifiedTargetProfile.subsurface
            ],
            earthValues: [
              earthProfile.thermal,
              earthProfile.radiation,
              earthProfile.aridity,
              earthProfile.topography,
              earthProfile.geology,
              earthProfile.subsurface
            ]
          }
        };
      })
    );

    evaluatedSites.sort((a, b) => b.scores.planetarySimilarity - a.scores.planetarySimilarity);

    res.json({
      target,
      totalAnalyzed: evaluatedSites.length,
      results: evaluatedSites
    });
  } catch (error) {
    console.error('Error en /api/match:', error);
    res.status(500).json({ error: 'Error al procesar el análisis' });
  }
});

app.post('/api/prospect', async (req, res) => {
  try {
    const {
      lat,
      lon,
      targetId,
      weights = {},
      geologyType = '',
      hasCaves = false,
      manualGeology = false,
      preferredName = ''
    } = req.body;

    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return res.status(400).json({ error: 'Coordenadas inválidas' });
    }

    const target = spaceTargets.find((t) => t.id === targetId) || spaceTargets[0];
    const unifiedTargetProfile = buildUnifiedTargetProfile(target);

    const [climate, terrain, geoInfo] = await Promise.all([
      fetchNasaPowerByCoords(lat, lon),
      fetchTerrainMetricsByCoords(lat, lon),
      reverseGeocodeCoords(lat, lon)
    ]);

    const finalPlaceName =
      typeof preferredName === 'string' && preferredName.trim().length > 0
        ? preferredName.trim()
        : geoInfo.placeName;

    const isWaterBody =
      terrain.elevation !== null &&
      terrain.elevation <= 0 &&
      geoInfo.regionSubtitle === 'Coordenada satelital';

    const inferred = inferSiteGeologyAndCaves(
      lat,
      lon,
      `${finalPlaceName} ${geoInfo.regionSubtitle} ${geoInfo.osmTag || ''}`,
      climate,
      terrain
    );

    const effectiveGeology =
      manualGeology && geologyType ? geologyType : inferred.geologyType;
    const effectiveHasCaves = manualGeology ? Boolean(hasCaves) : inferred.hasCaves;

    const customSite = {
      id: `custom-${lat.toFixed(4)}-${lon.toFixed(4)}`,
      name: finalPlaceName,
      country: isWaterBody
        ? 'Zona oceánica / Cuerpo de agua · No apto para aterrizaje terrestre'
        : terrain.elevation !== null
          ? `${geoInfo.regionSubtitle} · Altitud: ${terrain.elevation} m · Pendiente: ${terrain.slopeDegrees}°`
          : geoInfo.regionSubtitle,
      category: 'custom',
      isCustom: true,
      isWaterBody,
      elevation: terrain.elevation,
      slopeDegrees: terrain.slopeDegrees,
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
      geologyType: effectiveGeology,
      hasCaves: effectiveHasCaves,
      slopeIndex: terrain.slopeIndex,
      logisticViability: isWaterBody ? 5 : Math.abs(lat) > 65 ? 30 : 84
    };

    const earthProfile = buildEarthNormalizedProfile(
      customSite,
      climate,
      target,
      unifiedTargetProfile
    );
    const planetarySimilarity = calculateSimilarity(unifiedTargetProfile, earthProfile, weights);
    const missionReadinessScore = Number(
      (planetarySimilarity * 0.65 + customSite.logisticViability * 0.35).toFixed(1)
    );

    res.json({
      ...customSite,
      highlights: isWaterBody
        ? `Coordenada detectada sobre océano o cuerpo de agua (${lat.toFixed(4)}°, ${lon.toFixed(4)}°). No apta para operaciones terrestres.`
        : `Ubicación exacta en ${finalPlaceName} (${lat.toFixed(4)}°, ${lon.toFixed(
            4
          )}°). Altitud: ${terrain.elevation !== null ? terrain.elevation + ' m s.n.m.' : 'no disponible'} · Pendiente: ${terrain.slopeDegrees}° · Clima NASA POWER: ${climate.tMin} °C a ${climate.tMax} °C, ${climate.solar} kWh/m²/día.`,
      logisticNotes: isWaterBody
        ? 'Requiere selección de terreno continental firme para desplegar rovers o módulos de aterrizaje.'
        : Math.abs(lat) > 65
          ? 'Zona polar remota: requiere logística especializada.'
          : `Acceso continental a ${terrain.elevation !== null ? terrain.elevation + ' m s.n.m.' : 'altitud moderada'} con pendiente media de ${terrain.slopeDegrees}° para despliegue de instrumentos.`,
      climateData: climate,
      scores: {
        planetarySimilarity,
        logisticViability: customSite.logisticViability,
        missionReadinessScore
      },
      critique: generateScientificCritique(
        target,
        earthProfile,
        climate,
        customSite,
        planetarySimilarity,
        weights,
        unifiedTargetProfile
      ),
      radarComparison: {
        labels: ['Frío extremo', 'Luz solar', 'Sequedad', 'Relieve', 'Tipo de roca', 'Cuevas'],
        targetValues: [
          unifiedTargetProfile.thermal,
          unifiedTargetProfile.radiation,
          unifiedTargetProfile.aridity,
          unifiedTargetProfile.topography,
          unifiedTargetProfile.geology,
          unifiedTargetProfile.subsurface
        ],
        earthValues: [
          earthProfile.thermal,
          earthProfile.radiation,
          earthProfile.aridity,
          earthProfile.topography,
          earthProfile.geology,
          earthProfile.subsurface
        ]
      }
    });
  } catch (error) {
    console.error('Error en /api/prospect:', error);
    res.status(500).json({ error: 'Error al explorar la coordenada' });
  }
});

// BASE DE DATOS PERSONALIZADA Y SOSTENIBLE POR USUARIO
app.get('/api/discoveries', (req, res) => {
  const { userId } = req.query;
  const db = readDB();

  if (userId) {
    const userRecords = db.discoveries.filter(
      (item) => item.userId === userId || (!item.userId && userId === 'user-demo-1')
    );
    return res.json(userRecords);
  }

  res.json(db.discoveries);
});

app.get('/api/discoveries/export', (req, res) => {
  const { userId } = req.query;
  const db = readDB();
  const records = userId
    ? db.discoveries.filter((item) => item.userId === userId || (!item.userId && userId === 'user-demo-1'))
    : db.discoveries;

  res.json({
    platform: 'TERRA-TWIN Planetary Analog Database',
    exportedAt: new Date().toISOString(),
    totalRecords: records.length,
    discoveries: records
  });
});

app.post('/api/discoveries', (req, res) => {
  const { site, targetName, customName, notes, user } = req.body;
  if (!site) return res.status(400).json({ error: 'Faltan datos del sitio' });

  const db = readDB();
  const ownerId = user?.id || 'user-demo-1';
  const finalName = (customName && customName.trim()) || site.name;
  const finalTargetName = targetName || 'Misión espacial';

  const existingIndex = db.discoveries.findIndex(
    (item) =>
      item.userId === ownerId &&
      Math.abs(Number(item.lat) - Number(site.lat)) < 0.001 &&
      Math.abs(Number(item.lon) - Number(site.lon)) < 0.001 &&
      item.matchedTargetName === finalTargetName
  );

  const recordPayload = {
    ...site,
    id: existingIndex >= 0 ? db.discoveries[existingIndex].id : `db-${Date.now()}`,
    userId: ownerId,
    name: finalName,
    highlights: (notes && notes.trim()) || site.highlights,
    savedAt: new Date().toLocaleDateString('es-MX', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }),
    matchedTargetName: finalTargetName,
    authorName: user?.name || 'Investigador invitado',
    authorInstitution: user?.institution || 'Terra-Twin Lab'
  };

  if (existingIndex >= 0) {
    db.discoveries[existingIndex] = recordPayload;
  } else {
    db.discoveries.unshift(recordPayload);
  }

  writeDB(db);
  res.json(recordPayload);
});

app.delete('/api/discoveries/:id', (req, res) => {
  const db = readDB();
  const { userId } = req.query;
  db.discoveries = db.discoveries.filter(
    (item) => !(item.id === req.params.id && (!userId || item.userId === userId))
  );
  writeDB(db);
  res.json({ deleted: true });
});

app.listen(PORT, () => {
  console.log(`Servidor Terra-Twin activo en http://localhost:${PORT}`);
  console.log(`Base de datos persistente: ${DB_FILE}`);
  console.log(`Respaldo automático: ${DB_BACKUP_FILE}`);
});