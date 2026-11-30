import { createDefaultScenario } from "../scenarioSettings";

export interface GenericOverrides {
    windFactor: number;
    windDeflection: number;
}

export const genericOverrides: GenericOverrides = $state(createDefaultScenario().generic);
