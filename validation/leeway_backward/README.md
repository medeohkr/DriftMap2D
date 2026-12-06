# SAR / Leeway backward validation

Compare Proteus SAR with OpenDrift Leeway, using object type 1 from the installed
OpenDrift object table. Both right/left orientations are compared individually
at three points, with the same fixed coefficients and nonzero wind.

```powershell
conda run -n opendrift --no-capture-output python validation/leeway_backward/run.py
conda run -n opendrift python validation/leeway_backward/analyze.py
```

Coefficient perturbations and jibing are disabled for deterministic particle
matching. Both models start uncapsized. Capsizing is enabled with a low threshold
to check that backward transport does not newly capsize particles; OpenDrift's
capsized flags and orientations must remain unchanged at every timestamp.
Only Euler is used because OpenDrift Leeway directly applies Euler position
updates, independent of its advection-scheme setting.

This is not pathwise parity for stochastic jibing or a validation of uncapsizing:
OpenDrift can un-capsize already capsized elements in reverse, while Proteus's
naive backward integration freezes capsize state. Initially capsized elements
are outside the scope of this suite.

See the [shared methodology, options and acceptance criteria](../shared/backward_validation.md).

Verified with OpenDrift 1.14.10: all 3 default comparisons passed;
maximum particle separation was **0.66 m** over 48 hours.
Recorded metrics: [backward_results.json](../shared/backward_results.json).
