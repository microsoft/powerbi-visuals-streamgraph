/*
 *  Power BI Visualizations
 *
 *  Copyright (c) Microsoft Corporation
 *  All rights reserved.
 *  MIT License
 *
 *  Permission is hereby granted, free of charge, to any person obtaining a copy
 *  of this software and associated documentation files (the ""Software""), to deal
 *  in the Software without restriction, including without limitation the rights
 *  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *  copies of the Software, and to permit persons to whom the Software is
 *  furnished to do so, subject to the following conditions:
 *
 *  The above copyright notice and this permission notice shall be included in
 *  all copies or substantial portions of the Software.
 *
 *  THE SOFTWARE IS PROVIDED *AS IS*, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 *  THE SOFTWARE.
 */
import powerbi from "powerbi-visuals-api";

// powerbi.extensibility.utils.formatting
import {valueFormatter} from "powerbi-visuals-utils-formattingutils";

import DataViewValueColumn = powerbi.DataViewValueColumn;
import DataViewCategorical = powerbi.DataViewCategorical;
import DataViewCategoryColumn = powerbi.DataViewCategoryColumn;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import PrimitiveValue = powerbi.PrimitiveValue;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;
import ILocalizationManager = powerbi.extensibility.ILocalizationManager;

const HighlightedValueDisplayName: string = "Visual_Tooltips_Highlighted";
const VisualTooltipsValues: string = "Visual_Values";
const DefaultSeriesIndex: number = 0;
export const TooltipsRoleName: string = "Tooltips";

export interface TooltipSeriesDataItem {
    value?: any;
    highlightedValue?: any;
    metadata: DataViewValueColumn;
}

export const CategoryRoleName: string = "Category";
export const ValuesRoleName: string = "Y";

function hasTooltipsRole(column: DataViewMetadataColumn | undefined): boolean {
    return !!column?.roles?.[TooltipsRoleName];
}

// A column can be in the Tooltips bucket and also in a chart bucket; only tooltip-only columns are excluded from the chart
function isTooltipOnlyColumn(column: DataViewMetadataColumn | undefined, chartRoleName: string): boolean {
    return hasTooltipsRole(column) && !column?.roles?.[chartRoleName];
}

export function getChartValueColumns(values: DataViewValueColumn[] | undefined): DataViewValueColumn[] {
    return values?.filter(v => !isTooltipOnlyColumn(v.source, ValuesRoleName)) ?? [];
}

export function getChartCategoryColumn(categorical: DataViewCategorical | undefined): DataViewCategoryColumn | null {
    const categories: DataViewCategoryColumn[] = categorical?.categories ?? [];
    return categories.find(c => c.source.roles?.[CategoryRoleName])
        ?? categories.find(c => !hasTooltipsRole(c.source))
        ?? null;
}

export function hasTooltipFields(dataViewCat: DataViewCategorical | undefined): boolean {
    return !!(dataViewCat?.categories?.some(c => hasTooltipsRole(c.source))
        || dataViewCat?.values?.some(v => hasTooltipsRole(v.source)));
}

function createTooltipBucketItems(
    dataViewCat: DataViewCategorical,
    seriesIndex: number,
    categoryIndex: number): VisualTooltipDataItem[] {

    const items: VisualTooltipDataItem[] = [];
    if (categoryIndex === undefined || categoryIndex < 0) {
        return items;
    }

    const add = (column: DataViewMetadataColumn, value: PrimitiveValue): void => {
        if (value === null || value === undefined) {
            return;
        }
        items.push({
            displayName: column.displayName,
            value: getFormattedValue(column, value)
        });
    };

    dataViewCat.categories
        ?.filter((c: DataViewCategoryColumn) => hasTooltipsRole(c.source))
        .forEach(c => add(c.source, c.values?.[categoryIndex]));

    // With a Series field, each tooltip measure is repeated per series; show only the hovered series'
    // A null group name can be the blank member of a Series field, so detect the Series field separately
    const hasSeriesField: boolean = !!dataViewCat.values?.source
        || !!dataViewCat.values?.some(v => v.source.groupName !== undefined);
    const currentGroupName: PrimitiveValue = getChartValueColumns(dataViewCat.values)[seriesIndex]?.source?.groupName;
    dataViewCat.values
        ?.filter(v => hasTooltipsRole(v.source))
        .filter(v => !hasSeriesField || v.source.groupName === currentGroupName)
        .forEach(v => add(v.source, v.values?.[categoryIndex]));

    return items;
}

/**
 * Builds tooltip items. When the Tooltips bucket is populated, only its fields are returned
 * (resolved for the given category index); otherwise the default series tooltip is returned.
 */
export function createTooltipInfo(
    dataViewCat: DataViewCategorical,
    localizationManager: ILocalizationManager,
    seriesIndex?: number,
    categoryIndex?: number): VisualTooltipDataItem[] {

    seriesIndex = seriesIndex ?? DefaultSeriesIndex;

    if (hasTooltipFields(dataViewCat)) {
        return createTooltipBucketItems(dataViewCat, seriesIndex, categoryIndex);
    }

    return createDefaultTooltipInfo(dataViewCat, localizationManager, seriesIndex);
}

export function createDefaultTooltipInfo(
    dataViewCat: DataViewCategorical,
    localizationManager: ILocalizationManager,
    seriesIndex: number = DefaultSeriesIndex): VisualTooltipDataItem[] {

    const seriesSource: TooltipSeriesDataItem[] = [];
    let valuesSource: DataViewMetadataColumn = undefined;

    if (dataViewCat && dataViewCat.values) {
        valuesSource = dataViewCat.values.source;
        const seriesColumns = getChartValueColumns(dataViewCat.values);

        if (seriesColumns.length > 0) {
            const valueColumn: DataViewValueColumn = seriesColumns[seriesIndex],
                isAutoGeneratedColumn: boolean = !!(valueColumn
                    && valueColumn.source
                    && (valueColumn.source as any).isAutoGeneratedColumn);

            if (!isAutoGeneratedColumn) {
                seriesSource.push({
                    value: null,
                    highlightedValue: undefined,
                    metadata: valueColumn
                });
            }
        }
    }

    return createTooltipData(valuesSource, seriesSource, localizationManager);
}

export function createTooltipData(
    valuesSource: DataViewMetadataColumn,
    seriesValues: TooltipSeriesDataItem[],
    localizationManager: ILocalizationManager): VisualTooltipDataItem[] {

    const items: VisualTooltipDataItem[] = [];

    if (valuesSource) {
        // Dynamic series value
        let dynamicValue: string;

        if (seriesValues.length > 0) {
            const dynamicValueMetadata: DataViewMetadataColumn = seriesValues[0].metadata.source;

            dynamicValue = getFormattedValue(
                valuesSource,
                dynamicValueMetadata.groupName);
        }

        items.push({
            displayName: valuesSource.displayName,
            value: dynamicValue
        });
    }

    for (let index: number = 0; index < seriesValues.length; index++) {
        const seriesData: TooltipSeriesDataItem = seriesValues[index];

        if (seriesData && seriesData.metadata) {
            const seriesMetadataColumn: DataViewMetadataColumn = seriesData.metadata.source,
                value: any = seriesData.value,
                highlightedValue: any = seriesData.highlightedValue;

            if (value || value === 0) {
                const formattedValue: string = getFormattedValue(
                    seriesMetadataColumn,
                    value);

                items.push({
                    displayName: seriesMetadataColumn.displayName,
                    value: formattedValue
                });
            }

            if (highlightedValue || highlightedValue === 0) {
                const formattedHighlightedValue: string = getFormattedValue(
                    seriesMetadataColumn,
                    highlightedValue);

                items.push({
                    displayName: localizationManager.getDisplayName(HighlightedValueDisplayName),
                    value: formattedHighlightedValue
                });
            }

            if (seriesData.metadata.values) {
                let valuesList: string;
                if (seriesData.metadata.highlights)
                    valuesList = seriesData.metadata.highlights.filter(d => d === null ? false : true).join(" ");
                else
                    valuesList = seriesData.metadata.values.join(" ");
                items.push({
                    displayName: localizationManager.getDisplayName(VisualTooltipsValues),
                    value: valuesList
                });
            }
        }
    }

    return items;
}

export function getFormattedValue(column: DataViewMetadataColumn, value: any): string {
    const formatString: string = getFormatStringFromColumn(column);

    return valueFormatter.format(value, formatString);
}

export function getFormatStringFromColumn(column: DataViewMetadataColumn): string {
    if (!column) {
        return null;
    }

    const formatString: string = valueFormatter.getFormatStringByColumn(column, true);

    return formatString || column.format;
}
