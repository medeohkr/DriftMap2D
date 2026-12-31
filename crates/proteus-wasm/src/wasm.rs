use super::fetch::GlooFetcher;
use super::heatmap::simulation::SimulationHeatmap;
use crate::cancellation::{self, Job, Kind};
use chrono::Duration;
use chrono::Timelike;
use chrono::{Datelike, NaiveDateTime};
use proteus_core::basemodel::{LandMaskLoader, Simulation};
use proteus_core::forcing::{Forcing, ForcingKind};
use proteus_core::tracers::TracerKind;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance, js_name = now)]
    fn performance_now() -> f64;
}

#[wasm_bindgen]
pub struct Proteus {
    simulation: Simulation,
    forcing: ForcingKind<GlooFetcher>,
    landmask: LandMaskLoader<GlooFetcher>,
    start_date: NaiveDateTime,
    steps_per_day: u32,
    last_step_count: u32,
    computation_time_ms: f64,
    heatmap: SimulationHeatmap,
    preparation_positions: Vec<f32>,
    frame: crate::frame::ParticleFrame,
    particle_birth_days: Vec<f32>,
    backward: bool,
    duration_days: Option<f64>,
}

#[wasm_bindgen]
pub fn setup_panic_hook() {
    console_error_panic_hook::set_once();
}

fn make_forcing(model: &str) -> Result<ForcingKind<GlooFetcher>, JsValue> {
    match model {
        "global" => Ok(ForcingKind::global(
            "https://tiles.driftmap2d.com/tiles",
            -180.0,
            -80.0,
            GlooFetcher,
        )),
        "norkyst" => Ok(ForcingKind::norkyst(
            "https://tiles.driftmap2d.com/norkyst",
            GlooFetcher,
        )),
        _ => Err(JsValue::from_str("forcing model must be global or norkyst")),
    }
}

/// warm release locations before a simulation exists without scanning particles in JavaScript
#[wasm_bindgen]
pub fn preload_forcing(positions: Vec<f32>, date: usize, model: &str) -> js_sys::Promise {
    let forcing = make_forcing(model);
    let revision = crate::preloader::begin_plan();
    let job = Job::new(Kind::MarkerForcing);
    wasm_bindgen_futures::future_to_promise(async move {
        job.run(async move {
            let mut forcing = forcing?;
            forcing
                .plan_preload(positions, date)
                .await
                .map_err(|e| JsValue::from_str(&e.to_string()))?;
            crate::preloader::finish_plan(revision, forcing.preload_urls());
            Ok(JsValue::UNDEFINED)
        })
        .await
        .map_err(|_| cancellation::error())?
    })
}

/// Abort old run operations and downloads, retaining completed tiles for reuse.
#[wasm_bindgen]
pub fn clear_preloads() {
    cancellation::cancel_all();
    crate::preloader::cancel_all();
}

/// Supersede marker preloads without interrupting a simulation or shared demand.
#[wasm_bindgen]
pub fn cancel_marker_preloads() {
    cancellation::cancel(Kind::MarkerForcing);
    cancellation::cancel(Kind::MarkerLandmask);
    crate::preloader::cancel_background();
}

#[wasm_bindgen]
impl Proteus {
    #[wasm_bindgen(constructor)]
    pub fn new(
        tracer_type: &str,
        tracer_json: &str,
        start_date_str: &str,
        releases_json: &str,
        particle_count: usize,
        time_step_minutes: f32,
        advection_scheme: &str,
        diffusion_scheme: &str,
        diffusion_coeffs: Vec<f32>,
        forcing_model: &str,
        backward: Option<bool>,
        duration_days: Option<f64>,
    ) -> Result<Self, JsValue> {
        console_log::init_with_level(log::Level::Debug).ok();
        console_error_panic_hook::set_once();

        let start_date = NaiveDateTime::parse_from_str(start_date_str, "%Y-%m-%d %H:%M")
            .map_err(|_| JsValue::from_str("invalid start date"))?;
        if !time_step_minutes.is_finite() || time_step_minutes <= 0.0 || time_step_minutes > 1440.0
        {
            return Err(JsValue::from_str(
                "time step must be between zero and 1440 minutes",
            ));
        }
        let steps_per_day = (1440.0 / time_step_minutes) as u32;
        let backward = backward.unwrap_or(false);
        if duration_days.is_some_and(|days| !days.is_finite() || days <= 0.0) {
            return Err(JsValue::from_str("Simulation duration must be positive and finite"));
        }

        let simulation = Simulation::new(
            tracer_type,
            tracer_json,
            releases_json,
            particle_count,
            steps_per_day,
            advection_scheme,
            diffusion_scheme,
            diffusion_coeffs,
        );

        let forcing = make_forcing(forcing_model)?;
        let landmask = LandMaskLoader::new(
            "https://tiles.driftmap2d.com/roaring_landmask",
            -180.0,
            -90.0,
            90.0,
            GlooFetcher,
        );

        Ok(Self {
            simulation,
            forcing,
            landmask,
            start_date,
            steps_per_day,
            last_step_count: 0,
            computation_time_ms: 0.0,
            heatmap: SimulationHeatmap::default(),
            preparation_positions: Vec::new(),
            frame: crate::frame::ParticleFrame::default(),
            particle_birth_days: Vec::new(),
            backward,
            duration_days,
        })
    }

    pub async fn step(&mut self, step_count: u32) -> Result<(), JsValue> {
        Job::new(Kind::Step)
            .run(self.step_inner(step_count))
            .await
            .map_err(|_| cancellation::error())?
    }

    async fn step_inner(&mut self, step_count: u32) -> Result<(), JsValue> {
        let begin = self.time_at_step(step_count.saturating_sub(1));
        let end = self.time_at_step(step_count);
        let dt_days = (end - begin).num_milliseconds() as f32 / 86_400_000.0;

        if step_count == 0 {
            self.release_timed(step_count);
            self.last_step_count = 0;
            return Ok(());
        }
        if dt_days == 0.0 { return Ok(()); }

        self.release_timed(step_count);

        let preload_revision = crate::preloader::begin_plan();

        // Load the chronological interval; sample it from the later end when reversing.
        // This keeps all RK stages in the providers' supported nonnegative hour range,
        // including a backward step through midnight into the preceding day.
        let forcing_date = begin.min(end);
        let midnight = forcing_date.date().and_hms_opt(0, 0, 0).unwrap();
        let hour = (begin - midnight).num_milliseconds() as f32 / 3_600_000.0;
        let preparation_hour = (forcing_date - midnight).num_milliseconds() as f32 / 3_600_000.0;
        let current_date_int = forcing_date.year() as usize * 10000
            + forcing_date.month() as usize * 100
            + forcing_date.day() as usize;

        self.simulation
            .particles
            .active_positions_into(&mut self.preparation_positions);
        self.forcing
            .prepare_forcing_slice(
                &self.preparation_positions,
                current_date_int,
                preparation_hour,
                dt_days.abs() * 24.0,
            )
            .await
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.forcing
            .validate_forcing_interval(current_date_int, preparation_hour, dt_days.abs() * 24.0)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        crate::preloader::finish_plan(preload_revision, self.forcing.preload_urls());
        self.landmask
            .load_landmask_tiles_slice(&self.preparation_positions)
            .await
            .map_err(|e| JsValue::from_str(&e))?;

        // Time synchronous physics after all forcing and landmask preparation.
        let started = performance_now();
        self.simulation.update_particles_batch(
            dt_days,
            &self.forcing,
            current_date_int,
            hour,
            &self.landmask,
        );
        self.computation_time_ms += performance_now() - started;

        self.last_step_count = step_count;
        Ok(())
    }

    pub fn computation_time_ms(&self) -> f64 {
        self.computation_time_ms
    }

    pub async fn load_landmask_tiles(&mut self, positions: Vec<f32>) -> Result<(), JsValue> {
        Job::new(Kind::MarkerLandmask)
            .run(async {
                self.landmask
                    .load_landmask_tiles(positions)
                    .await
                    .map_err(|e| JsValue::from_str(&e))
            })
            .await
            .map_err(|_| cancellation::error())?
    }

    fn release_timed(&mut self, step_count: u32) {
        let started = performance_now();
        if self.backward {
            if step_count == 0 {
                for seed in self.simulation.release_manager.release_all() {
                    self.simulation.particles.add_particle(seed.lon, seed.lat);
                }
            }
        } else {
            self.simulation.release_particles(step_count);
        }
        // New particles enter at the start of this advance; step zero only seeds.
        let birth_day = step_count.saturating_sub(1) as f32 / self.steps_per_day as f32;
        self.particle_birth_days
            .resize(self.simulation.particles.len, birth_day);
        self.computation_time_ms += performance_now() - started;
    }

    /// bin current active particles without exporting and reimporting their coordinates
    pub fn generate_heatmap(&mut self, cell_size: f64, smoothing: f64, levels: &[f32]) -> String {
        self.heatmap
            .geojson(&self.simulation.particles, cell_size, smoothing, levels)
    }

    /// export one owned frame for rendering, snapshots, bounds, and statistics
    pub fn get_particle_frame(&mut self) -> JsValue {
        let releases = &self.simulation.release_manager;
        let count = releases.release_count();
        let (indices, count) = if count > 1 { (releases.particle_release_indices(), count) } else { (&[][..], 0) };
        self.frame.collect(
            &self.simulation.particles,
            releases.initial_mass_per_particle(),
            indices,
            count,
        );
        self.frame.set_birth_days(&self.particle_birth_days);
        self.frame.to_js()
    }

    pub fn particle_release_indices(&self) -> Vec<u32> {
        self.simulation.release_manager.particle_release_indices().to_vec()
    }

    pub fn get_positions(&self) -> Vec<f32> {
        let particles = self.simulation.get_particles();
        let mut positions = Vec::with_capacity(particles.len);
        for i in 0..particles.len {
            positions.push(particles.lons[i]);
            positions.push(particles.lats[i]);
        }
        positions
    }

    pub fn get_total_mass(&self) -> f32 {
        self.simulation.release_manager.total_mass
    }

    pub fn get_stranded_positions(&self) -> Vec<f32> {
        let particles = self.simulation.get_particles();
        let mut positions = Vec::with_capacity(particles.len);
        for i in 0..particles.len {
            if particles.stranded[i] {
                positions.push(particles.lons[i]);
                positions.push(particles.lats[i]);
            }
        }
        positions
    }

    pub fn get_unstranded_positions(&self) -> Vec<f32> {
        let particles = self.simulation.get_particles();
        let mut positions = Vec::with_capacity(particles.len);
        for i in 0..particles.len {
            if !particles.stranded[i] {
                positions.push(particles.lons[i]);
                positions.push(particles.lats[i]);
            }
        }
        positions
    }

    pub fn active_particle_count(&self) -> usize {
        self.simulation.get_particles().unstranded_count()
    }

    pub fn current_day(&self) -> f32 {
        self.elapsed_days(self.last_step_count) as f32
    }

    pub fn get_current_date_int(&self) -> usize {
        let date = self.time_at_step(self.last_step_count);
        date.year() as usize * 10000 + date.month() as usize * 100 + date.day() as usize
    }

    pub fn current_time_str(&self) -> String {
        let current_date = self.time_at_step(self.last_step_count);

        format!(
            "{:04}-{:02}-{:02} {:02}:{:02}",
            current_date.year(),
            current_date.month(),
            current_date.day(),
            current_date.hour(),
            current_date.minute()
        )
    }

    pub fn get_particle_bounding_box(&self) -> Vec<f32> {
        self.simulation.particles.bounding_box_array()
    }
    pub fn stranded_fraction(&self) -> f32 {
        let particles = self.simulation.get_particles();
        let total: usize = particles.len;
        if total == 0 {
            return 0.0;
        }
        let stranded = (0..total).filter(|&i| particles.stranded[i]).count();
        stranded as f32 / total as f32 * 100.0
    }

    pub fn mass_weighted_evaporation(&self) -> f32 {
        let particles = self.simulation.get_particles();
        let mut total_initial = 0.0;
        let mut total_evaporated = 0.0;

        match &particles.tracer {
            TracerKind::Oil(oil) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        let initial_mass =
                            self.simulation.release_manager.initial_mass_per_particle();
                        total_initial += initial_mass;
                        total_evaporated += initial_mass * oil.data.f_evap[i];
                    }
                }
            }

            _ => {}
        }

        if total_initial > 0.0 {
            total_evaporated / total_initial * 100.0
        } else {
            0.0
        }
    }

    pub fn mass_weighted_emulsification(&self) -> f32 {
        let particles = self.simulation.get_particles();
        let mut total_initial = 0.0;
        let mut total_emulsified = 0.0;

        match &particles.tracer {
            TracerKind::Oil(oil) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        let initial_mass =
                            self.simulation.release_manager.initial_mass_per_particle();
                        total_initial += initial_mass;
                        total_emulsified += initial_mass * oil.data.y_w[i];
                    }
                }
            }

            _ => {}
        }

        if total_initial > 0.0 {
            total_emulsified / total_initial * 100.0
        } else {
            0.0
        }
    }

    pub fn total_floating_mass_tons(&self) -> f32 {
        let particles = self.simulation.get_particles();
        let mut total_mass = 0.0;

        match &particles.tracer {
            TracerKind::Generic(generic) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        total_mass += generic.data.mass_per_particle;
                    }
                }
            }

            TracerKind::Oil(oil) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        total_mass += oil.data.total_mass[i];
                    }
                }
            }

            _ => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        total_mass += 1.0;
                    }
                }
            }
        }

        total_mass
    }

    pub fn get_unstranded_positions_with_mass(&self) -> Vec<f32> {
        let particles = self.simulation.get_particles();
        let mut data = Vec::with_capacity(particles.len * 3);

        match &particles.tracer {
            TracerKind::Generic(generic) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        data.push(particles.lons[i]);
                        data.push(particles.lats[i]);
                        data.push(generic.data.mass_per_particle);
                    }
                }
            }

            TracerKind::Oil(oil) => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        data.push(particles.lons[i]);
                        data.push(particles.lats[i]);
                        data.push(oil.data.total_mass[i]);
                    }
                }
            }

            _ => {
                for i in 0..particles.len {
                    if !particles.stranded[i] {
                        data.push(particles.lons[i]);
                        data.push(particles.lats[i]);
                        data.push(1.0);
                    }
                }
            }
        }

        data
    }

    pub fn is_on_land(&self, lon: f32, lat: f32) -> bool {
        self.landmask.is_on_land(lon, lat)
    }

    fn elapsed_days(&self, step: u32) -> f64 {
        let days = step as f64 / self.steps_per_day as f64;
        self.duration_days.map_or(days, |duration| days.min(duration))
    }

    fn time_at_step(&self, step: u32) -> NaiveDateTime {
        directed_time(self.start_date, self.elapsed_days(step), self.backward)
    }
}

fn directed_time(start: NaiveDateTime, elapsed_days: f64, backward: bool) -> NaiveDateTime {
    let millis = (86_400_000.0 * elapsed_days).round() as i64;
    start + Duration::milliseconds(if backward { -millis } else { millis })
}

#[cfg(test)]
fn simulation_time(start: NaiveDateTime, step: u32, steps_per_day: u32) -> NaiveDateTime {
    directed_time(start, step as f64 / steps_per_day as f64, false)
}

#[cfg(test)]
mod clock_tests {
    use super::{simulation_time, directed_time};
    use chrono::NaiveDateTime;

    #[test]
    fn backward_clock_crosses_midnight_and_year_and_supports_partial_final_steps() {
        let start = NaiveDateTime::parse_from_str("2027-01-01 00:00", "%Y-%m-%d %H:%M").unwrap();
        assert_eq!(directed_time(start, 1.0 / 96.0, true).to_string(), "2026-12-31 23:45:00");
        assert_eq!(directed_time(start, 20.0 / 1440.0, true).to_string(), "2026-12-31 23:40:00");
        let earlier = directed_time(start, 1.0 / 96.0, true);
        let midnight = earlier.date().and_hms_opt(0, 0, 0).unwrap();
        assert_eq!((start-midnight).num_seconds() as f32 / 3600.0, 24.0);
        assert_eq!((earlier-midnight).num_seconds() as f32 / 3600.0, 23.75);
    }

    #[test]
    fn forcing_clock_keeps_start_time_and_rolls_over_at_midnight() {
        let start = NaiveDateTime::parse_from_str("2026-10-23 23:45", "%Y-%m-%d %H:%M").unwrap();
        assert_eq!(simulation_time(start, 0, 96), start);
        assert_eq!(
            simulation_time(start, 1, 96).to_string(),
            "2026-10-24 00:00:00"
        );
        assert_eq!(
            simulation_time(start, 96, 96).to_string(),
            "2026-10-24 23:45:00"
        );
    }
}
