import { createDefaultScenario } from "../scenario/settings";

export interface ObjectOverrides {
    query: string;
    id: string;
    jibeProbability: number;
    capsizing: boolean;
    capsizeThreshold: number;
    capsizeFraction: number;
    capsizeSigma: number;

}

export const objectOverrides: ObjectOverrides = $state(createDefaultScenario().sar);
