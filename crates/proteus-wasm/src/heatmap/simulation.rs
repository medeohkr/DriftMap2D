//! simulation.rs bins engine particles directly into reusable heatmap storage

mod split;

use super::{contours, EulerianGrid, OCCUPIED_THRESHOLD_FACTOR};
use proteus_core::{basemodel::Particles, tracers::TracerKind};
use split::{Lattice, Sample, MIN_SPLIT_CELLS};
use std::collections::HashSet;

pub(crate) trait HeatmapParticles {
    fn len(&self) -> usize;
    fn active(&self, i: usize) -> bool;
    fn position(&self, i: usize) -> [f32; 2];
    fn mass(&self, i: usize) -> f32;
    fn probability(&self) -> bool;
}

impl HeatmapParticles for Particles {
    fn len(&self) -> usize {
        self.len
    }
    fn active(&self, i: usize) -> bool {
        !self.stranded[i]
    }
    fn position(&self, i: usize) -> [f32; 2] {
        [self.lons[i], self.lats[i]]
    }
    fn mass(&self, i: usize) -> f32 {
        match &self.tracer {
            TracerKind::Generic(tracer) => tracer.data.mass_per_particle,
            TracerKind::Oil(tracer) => tracer.data.total_mass[i],
            TracerKind::Leeway(_) => 1.0,
        }
    }
    fn probability(&self) -> bool {
        matches!(&self.tracer, TracerKind::Leeway(_))
    }
}

pub(super) struct WeightedParticles<'a> {
    pub positions: &'a [f32],
    pub masses: &'a [f32],
    pub probability: bool,
}

impl HeatmapParticles for WeightedParticles<'_> {
    fn len(&self) -> usize {
        self.masses.len()
    }
    fn active(&self, _i: usize) -> bool {
        true
    }
    fn position(&self, i: usize) -> [f32; 2] {
        [self.positions[2 * i], self.positions[2 * i + 1]]
    }
    fn mass(&self, i: usize) -> f32 {
        self.masses[i]
    }
    fn probability(&self) -> bool {
        self.probability
    }
}

pub(crate) struct SimulationHeatmap {
    grid: EulerianGrid,
    regions: Vec<EulerianGrid>,
}

impl Default for SimulationHeatmap {
    fn default() -> Self {
        Self {
            grid: EulerianGrid::new(0.0, 0.0, 0.0, 0.0, 1.0),
            regions: Vec::new(),
        }
    }
}

impl SimulationHeatmap {
    fn rebuild(
        &mut self,
        particles: &impl HeatmapParticles,
        cell_size: f64,
        smoothing: f64,
        allow_split: bool,
    ) {
        // use the same float32 bounds and double-precision longitude shift as the previous bridge
        let (mut lon_min, mut lon_max, mut lat_min, mut lat_max) =
            (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
        let (mut shifted_min, mut shifted_max) = (f64::INFINITY, f64::NEG_INFINITY);
        for i in 0..particles.len() {
            if !particles.active(i) {
                continue;
            }
            let [lon, lat] = particles.position(i);
            lon_min = lon_min.min(lon);
            lon_max = lon_max.max(lon);
            lat_min = lat_min.min(lat);
            lat_max = lat_max.max(lat);
            let shifted = if lon < 0.0 {
                lon as f64 + 360.0
            } else {
                lon as f64
            };
            shifted_min = shifted_min.min(shifted);
            shifted_max = shifted_max.max(shifted);
        }
        let shift = lon_max as f64 - lon_min as f64 > 180.0;
        let (left, right) = if shift {
            (shifted_min, shifted_max)
        } else {
            (lon_min as f64, lon_max as f64)
        };
        let padding = cell_size * (smoothing + 1.0);
        let origin = [left - padding, lat_min as f64 - padding];
        let end = [right + padding, lat_max as f64 + padding];
        let passes = smoothing as usize;
        let sar = particles.probability();
        if allow_split
            && cell_size.is_finite()
            && cell_size > 0.0
            && (0..2).all(|axis| {
                origin[axis].is_finite() && end[axis].is_finite() && origin[axis] < end[axis]
            })
        {
            let size = std::array::from_fn(|axis| {
                (((end[axis] - origin[axis]) / cell_size).ceil() as usize).max(2)
            });
            let cells = size[0].saturating_mul(size[1]);
            if cells >= MIN_SPLIT_CELLS {
                let lattice = Lattice {
                    origin,
                    size,
                    cell_size,
                    padding: passes.saturating_add(1),
                };
                let mut samples = Vec::new();
                let mut occupied = HashSet::new();
                for (particle, position, weight) in particle_weights(particles, shift) {
                    if !weight.is_finite()
                        || weight <= 0.0
                        || !position.iter().all(|value| value.is_finite())
                    {
                        continue;
                    }
                    let offsets = std::array::from_fn::<_, 2, _>(|axis| {
                        (position[axis] - origin[axis]) / cell_size
                    });
                    if (0..2).any(|axis| offsets[axis] < 0.0 || offsets[axis] >= size[axis] as f64)
                    {
                        continue;
                    }
                    let cell = offsets.map(|offset| offset.floor() as usize);
                    occupied.insert(cell);
                    samples.push(Sample {
                        cell,
                        particle,
                        weight,
                    });
                }
                if occupied.len() <= cells / 10
                    && split::build(&mut samples, lattice, &mut self.regions)
                {
                    for grid in &mut self.regions {
                        for _ in 0..passes {
                            grid.smooth();
                        }
                    }
                    if sar {
                        let total = self.regions.iter().map(EulerianGrid::total_mass).sum();
                        for grid in &mut self.regions {
                            grid.normalize_probability_by(total);
                        }
                    }
                    return;
                }
            }
        }
        self.regions.clear();
        self.grid
            .reset(origin[0], end[0], origin[1], end[1], cell_size);
        for (_, [lon, lat], weight) in particle_weights(particles, shift) {
            self.grid.add_particle(lon, lat, weight);
        }
        for _ in 0..passes {
            self.grid.smooth();
        }
        if sar {
            self.grid.normalize_probability();
        }
    }

    pub(crate) fn geojson(
        &mut self,
        particles: &impl HeatmapParticles,
        cell_size: f64,
        smoothing: f64,
        levels: &[f32],
    ) -> String {
        let sar = particles.probability();
        // A nonpositive concentration threshold can include the empty cells themselves.
        self.rebuild(
            particles,
            cell_size,
            smoothing,
            sar || levels.iter().all(|&level| level > 0.0),
        );
        if !self.regions.is_empty() {
            self.regional_geojson(levels, sar)
        } else if sar {
            self.grid.to_probability_contour_geojson(levels)
        } else {
            self.grid.to_contour_geojson(levels)
        }
    }

    fn regional_geojson(&self, levels: &[f32], sar: bool) -> String {
        let mut thresholds: Vec<(f32, f32)> = if sar {
            let mut values: Vec<_> = self
                .regions
                .iter()
                .flat_map(|grid| grid.grid.iter().copied())
                .filter(|value| value.is_finite() && *value > 0.0)
                .collect();
            values.sort_unstable_by(|a, b| b.total_cmp(a));
            levels
                .iter()
                .filter_map(|&level| {
                    let threshold = if level >= 0.999_999 {
                        values
                            .first()
                            .filter(|&&maximum| maximum > super::EPSILON)
                            .map(|maximum| maximum * OCCUPIED_THRESHOLD_FACTOR)
                    } else {
                        EulerianGrid::hdr_threshold_from_sorted(&values, level)
                    };
                    threshold.map(|threshold| (level, threshold))
                })
                .collect()
        } else {
            levels
                .iter()
                .copied()
                .filter(|value| value.is_finite())
                .map(|value| (value, value))
                .collect()
        };
        if sar {
            thresholds.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        }
        let features: Vec<_> = thresholds
            .into_iter()
            .filter_map(|(level, threshold)| {
                let rings: Vec<_> = self
                    .regions
                    .iter()
                    .flat_map(|grid| grid.marching_squares(threshold))
                    .collect();
                (!rings.is_empty()).then(|| contours::feature(rings, level))
            })
            .collect();
        serde_json::json!({ "type": "FeatureCollection", "features": features }).to_string()
    }
}

fn particle_weights(
    particles: &impl HeatmapParticles,
    shift: bool,
) -> impl Iterator<Item = (usize, [f64; 2], f32)> + '_ {
    (0..particles.len())
        .filter(|&i| particles.active(i))
        .map(move |i| {
            let weight = particles.mass(i);
            let [lon, lat] = particles.position(i);
            let lon = lon as f64;
            let lon = if shift && lon < 0.0 { lon + 360.0 } else { lon };
            (i, [lon, lat as f64], weight)
        })
}

#[cfg(test)]
mod tests;
