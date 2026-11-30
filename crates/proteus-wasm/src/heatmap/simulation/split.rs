use super::EulerianGrid;

pub(super) const MIN_SPLIT_CELLS: usize = 250_000;
const MAX_SPLIT_DEPTH: usize = 8;

pub(super) struct Sample {
    pub(super) cell: [usize; 2],
    pub(super) particle: usize,
    pub(super) weight: f32,
}

#[derive(Clone, Copy)]
pub(super) struct Lattice {
    pub(super) origin: [f64; 2],
    pub(super) size: [usize; 2],
    pub(super) cell_size: f64,
    pub(super) padding: usize,
}

#[derive(Clone, Copy)]
struct Bounds {
    min: [usize; 2],
    max: [usize; 2],
}

impl Bounds {
    fn at(cell: [usize; 2]) -> Self {
        Self {
            min: cell,
            max: cell,
        }
    }

    fn include(&mut self, cell: [usize; 2]) {
        for (axis, coordinate) in cell.into_iter().enumerate() {
            self.min[axis] = self.min[axis].min(coordinate);
            self.max[axis] = self.max[axis].max(coordinate);
        }
    }

    fn padded(self, lattice: Lattice) -> Self {
        Self {
            min: self
                .min
                .map(|coordinate| coordinate.saturating_sub(lattice.padding)),
            max: std::array::from_fn(|axis| {
                self.max[axis]
                    .saturating_add(lattice.padding)
                    .min(lattice.size[axis] - 1)
            }),
        }
    }

    fn size(self) -> [usize; 2] {
        std::array::from_fn(|axis| self.max[axis] - self.min[axis] + 1)
    }

    fn area(self) -> usize {
        let [width, height] = self.size();
        width.saturating_mul(height)
    }
}

struct Cut {
    axis: usize,
    index: usize,
}

fn sort_by_axis(samples: &mut [Sample], axis: usize) {
    // Preserve the order of additions within each cell across subdivisions.
    samples.sort_unstable_by_key(|sample| (sample.cell[axis], sample.particle));
}

fn find_cut(samples: &mut [Sample], lattice: Lattice, parent_area: usize) -> Option<Cut> {
    if samples.len() < 2 || parent_area < MIN_SPLIT_CELLS {
        return None;
    }
    // Require a 25% reduction after padding both children.
    let mut best_cost = parent_area - parent_area / 4;
    let mut best = None;
    let mut suffix = vec![Bounds::at(samples[0].cell); samples.len()];
    for axis in 0..2 {
        sort_by_axis(samples, axis);
        let mut right = Bounds::at(samples.last().unwrap().cell);
        for (sample, bounds) in samples.iter().zip(&mut suffix).rev() {
            right.include(sample.cell);
            *bounds = right;
        }
        let mut left = Bounds::at(samples[0].cell);
        for i in 1..samples.len() {
            left.include(samples[i - 1].cell);
            let right = suffix[i];
            // Require disjoint padded grids, including one cell for contour closure.
            if right.min[axis] - left.max[axis] <= lattice.padding.saturating_mul(2) {
                continue;
            }
            let cost = left
                .padded(lattice)
                .area()
                .saturating_add(right.padded(lattice).area());
            if cost < best_cost {
                best_cost = cost;
                best = Some(Cut { axis, index: i });
            }
        }
    }
    best
}

pub(super) fn build(
    samples: &mut [Sample],
    lattice: Lattice,
    grids: &mut Vec<EulerianGrid>,
) -> bool {
    let area = lattice.size[0].saturating_mul(lattice.size[1]);
    let Some(cut) = find_cut(samples, lattice, area) else {
        return false;
    };
    let mut used = 0;
    build_children(samples, lattice, cut, 1, grids, &mut used);
    grids.truncate(used);
    true
}

fn build_children(
    samples: &mut [Sample],
    lattice: Lattice,
    cut: Cut,
    depth: usize,
    grids: &mut Vec<EulerianGrid>,
    used: &mut usize,
) {
    sort_by_axis(samples, cut.axis);
    let (left, right) = samples.split_at_mut(cut.index);
    for region in [left, right] {
        let mut bounds = Bounds::at(region[0].cell);
        for sample in region.iter() {
            bounds.include(sample.cell);
        }
        let bounds = bounds.padded(lattice);
        if depth < MAX_SPLIT_DEPTH {
            if let Some(next) = find_cut(region, lattice, bounds.area()) {
                build_children(region, lattice, next, depth + 1, grids, used);
                continue;
            }
        }
        if *used == grids.len() {
            grids.push(EulerianGrid::new(0.0, 0.0, 0.0, 0.0, 1.0));
        }
        let grid = &mut grids[*used];
        *used += 1;
        let [width, height] = bounds.size();
        grid.nx = width;
        grid.ny = height;
        grid.cell_size = lattice.cell_size;
        grid.lon_min = lattice.origin[0] + bounds.min[0] as f64 * lattice.cell_size;
        grid.lat_min = lattice.origin[1] + bounds.min[1] as f64 * lattice.cell_size;
        grid.clear_cells();
        for sample in region {
            let index = grid.grid_index(
                sample.cell[0] - bounds.min[0],
                sample.cell[1] - bounds.min[1],
            );
            grid.grid[index] += sample.weight;
        }
    }
}
