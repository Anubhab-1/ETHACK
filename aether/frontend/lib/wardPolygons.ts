/**
 * Computes density-aware smooth Voronoi boundary cells from municipal ward centroids
 * so both dense urban cores (Kolkata) and broader city zones (Delhi / Mumbai)
 * scale organically without uniform square blocks.
 */

export interface WardCentroid {
  ward_id: number;
  lat: number;
  lon: number;
}

type Pt = [number, number]; // [lat, lon]

function clipHalfPlane(poly: Pt[], a: Pt, b: Pt): Pt[] {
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
  maxRadiusDeg = 0.032
): Array<{ ward: T; polygon: Pt[] }> {
  const valid = wards.filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon));
  const sides = 16;

  return valid.map((ward) => {
    let minD2 = Infinity;
    for (const other of valid) {
      if (other.ward_id === ward.ward_id) continue;
      const dLat = other.lat - ward.lat;
      const dLon = other.lon - ward.lon;
      const d2 = dLat * dLat + dLon * dLon;
      if (d2 > 1e-10 && d2 < minD2) minD2 = d2;
    }

    const nearestDeg = Number.isFinite(minD2) ? Math.sqrt(minD2) : 0.02;
    const localRadius = Math.min(maxRadiusDeg, Math.max(0.008, nearestDeg * 0.78));

    let poly: Pt[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k * 2 * Math.PI) / sides;
      poly.push([
        ward.lat + localRadius * Math.cos(ang),
        ward.lon + localRadius * Math.sin(ang),
      ]);
    }

    const a: Pt = [ward.lat, ward.lon];
    const neighborCutoff2 = (localRadius * 3.2) ** 2;
    for (const other of valid) {
      if (other.ward_id === ward.ward_id) continue;
      const dLat = other.lat - ward.lat;
      const dLon = other.lon - ward.lon;
      if (dLat * dLat + dLon * dLon > neighborCutoff2) continue;
      poly = clipHalfPlane(poly, a, [other.lat, other.lon]);
      if (poly.length < 3) break;
    }

    return { ward, polygon: poly };
  });
}
