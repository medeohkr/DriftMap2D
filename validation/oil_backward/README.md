# Oil backward validation

Compare Proteus Oil with OpenDrift OpenOil (NOAA), using Generic Medium Crude
from the installed OpenDrift database and matched current/wind fields. Three
points and Euler, RK2 and RK4 give nine deterministic backward comparisons.

```powershell
conda run -n opendrift --no-capture-output python validation/oil_backward/run.py
conda run -n opendrift python validation/oil_backward/analyze.py
```

Both models use 3% unrotated windage. OpenDrift receives evaporation and
emulsification enabled, and its own negative-time guard must freeze them.
Every output must preserve OpenDrift's initial oil mass, evaporated mass and
water fraction; Proteus evaporation/emulsification diagnostics must stay zero.
Weathering percentages are unavailable in the backward web UI and display `-`.

Diffusion, vertical transport, Stokes drift, dispersion and biodegradation are
disabled. The comparison starts with fresh oil, not an attempt to reconstruct
the chemical history of already weathered oil.

See the [shared methodology, options and acceptance criteria](../shared/backward_validation.md).

Verified with OpenDrift 1.14.10: all 9 default comparisons passed;
maximum particle separation was **3.37 m** over 48 hours.
Recorded metrics: [backward_results.json](../shared/backward_results.json).
