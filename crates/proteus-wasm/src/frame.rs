//! frame.rs collects positions and statistics together for an immutable browser frame

use proteus_core::{basemodel::Particles, tracers::TracerKind};
use wasm_bindgen::JsValue;

#[derive(Default)]
pub(crate) struct ParticleFrame {
    active: Vec<f32>,
    stranded: Vec<f32>,
    active_masses: Vec<f32>,
    stranded_masses: Vec<f32>,
    active_ids: Vec<u32>,
    stranded_ids: Vec<u32>,
    active_birth_days: Vec<f32>,
    stranded_birth_days: Vec<f32>,
    bounds: [f32; 4],
    // active count, stranded percent, evaporation percent, emulsification percent, floating tons
    summary: [f64; 5],
    release_summaries: Vec<[f64; 5]>,
    release_totals: Vec<FrameTotals>,
}

#[derive(Clone, Default)]
struct FrameTotals {
    active: usize,
    stranded: usize,
    floating_mass: f32,
    initial_mass: f32,
    evaporated: f32,
    emulsified: f32,
}

impl FrameTotals {
    fn add_active(&mut self, mass: f32, initial_mass: f32, weathering: Option<(f32, f32)>) {
        self.active += 1;
        self.floating_mass += mass;
        if let Some((evaporated, emulsified)) = weathering {
            self.initial_mass += initial_mass;
            self.evaporated += initial_mass * evaporated;
            self.emulsified += initial_mass * emulsified;
        }
    }

    fn summary(&self) -> [f64; 5] {
        let total = self.active + self.stranded;
        let stranded = if total > 0 { self.stranded as f32 / total as f32 * 100.0 } else { 0.0 };
        let percentage = |value| if self.initial_mass > 0.0 { value / self.initial_mass * 100.0 } else { 0.0 };
        [
            self.active as f64, stranded as f64, percentage(self.evaporated) as f64,
            percentage(self.emulsified) as f64, self.floating_mass as f64,
        ]
    }
}

impl ParticleFrame {
    pub fn collect(&mut self, particles: &Particles, initial_mass: f32, releases: &[u32], release_count: usize) {
        self.active.clear();
        self.stranded.clear();
        self.active_masses.clear();
        self.stranded_masses.clear();
        self.active_ids.clear();
        self.stranded_ids.clear();
        self.active_birth_days.clear();
        self.stranded_birth_days.clear();
        self.bounds = [f32::MAX, f32::MIN, f32::MAX, f32::MIN];
        let mut totals = FrameTotals::default();
        self.release_totals.clear();
        self.release_totals.resize(release_count, FrameTotals::default());
        for i in 0..particles.len {
            let pair = [particles.lons[i], particles.lats[i]];
            let (mass, weathering) = match &particles.tracer {
                TracerKind::Generic(tracer) => (tracer.data.mass_per_particle, None),
                TracerKind::Oil(tracer) => (tracer.data.total_mass[i], Some((tracer.data.f_evap[i], tracer.data.y_w[i]))),
                TracerKind::Leeway(_) => (1.0, None),
            };
            let release = releases.get(i).map(|&index| &mut self.release_totals[index as usize]);
            if particles.stranded[i] {
                self.stranded.extend_from_slice(&pair);
                self.stranded_masses.push(mass);
                self.stranded_ids.push(i as u32);
                totals.stranded += 1;
                if let Some(release) = release { release.stranded += 1; }
                continue;
            }
            self.active.extend_from_slice(&pair);
            self.active_masses.push(mass);
            self.active_ids.push(i as u32);
            self.bounds[0] = self.bounds[0].min(pair[0]);
            self.bounds[1] = self.bounds[1].max(pair[0]);
            self.bounds[2] = self.bounds[2].min(pair[1]);
            self.bounds[3] = self.bounds[3].max(pair[1]);
            totals.add_active(mass, initial_mass, weathering);
            if let Some(release) = release { release.add_active(mass, initial_mass, weathering); }
        }
        self.summary = totals.summary();
        self.release_summaries.clear();
        self.release_summaries.extend(self.release_totals.iter().map(FrameTotals::summary));
    }

    /// Reorder release times into the same stable groups as coordinates and masses.
    pub fn set_birth_days(&mut self, birth_days: &[f32]) {
        self.active_birth_days.clear();
        self.stranded_birth_days.clear();
        self.active_birth_days
            .extend(self.active_ids.iter().map(|&id| birth_days[id as usize]));
        self.stranded_birth_days
            .extend(self.stranded_ids.iter().map(|&id| birth_days[id as usize]));
    }

    /// typed arrays own their data so later Rust buffer reuse cannot alter saved snapshots
    pub fn to_js(&self) -> JsValue {
        let object = js_sys::Object::new();
        for (name, value) in [
            (
                "activeBirthDays",
                JsValue::from(js_sys::Float32Array::from(
                    self.active_birth_days.as_slice(),
                )),
            ),
            (
                "strandedBirthDays",
                JsValue::from(js_sys::Float32Array::from(
                    self.stranded_birth_days.as_slice(),
                )),
            ),
            (
                "activeIds",
                JsValue::from(js_sys::Uint32Array::from(self.active_ids.as_slice())),
            ),
            (
                "strandedIds",
                JsValue::from(js_sys::Uint32Array::from(self.stranded_ids.as_slice())),
            ),
            (
                "activeMasses",
                JsValue::from(js_sys::Float32Array::from(self.active_masses.as_slice())),
            ),
            (
                "strandedMasses",
                JsValue::from(js_sys::Float32Array::from(self.stranded_masses.as_slice())),
            ),
            (
                "activePositions",
                JsValue::from(js_sys::Float32Array::from(self.active.as_slice())),
            ),
            (
                "strandedPositions",
                JsValue::from(js_sys::Float32Array::from(self.stranded.as_slice())),
            ),
            (
                "boundingBox",
                JsValue::from(js_sys::Float32Array::from(self.bounds.as_slice())),
            ),
            (
                "summary",
                JsValue::from(js_sys::Float64Array::from(self.summary.as_slice())),
            ),
            (
                "releaseSummaries",
                JsValue::from(js_sys::Float64Array::from(self.release_summaries.as_flattened())),
            ),
        ] {
            js_sys::Reflect::set(&object, &JsValue::from_str(name), &value).unwrap();
        }
        object.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proteus_core::tracers::{GenericTracer, OilTracer};

    #[test]
    fn oil_frames_keep_individual_masses_in_active_and_stranded_order() {
        let tracer = OilTracer::new(
            r#"{"wind_factor":0.02,"wind_deflection":0,"product_type":"test","api":30,"density_kgm3":[[900,15]],"dynamic_viscosity_cp":[[9,15]],"interfacial_tension_n_m":[[0.03,15]],"sara_mass_fractions":{"asphaltenes":0.03},"boiling_points_c":[100,400],"molecular_weights_kg_mol":[0.1,0.3],"component_mass_fractions":[0.5,0.5],"bullwinkle_fraction":0.05,"bulltime":0}"#,
            3,
            1.0,
        );
        let mut particles = Particles::new(3, TracerKind::Oil(tracer));
        for lon in [3.0, 4.0, 5.0] {
            particles.add_particle(lon, 60.0);
        }
        if let TracerKind::Oil(oil) = &mut particles.tracer {
            oil.data.total_mass.copy_from_slice(&[0.125, 0.5, 0.0]);
        }
        particles.stranded[1] = true;
        let mut frame = ParticleFrame::default();
        frame.collect(&particles, 1.0, &[0, 1, 0], 2);
        assert_eq!(frame.active_masses, [0.125, 0.0]);
        assert_eq!(frame.stranded_masses, [0.5]);
        assert_eq!(frame.summary[4], 0.125);
        assert_eq!(frame.release_summaries, [[2.0, 0.0, 0.0, 0.0, 0.125], [0.0, 100.0, 0.0, 0.0, 0.0]]);
    }

    #[test]
    fn collection_preserves_order_bounds_statistics_and_storage() {
        let mut particles = Particles::new(
            3,
            TracerKind::Generic(GenericTracer::new(
                r#"{"wind_factor":0,"wind_deflection":0}"#,
                0.25,
            )),
        );
        for (x, y) in [(3.0, 59.0), (5.0, 60.0), (4.0, 58.0)] {
            particles.add_particle(x, y);
        }
        particles.stranded[1] = true;
        let mut frame = ParticleFrame::default();
        frame.collect(&particles, 0.25, &[], 0);
        assert_eq!(frame.active, [3.0, 59.0, 4.0, 58.0]);
        assert_eq!(frame.stranded, [5.0, 60.0]);
        assert_eq!(frame.active_masses, [0.25, 0.25]);
        assert_eq!(frame.stranded_masses, [0.25]);
        assert_eq!(frame.active_ids, [0, 2]);
        assert_eq!(frame.stranded_ids, [1]);
        frame.set_birth_days(&[0.0, 0.25, 0.5]);
        assert_eq!(frame.active_birth_days, [0.0, 0.5]);
        assert_eq!(frame.stranded_birth_days, [0.25]);
        assert_eq!(frame.bounds, particles.bounding_box_array().as_slice());
        assert_eq!(
            frame.summary,
            [2.0, (1.0_f32 / 3.0 * 100.0) as f64, 0.0, 0.0, 0.5]
        );
        let pointers = (frame.active.as_ptr(), frame.stranded.as_ptr());
        frame.collect(&particles, 0.25, &[], 0);
        assert_eq!(pointers, (frame.active.as_ptr(), frame.stranded.as_ptr()));
        particles.stranded.fill(true);
        frame.collect(&particles, 0.25, &[], 0);
        assert!(frame.active.is_empty());
        assert!(frame.active_masses.is_empty());
        assert_eq!(frame.stranded_masses, [0.25; 3]);
        assert!(frame.active_ids.is_empty());
        assert_eq!(frame.stranded_ids, [0, 1, 2]);
        assert_eq!(frame.summary, [0.0, 100.0, 0.0, 0.0, 0.0]);
        particles.add_particle(6.0, 60.0);
        frame.collect(&particles, 0.25, &[], 0);
        assert_eq!(frame.active_ids, [3]);
        assert_eq!(frame.stranded_ids, [0, 1, 2]);
        assert_eq!(frame.summary, [1.0, 75.0, 0.0, 0.0, 0.25]);
        frame.collect(
            &Particles::new(
                0,
                TracerKind::Generic(GenericTracer::new(
                    r#"{"wind_factor":0,"wind_deflection":0}"#,
                    1.0,
                )),
            ),
            1.0,
            &[],
            0,
        );
        assert_eq!(frame.summary, [0.0; 5]);
    }
}
