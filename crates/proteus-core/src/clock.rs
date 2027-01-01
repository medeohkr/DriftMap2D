use chrono::{Duration, NaiveDateTime};

pub const MILLIS_PER_DAY: i64 = 86_400_000;
const MILLIS_PER_MINUTE: i64 = 60_000;

/// Step zero is the initial state. A bounded run may have a shorter last step.
pub struct SimulationClock {
    start: NaiveDateTime,
    step_ms: i64,
    duration_ms: Option<i64>,
    final_step: Option<u32>,
    backward: bool,
}

impl SimulationClock {
    pub fn new(
        start: NaiveDateTime,
        step_minutes: f64,
        duration_days: Option<f64>,
        backward: bool,
    ) -> Result<Self, &'static str> {
        if !step_minutes.is_finite()
            || !(1.0 / MILLIS_PER_MINUTE as f64..=1440.0).contains(&step_minutes)
        {
            return Err("Time step must be between 1 millisecond and 1440 minutes");
        }
        let step_ms = (step_minutes * MILLIS_PER_MINUTE as f64).round() as i64;
        let duration_ms = duration_days
            .map(|days| {
                let millis = (days * MILLIS_PER_DAY as f64).round();
                if !millis.is_finite() || millis < 1.0 {
                    return Err("Simulation duration must be finite and at least 1 millisecond");
                }
                let millis = millis as i64;
                if millis > step_ms * i64::from(u32::MAX) {
                    return Err("Simulation duration requires too many steps");
                }
                Ok(millis)
            })
            .transpose()?;
        let final_step = duration_ms.map(|millis| ((millis - 1) / step_ms + 1) as u32);
        let clock = Self {
            start,
            step_ms,
            duration_ms,
            final_step,
            backward,
        };
        if let Some(step) = final_step {
            clock.time_at_step(step)?;
        }
        Ok(clock)
    }

    pub fn final_step(&self) -> Option<u32> {
        self.final_step
    }

    pub fn elapsed_millis(&self, step: u32) -> i64 {
        let nominal = i64::from(step) * self.step_ms;
        self.duration_ms.map_or(nominal, |limit| nominal.min(limit))
    }

    pub fn elapsed_days(&self, step: u32) -> f64 {
        self.elapsed_millis(step) as f64 / MILLIS_PER_DAY as f64
    }

    pub fn elapsed_hours(&self, step: u32) -> f64 {
        self.elapsed_millis(step) as f64 / 3_600_000.0
    }

    pub fn time_at_step(&self, step: u32) -> Result<NaiveDateTime, &'static str> {
        let millis = self.elapsed_millis(step);
        let offset = Duration::milliseconds(if self.backward { -millis } else { millis });
        self.start
            .checked_add_signed(offset)
            .ok_or("Simulation time is outside the supported date range")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seventeen_minute_steps_keep_a_twelve_minute_tail_in_both_directions() {
        let start = NaiveDateTime::parse_from_str("2027-01-01 00:00", "%Y-%m-%d %H:%M").unwrap();
        for backward in [false, true] {
            let clock = SimulationClock::new(start, 17.0, Some(1.0), backward).unwrap();
            let last = clock.final_step().unwrap();
            let direction = if backward { -1 } else { 1 };
            assert_eq!(last, 85);
            assert_eq!(clock.time_at_step(0).unwrap(), start);
            assert_eq!(
                clock.time_at_step(1).unwrap(),
                start + Duration::minutes(17 * direction)
            );
            assert_eq!(
                clock.time_at_step(last).unwrap(),
                start + Duration::days(direction)
            );
            assert_eq!(clock.elapsed_millis(84), 1_428 * MILLIS_PER_MINUTE);
            assert_eq!(
                clock.elapsed_millis(last) - clock.elapsed_millis(84),
                12 * MILLIS_PER_MINUTE
            );
            assert_eq!(clock.elapsed_hours(last + 1), 24.0);
        }
    }

    #[test]
    fn exact_divisors_have_no_extra_step_and_fractional_minutes_keep_their_precision() {
        let start = NaiveDateTime::parse_from_str("2026-10-23 23:45", "%Y-%m-%d %H:%M").unwrap();
        let clock = SimulationClock::new(start, 15.0, Some(1.0), false).unwrap();
        assert_eq!(clock.final_step(), Some(96));
        assert_eq!(
            clock.time_at_step(1).unwrap().to_string(),
            "2026-10-24 00:00:00"
        );
        let clock = SimulationClock::new(start, 17.5, None, false).unwrap();
        assert_eq!(clock.final_step(), None);
        assert_eq!(clock.elapsed_millis(3), 3_150_000);
    }

    #[test]
    fn validates_resolution_and_step_index_capacity() {
        let start = NaiveDateTime::parse_from_str("2026-10-23 23:45", "%Y-%m-%d %H:%M").unwrap();
        let one_ms = 1.0 / MILLIS_PER_MINUTE as f64;
        assert_eq!(
            SimulationClock::new(start, one_ms, None, false)
                .unwrap()
                .elapsed_millis(1),
            1
        );
        assert!(SimulationClock::new(start, one_ms / 2.0, None, false).is_err());
        assert!(SimulationClock::new(start, one_ms, Some(50.0), false).is_err());
        assert!(SimulationClock::new(start, 17.0, Some(f64::NAN), false).is_err());
    }
}
