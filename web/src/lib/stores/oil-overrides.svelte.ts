import { createDefaultScenario } from "../scenario/settings";

export interface OilOverrides {
    query: string;
    id: string;
    windFactor: number;
    deflectionScheme: "samuels" | "constant"
    windDeflection: number | null;
    emulOnset: "oil" | "time" | "fraction"
    bullwinkleFrac: number;
    bulltime: number;
}

export const oilOverrides: OilOverrides = $state(createDefaultScenario().oil);
