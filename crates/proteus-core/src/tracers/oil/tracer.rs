use super::super::Tracer;
use super::{weathering, OilData, OilProperties, OilPropertiesJson};

pub struct OilTracer {
    pub properties: OilProperties,
    pub data: OilData,
    scratch: weathering::WeatheringScratch,
}

impl Tracer for OilTracer {
    fn push(&mut self) {
        self.data.age.push(0.0);
        self.data
            .total_mass
            .push(self.properties.mass_per_particle);
        self.data
            .mass_components
            .extend_from_slice(&self.properties.initial_mass_components);
        self.data.f_evap.push(0.0);
        self.data.y_w.push(0.0);
        self.data.interfacial_area.push(0.0);
        self.data.emulsification_start_age.push(-1.0);
    }

    fn step(&mut self, indices: &[usize], wind_speeds: &[f32], sst_celsius: &[f32], dt: f32) {
        // Backtracking transports the supplied oil state without reversing weathering.
        if dt < 0.0 { return; }
        weathering::step_particle_weathering(
            &mut self.data,
            &indices,
            &self.properties,
            wind_speeds,
            sst_celsius,
            dt,
            &mut self.scratch,
        );
    }

    fn windage(&self, _index: usize, lat: f32, wind_u: f32, wind_v: f32) -> (f32, f32) {
            let w_factor = self.properties.wind_factor;
            let wind_speed = (wind_u * wind_u + wind_v * wind_v).sqrt().max(0.1);

            let theta_deg = self
                .properties
                .wind_deflection
                .unwrap_or_else(|| 25.0 * (-wind_speed.powi(3) / 1184.75).exp());
            let theta = if lat >= 0.0 {
                theta_deg.to_radians()
            } else {
                -theta_deg.to_radians()
            };

            let cos_t = theta.cos();
            let sin_t = theta.sin();

            let u_drift = w_factor * (wind_u * cos_t - wind_v * sin_t);
            let v_drift = w_factor * (wind_u * sin_t + wind_v * cos_t);

            (u_drift, v_drift)
    }
}

impl OilTracer {
    pub fn new(oil_json: &str, capacity: usize, mass_per_particle: f32) -> Self {
        let json: OilPropertiesJson =
            serde_json::from_str(oil_json).expect("invalid JSON!");

        let mass_components: Vec<f32> = json.component_mass_fractions
            .iter()
            .map(|&mass_frac| mass_frac * mass_per_particle)
            .collect();
        let boiling_points: Vec<f32> = json.boiling_points_c
            .iter()
            .map(|&temp_c| temp_c.max(0.0) + 273.15)
            .collect();

        let n_components = mass_components.len();
        let emulsion_water_fraction_max = json.emulsion_water_fraction_max
            .unwrap_or_else(|| weathering::estimate_water_fraction_max(&json.dynamic_viscosity_cp));
        assert!(emulsion_water_fraction_max.is_finite()
            && (0.0..=0.9).contains(&emulsion_water_fraction_max),
            "emulsion_water_fraction_max must be between 0 and 0.9");
        assert!(json.emulsion_water_fraction_max_by_temperature.iter().all(|&(fraction, temp)|
            fraction.is_finite() && (0.0..=0.9).contains(&fraction) && temp.is_finite())
            && json.emulsion_water_fraction_max_by_temperature.windows(2).all(|p| p[0].1 < p[1].1),
            "invalid emulsion water fraction temperature limits");

        Self {
            scratch: weathering::WeatheringScratch::default(),
            properties: OilProperties {
                mass_per_particle,
                wind_factor: json.wind_factor,
                wind_deflection: json.wind_deflection,
                product_type: json.product_type,
                api: json.api,
                density_kgm3: json.density_kgm3,
                dynamic_viscosity_cp: json.dynamic_viscosity_cp,
                interfacial_tension: json.interfacial_tension_n_m,
                asphaltenes_frac: json.sara_mass_fractions.asphaltenes,
                boiling_points: boiling_points,
                initial_mass_components: mass_components,
                molecular_weights: json.molecular_weights_kg_mol,
                bullwinkle_fraction: json.bullwinkle_fraction,
                bulltime: json.bulltime,
                emulsion_water_fraction_max,
                emulsion_water_fraction_max_by_temperature: json.emulsion_water_fraction_max_by_temperature,
            },
            data: OilData {
                age: Vec::with_capacity(capacity),
                total_initial_mass: mass_per_particle,
                mass_components: Vec::with_capacity(capacity * n_components),
                total_mass: Vec::with_capacity(capacity),
                n_components,
                f_evap: Vec::with_capacity(capacity),
                emulsification_start_age: Vec::with_capacity(capacity),
                y_w: Vec::with_capacity(capacity),
                interfacial_area: Vec::with_capacity(capacity),
            },
        }
    }
}
