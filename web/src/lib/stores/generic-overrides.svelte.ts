import { createDefaultScenario } from "../scenario/settings";

export interface GenericOverrides {
    windFactor: number;
    windDeflection: number;
}

export const genericOverrides: GenericOverrides = $state(createDefaultScenario().generic);
