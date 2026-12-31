use super::{meters_per_degree_lat, meters_per_degree_lon};
use rand::{rngs::ThreadRng, thread_rng};
use rand_distr::{Distribution, Normal};
use serde::Deserialize;

pub struct ReleaseManager {
    total_particles: usize,
    pub total_mass: f32,
    total_released: usize,
    hours_per_step: f32,
    releases: Vec<Release>,

    /// Number of particles allocated to each release (Hamilton method).
    /// Sum equals total_particles.
    release_allocations: Vec<usize>,

    /// How many particles each release has already emitted.
    /// Used to compute step_particles = target - released.
    released_per_release: Vec<usize>,
    particle_release_indices: Vec<u32>,

    /// Cumulative mass per release (amount × duration over all intervals).
    release_total_amounts: Vec<f32>,

    rng: ThreadRng,
}

#[derive(Debug, Clone)]
pub struct ParticleSeed {
    pub lon: f32,
    pub lat: f32,
    pub mass: f32,
}

#[derive(Debug, Deserialize)]
struct Release {
    lon: f32,
    lat: f32,
    /// gaussian release standard deviation in meters
    radius: f32,
    schedule: Vec<Schedule>,
}

#[derive(Debug, Deserialize)]
struct Schedule {
    amount: f32,
    duration: f32,
}

impl ReleaseManager {
    pub fn new(releases_json: &str, total_particles: usize, steps_per_day: u32) -> Self {
        let releases: Vec<Release> =
            serde_json::from_str(releases_json).expect("invalid JSON!");
        let total_mass: f32 = releases
            .iter()
            .flat_map(|r| r.schedule.iter())
            .map(|iv| iv.amount)
            .sum();
        let hours_per_step = 24.0 / steps_per_day as f32;

        let release_total_amounts: Vec<f32> = releases
            .iter()
            .map(|r| r.schedule.iter().map(|iv| iv.amount).sum())
            .collect();

        let raw_shares: Vec<f32> = release_total_amounts
            .iter()
            .map(|&m| m * total_particles as f32 / total_mass.max(1e-12))
            .collect();
        let bases: Vec<usize> = raw_shares.iter().map(|s| s.floor() as usize).collect();
        let base_sum: usize = bases.iter().sum();
        let remaining = total_particles.saturating_sub(base_sum);

        let mut order: Vec<usize> = (0..releases.len()).collect();
        order.sort_by(|&a, &b| {
            let fa = raw_shares[a] - raw_shares[a].floor();
            let fb = raw_shares[b] - raw_shares[b].floor();
            fb.partial_cmp(&fa).unwrap_or(std::cmp::Ordering::Equal)
        });

        let mut release_allocations = bases;
        for &idx in order.iter().take(remaining) {
            release_allocations[idx] += 1;
        }

        let n = releases.len();
        Self {
            total_particles,
            total_mass,
            total_released: 0,
            hours_per_step,
            releases,
            release_allocations,
            released_per_release: vec![0; n],
            particle_release_indices: Vec::new(),
            release_total_amounts,
            rng: thread_rng(),
        }
    }

    fn cumulative_mass(&self, release: &Release, hours: f32) -> f32 {
        let mut cumulative = 0.0;
        let mut elapsed = 0.0;
        for interval in release.schedule.iter() {
            if hours < elapsed {
                break;
            }
            if interval.duration <= 0.0 {
                if hours >= elapsed {
                    cumulative += interval.amount;
                }
            } else {
                let covered = (hours - elapsed).min(interval.duration).max(0.0);
                cumulative += interval.amount * (covered / interval.duration);
            }
            elapsed += interval.duration;
        }
        cumulative
    }

    pub fn update(&mut self, step_count: u32) -> Vec<ParticleSeed> {
        self.update_at_hours(self.hours_per_step * (step_count + 1) as f32)
    }

    /// Backtracking seeds the complete observation ensemble before any transport.
    pub fn release_all(&mut self) -> Vec<ParticleSeed> {
        self.update_at_hours(f32::INFINITY)
    }

    fn update_at_hours(&mut self, hours: f32) -> Vec<ParticleSeed> {
        if self.total_released >= self.total_particles {
            return Vec::new();
        }
        let mut seeds = Vec::with_capacity(self.total_particles);

        for (i, release) in self.releases.iter().enumerate() {
            if self.total_released >= self.total_particles {
                break;
            }
            if self.released_per_release[i] >= self.release_allocations[i] {
                continue;
            }

            let cumulative_amount = self.cumulative_mass(release, hours);
            if cumulative_amount <= 0.0 {
                continue;
            }
            let release_total = self.release_total_amounts[i];
            if release_total <= 0.0 {
                continue;
            }

            let target_float = self.release_allocations[i] as f32
                * (cumulative_amount / release_total);
            let target_int = (target_float.floor() as usize)
                .min(self.release_allocations[i])
                .min(self.total_particles - self.total_released + self.released_per_release[i]);

            let step_particles = target_int.saturating_sub(self.released_per_release[i]);
            if step_particles == 0 {
                continue;
            }

            let mass_per_particle = release_total / self.release_allocations[i] as f32;

            let normal = Normal::new(0.0, release.radius).unwrap();
            let release_seeds = seed(
                step_particles,
                release,
                normal,
                &mut self.rng,
                mass_per_particle,
            );

            self.released_per_release[i] = target_int;
            self.total_released += step_particles;
            self.particle_release_indices.extend(std::iter::repeat_n(i as u32, step_particles));
            seeds.extend(release_seeds);
        }
        seeds
    }

    pub fn initial_mass_per_particle(&self) -> f32 {
        self.total_mass / self.total_particles.max(1) as f32
    }

    pub fn total_released(&self) -> usize {
        self.total_released
    }

    pub fn particle_release_indices(&self) -> &[u32] {
        &self.particle_release_indices
    }

    pub fn release_count(&self) -> usize {
        self.releases.len()
    }
}

fn seed(
    count: usize,
    release: &Release,
    normal: Normal<f32>,
    rng: &mut impl rand::Rng,
    mass_per_particle: f32,
) -> Vec<ParticleSeed> {
    (0..count)
        .map(|_| {
            let dx = normal.sample(rng);
            let dy = normal.sample(rng);

            let lat = release.lat + meters_per_degree_lat(dy, release.lat);
            let lon = release.lon + meters_per_degree_lon(dx, lat);

            ParticleSeed {
                lon,
                lat,
                mass: mass_per_particle,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{rngs::StdRng, SeedableRng};

    #[test]
    fn particle_ids_keep_their_release_when_schedules_interleave() {
        let mut manager = ReleaseManager::new(
            r#"[{"lon":3,"lat":59,"radius":0,"schedule":[{"amount":6,"duration":3}]},{"lon":4,"lat":59,"radius":0,"schedule":[{"amount":6,"duration":3}]}]"#,
            12, 24,
        );
        assert_eq!(manager.update(0).len(), 4);
        assert_eq!(manager.update(1).len(), 4);
        assert_eq!(manager.release_all().len(), 4);
        assert_eq!(manager.particle_release_indices(), [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);
    }

    #[test]
    fn completed_releases_return_an_unallocated_empty_vector() {
        let mut manager = ReleaseManager::new(
            r#"[{"lon":3,"lat":59,"radius":0,"schedule":[{"amount":1,"duration":0}]}]"#,
            1000, 24,
        );
        assert_eq!(manager.update(0).len(), 1000);
        for step in 1..10 {
            let seeds = manager.update(step);
            assert!(seeds.is_empty());
            assert_eq!(seeds.capacity(), 0);
        }
    }

    #[test]
    fn waiting_for_a_scheduled_release_does_not_mark_seeding_complete() {
        let mut manager = ReleaseManager::new(
            r#"[{"lon":3,"lat":59,"radius":0,"schedule":[{"amount":0,"duration":12},{"amount":1,"duration":0}]}]"#,
            1000, 24,
        );
        assert!(manager.update(0).is_empty());
        assert_eq!(manager.update(11).len(), 1000);
        assert_eq!(manager.update(12).capacity(), 0);
    }

    #[test]
    fn five_hundred_meter_radius_produces_a_half_kilometer_standard_deviation() {
        let release = Release { lon: 0.0, lat: 0.0, radius: 500.0, schedule: vec![] };
        let mut rng = StdRng::seed_from_u64(42);
        let particles = seed(20_000, &release, Normal::new(0.0, release.radius).unwrap(), &mut rng, 1.0);
        let latitude_rms = (particles.iter().map(|p| p.lat.powi(2)).sum::<f32>()
            / particles.len() as f32).sqrt();
        let longitude_rms = (particles.iter().map(|p| p.lon.powi(2)).sum::<f32>()
            / particles.len() as f32).sqrt();
        // half a kilometer is about 0.0045 degrees at the equator
        assert!((0.0043..0.0047).contains(&latitude_rms));
        assert!((0.0043..0.0047).contains(&longitude_rms));
    }

    #[test]
    fn zero_meter_radius_keeps_the_release_position() {
        let release = Release { lon: 4.5, lat: 60.0, radius: 0.0, schedule: vec![] };
        let mut rng = StdRng::seed_from_u64(42);
        let particles = seed(100, &release, Normal::new(0.0, release.radius).unwrap(), &mut rng, 1.0);
        assert!(particles.iter().all(|p| p.lon == release.lon && p.lat == release.lat));
    }

    #[test]
    fn observation_seeding_releases_all_schedules_once() {
        let mut releases = ReleaseManager::new(
            r#"[{"lon":5,"lat":60,"radius":0,"schedule":[{"amount":0,"duration":12},{"amount":2,"duration":6}]},
                {"lon":6,"lat":61,"radius":0,"schedule":[{"amount":1,"duration":24}]}]"#, 9, 96);
        let seeds = releases.release_all();
        assert_eq!(seeds.len(), 9);
        assert_eq!(seeds.iter().filter(|seed| seed.lon == 5.0).count(), 6);
        assert!(releases.release_all().is_empty());
        assert!(releases.update(96).is_empty());
    }
}
