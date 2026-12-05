/**
 * Computes clipped Voronoi boundary polygons from municipal ward centroids
 * so each ward renders as a continuous GIS choropleth polygon without external
 * shapefile dependencies.
 */

export interface WardCentroid {
  ward_id: number;
  lat: number;
  lon: number;
}

type Pt = [number, number]; // [lat, lon]

function clipHalfPlane(poly: Pt[], a: Pt, b: Pt): Pt[] {
  // Keep points p closer to `a` than `b` (or on bisector)
  // Using dot((p - mid), (b - a)) <= 0
  if (poly.length === 0) return [];
  const mx = (a[0] + b[0]) * 0.5;
  const my = (a[1] + b[1]) * 0.5;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];

  const inside = (p: Pt) => (p[0] - mx) * dx + (p[1] - my) * dy <= 1e-12;
  const intersect = (p1: Pt, p2: Pt): Pt => {
    const f1 = (p1[0] - mx) * dx + (p1[1] - my) * dy;
    const f2 = (p2[0] - mx) * dx + (p2[1] - my) * dy;
    const denom = f1 - f2;
    if (Math.abs(denom) < 1e-12) return p1;
    const t = f1 / denom;
    return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
  };

  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = inside(cur);
    const prevIn = inside(prev);
    if (curIn) {
      if (!prevIn) out.push(intersect(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersect(prev, cur));
    }
  }
  return out;
}

export function buildWardPolygons<T extends WardCentroid>(
  wards: T[],
  maxRadiusDeg = 0.018
): Array<{ ward: T; polygon: Pt[] }> {
  const valid = wards.filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon));
  const sides = 8; // Octagonal local cap keeps outer boundary wards clean

  return valid.map((ward) => {
    let poly: Pt[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k * 2 * Math.PI) / sides;
      poly.push([
        ward.lat + maxRadiusDeg * Math.cos(ang),
        ward.lon + maxRadiusDeg * Math.sin(ang),
      ]);
    }

    const a: Pt = [ward.lat, ward.lon];
    for (const other of valid) {
      if (other.ward_id === ward.ward_id) continue;
      const dLat = other.lat - ward.lat;
      const dLon = other.lon - ward.lon;
      if (dLat * dLat + dLon * dLon > (maxRadiusDeg * 3) ** 2) continue;
      poly = clipHalfPlane(poly, a, [other.lat, other.lon]);
      if (poly.length < 3) break;
    }

    return { ward, polygon: poly };
  });
}
