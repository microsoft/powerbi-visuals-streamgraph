import powerbi from "powerbi-visuals-api";
import DataViewCategorical = powerbi.DataViewCategorical;
import ILocalizationManager = powerbi.extensibility.ILocalizationManager;

import { createTooltipInfo, getChartCategoryColumn, getChartValueColumns, hasTooltipFields } from "../src/tooltipBuilder";
import { StreamGraphSettingsModel } from "../src/streamGraphSettingsModel";

describe("Tooltips bucket", () => {
    const localizationManager = { getDisplayName: (key: string) => key } as ILocalizationManager;

    const buildCategorical = (withTooltips: boolean): DataViewCategorical => {
        const values: any = [
            {
                source: { displayName: "Sales", queryName: "sales", groupName: "A", roles: { Y: true } },
                values: [10, 20, 30]
            },
            {
                source: { displayName: "Sales", queryName: "sales", groupName: "B", roles: { Y: true } },
                values: [1, 2, 3]
            }
        ];

        if (withTooltips) {
            values.push(
                {
                    source: { displayName: "Profit", queryName: "profit", groupName: "A", roles: { Tooltips: true } },
                    values: [100, 200, 300]
                },
                {
                    source: { displayName: "Profit", queryName: "profit", groupName: "B", roles: { Tooltips: true } },
                    values: [-1, -2, -3]
                }
            );
        }
        values.source = { displayName: "Group", roles: { Series: true } };

        return {
            categories: [
                { source: { displayName: "Month", queryName: "month", roles: { Category: true } }, values: ["Jan", "Feb", "Mar"] },
                ...(withTooltips
                    ? [{ source: { displayName: "Region", queryName: "region", roles: { Tooltips: true } }, values: ["N", "S", "E"] }]
                    : [])
            ] as any,
            values
        };
    };

    it("detects whether the Tooltips bucket is populated", () => {
        expect(hasTooltipFields(buildCategorical(false))).toBe(false);
        expect(hasTooltipFields(buildCategorical(true))).toBe(true);
        expect(hasTooltipFields(undefined)).toBe(false);
    });

    it("returns default tooltip items when the Tooltips bucket is empty", () => {
        const items = createTooltipInfo(buildCategorical(false), localizationManager, 0, 1);

        expect(items.some(item => item.displayName === "Sales")).toBe(false);
        expect(items.some(item => item.displayName === "Group" && item.value === "A")).toBe(true);
    });

    it("returns only Tooltips bucket fields resolved for the hovered point", () => {
        const items = createTooltipInfo(buildCategorical(true), localizationManager, 0, 1);

        expect(items).toEqual([
            { displayName: "Region", value: "S" },
            { displayName: "Profit", value: "200" }
        ]);
    });

    it("resolves tooltip measures of the hovered series", () => {
        const items = createTooltipInfo(buildCategorical(true), localizationManager, 1, 2);

        expect(items.find(item => item.displayName === "Profit")?.value).toBe("-3");
    });

    it("returns no items when the point index is unknown", () => {
        expect(createTooltipInfo(buildCategorical(true), localizationManager, 0)).toEqual([]);
    });

    it("shows tooltips by default in the format settings", () => {
        const settings = new StreamGraphSettingsModel();

        expect(settings.tooltips.show.value).toBe(true);
        expect(settings.cards).toContain(settings.tooltips);
    });

    it("matches tooltip measures to the blank (null) series member", () => {
        const categorical = buildCategorical(true);
        const values: any = categorical.values;
        values[1].source.groupName = null;
        values[3].source.groupName = null;

        expect(createTooltipInfo(categorical, localizationManager, 1, 2).find(i => i.displayName === "Profit")?.value).toBe("-3");
        expect(createTooltipInfo(categorical, localizationManager, 0, 2).find(i => i.displayName === "Profit")?.value).toBe("300");
    });

    it("keeps a measure in the chart when it is in both Y and Tooltips", () => {
        const values: any = [{ source: { displayName: "Sales", roles: { Y: true, Tooltips: true } }, values: [1] }];
        const categorical = { categories: [], values } as DataViewCategorical;

        expect(getChartValueColumns(categorical.values).length).toBe(1);
        expect(getChartValueColumns([{ source: { roles: { Tooltips: true } } } as any]).length).toBe(0);
    });

    it("shows a measure that is in both Y and Tooltips for the hovered series only", () => {
        const categorical = buildCategorical(false);
        const values: any = categorical.values;
        values.forEach((v: any) => v.source.roles = { Y: true, Tooltips: true });

        expect(getChartValueColumns(categorical.values).length).toBe(2);
        expect(createTooltipInfo(categorical, localizationManager, 1, 0)).toEqual([{ displayName: "Sales", value: "1" }]);
    });

    it("shows every tooltip measure when there is no Series field", () => {
        const values: any = [
            { source: { displayName: "Sales", roles: { Y: true } }, values: [10] },
            { source: { displayName: "Profit", roles: { Tooltips: true } }, values: [5] },
            { source: { displayName: "Cost", roles: { Tooltips: true } }, values: [3] }
        ];

        const items = createTooltipInfo({ categories: [], values } as DataViewCategorical, localizationManager, 0, 0);

        expect(items.map(i => i.displayName)).toEqual(["Profit", "Cost"]);
    });

    it("skips null tooltip values and returns no items when all are null", () => {
        const categorical = buildCategorical(true);
        const values: any = categorical.values;
        const categories: any = categorical.categories;
        values[2].values[1] = null;
        categories[1].values[1] = undefined;

        expect(createTooltipInfo(categorical, localizationManager, 0, 1)).toEqual([]);
        expect(createTooltipInfo(categorical, localizationManager, 0, 0).length).toBe(2);
    });

    it("returns no items for an out-of-range category index", () => {
        expect(createTooltipInfo(buildCategorical(true), localizationManager, 0, 99)).toEqual([]);
    });

    it("returns no chart category when only a tooltip-only category exists", () => {
        const categories: any = [{ source: { displayName: "Region", roles: { Tooltips: true } }, values: [] }];

        expect(getChartCategoryColumn({ categories, values: [] as any })).toBeNull();
    });

    it("falls back to a role-less category column", () => {
        const categories: any = [{ source: { displayName: "Month" }, values: [] }];

        expect(getChartCategoryColumn({ categories, values: [] as any })?.source.displayName).toBe("Month");
    });

    it("prefers the Category role column even when it is also in Tooltips", () => {
        const categories: any = [
            { source: { displayName: "Region", roles: { Tooltips: true } }, values: [] },
            { source: { displayName: "Month", roles: { Category: true, Tooltips: true } }, values: [] }
        ];

        expect(getChartCategoryColumn({ categories, values: [] as any })?.source.displayName).toBe("Month");
    });
});
