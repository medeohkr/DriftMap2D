# Generic backward validation

Compare Proteus Generic Drift with OpenDrift OceanDrift on matched local,
time-varying currents and nonzero 2% windage. Three points and three advection
schemes (Euler, RK2, RK4) give nine deterministic backward comparisons.

```powershell
conda run -n opendrift --no-capture-output python validation/generic_backward/run.py
conda run -n opendrift python validation/generic_backward/analyze.py
```

Defaults are 48 hours backward across the year boundary, 15-minute steps, one
surface particle, zero release radius and no diffusion, vertical motion or
Stokes drift. Current and wind uncertainty are disabled in OpenDrift.

See the [shared methodology, options and acceptance criteria](../shared/backward_validation.md).

Verified with OpenDrift 1.14.10: all 9 default comparisons passed;
maximum particle separation was **2.79 m** over 48 hours.
Recorded metrics: [backward_results.json](../shared/backward_results.json).
