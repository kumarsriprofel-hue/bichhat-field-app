// Fixed reference values supplied by the research team (see the task brief).
// Do not change these without updating the paper.

/** Bichhat embankment breach, 31 March 2025, Kholpetua River, polder 7/2 (WGS 84). */
export const BICHHAT = { lat: 22.4134311, lon: 89.2151655, date: '2025-03-31', polder: '7/2', river: 'Kholpetua' };

/** MSL = PWD − 0.46 m */
export const PWD_MSL_OFFSET_M = 0.46;

/** Design crest level: 3.81 m MSL (= 4.27 m PWD). */
export const DESIGN_CREST_MSL = 3.81;

/** Water level at gauge SW26 on the day of the Bichhat failure (m MSL). */
export const FAILURE_LEVEL_MSL = 2.61;

/** Maximum water level at gauge SW26, 2022–2025 (m MSL). */
export const SW26_MAX_MSL = 2.86;

/** 1 bigha = 1,338 m² (standard; the local size is confirmed with each respondent). */
export const BIGHA_M2_STANDARD = 1338;

/** Study-area bounding box. */
export const STUDY_BBOX = { south: 21.65, north: 22.7, west: 88.95, east: 89.45 };

export const DEFAULT_GPS_THRESHOLD_M = 10;
export const DUPLICATE_RADIUS_M = 5;
