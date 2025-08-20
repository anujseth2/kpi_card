import { ChartToTSEvent, ColumnType, getChartContext } from '@thoughtspot/ts-chart-sdk';
import _ from 'lodash';
import numeral from 'numeral';

const visualPropKeyMap = {
  0: 'numberFormat',
  1: 'Variance',
  2: 'bps',
  3: 'Options',
};

let userNumberFormat = '0.0'; 

const userNumberFormatter = (value, format) => {
  return numeral(value).format(format);
};

// ✅ Number formatter with full currency and abbreviations (for KPI and comparison values)
const numberFormatterWithCurrency = (value, format = '') => {
  if (value === null || value === undefined) return '';
  if (!format) return value.toString();
  let formattedValue = numeral(value).format(format);

  const absValue = Math.abs(value);
  if (absValue >= 1000000000) {
    formattedValue = numeral(value / 1000000000).format(format) + 'B';
  } else if (absValue >= 1000000) {
    formattedValue = numeral(value / 1000000).format(format) + 'M';
  } else if (absValue >= 1000) {
    formattedValue = numeral(value / 1000).format(format) + 'K';
  }

  return formattedValue;
};

// ✅ Formatter WITHOUT currency, but controls abbreviation for Change% and BPS
const numberFormatterNoCurrency = (value, format = '', isChangeOrBps = false) => {
  if (value === null || value === undefined) return '';
  if (!format) return value.toString();

  let formattedValue = numeral(value).format(format);

  // Remove currency symbols, keeping decimal precision
  formattedValue = formattedValue.replace(/[^0-9.,-]/g, '');

  const absValue = Math.abs(value);
  if (!isChangeOrBps) {
    if (absValue >= 1000000000) {
      formattedValue = numeral(value / 1000000000).format(format) + 'B';
    } else if (absValue >= 1000000) {
      formattedValue = numeral(value / 1000000).format(format) + 'M';
    } else if (absValue >= 1000) {
      formattedValue = numeral(value / 1000).format(format) + 'K';
    }
  }

  return formattedValue;
};

function getDataForColumn(column, dataArr) {
  const idx = _.findIndex(dataArr.columns, (colId) => column.id === colId);
  return _.map(dataArr.dataValue, (row) => row[idx]);
}

function calculateKpiValues(chartModel, showVariance) {
  showVariance = chartModel.visualProps.Variance;
  const dataArr = chartModel.data?.[0]?.data ?? [];
  const comparisonDataArr = chartModel.data?.[1]?.data ?? [];

  const measureColumns = _.filter(
    chartModel.columns,
    (col) => col.type === ColumnType.MEASURE
  );

  if (measureColumns.length === 0 || dataArr.length === 0) {
    return { mainKpiValue: 0, measures: [] };
  }

  const configDimensions = chartModel.config?.chartConfig?.[0]?.dimensions ?? [];
  const mainKpiColumn = configDimensions.find((it) => it.key === 'x');
  const mainKpiColumnId = mainKpiColumn?.columns?.[0]?.id;

  // Aggregate the main KPI value from the primary data set (index 0)
  const mainKpiValue = mainKpiColumnId
    ? _.sum(getDataForColumn(mainKpiColumn.columns[0], dataArr))
    : 0;

  // Aggregate the comparison value from the second data set (index 1)
  const comparisonValue = mainKpiColumnId
    ? _.sum(getDataForColumn(mainKpiColumn.columns[0], comparisonDataArr))
    : 0;

  const variance = (mainKpiValue == null || comparisonValue == null) ? null : mainKpiValue - comparisonValue;
  const change = showVariance
    ? mainKpiValue - comparisonValue
    : comparisonValue !== 0 ? ((mainKpiValue - comparisonValue) / Math.abs(comparisonValue)) * 100 : 0;
  const bps = change * 100;

  const comparisonMeasures = [
    {
      label: 'Previous Period', // Static label for the comparison
      value: comparisonValue,
      variance,
      change,
      bps,
    },
  ];

  return { mainKpiValue, measures: comparisonMeasures };
}

function updateKpiContainer(measures, mainKpiValue, format, isVarianceChecked, isBpsChecked) {
  // ✅ Format the Main KPI Value (Always with currency)
  document.getElementById('mainKpiValue').innerText = numberFormatterWithCurrency(mainKpiValue, format);

  const kpiContainer = document.getElementById('kpiMeasures');
  kpiContainer.innerHTML = ''; // Clear previous content

  measures.forEach((measure) => {
    let displayValue;
    let formattedComparisonValue = numberFormatterWithCurrency(measure.value, format);

    if (isVarianceChecked) {
      displayValue = (measure.variance == null) ? '' : numberFormatterWithCurrency(measure.variance, format);
    } else if (isBpsChecked) {
      displayValue = numberFormatterNoCurrency(measure.bps, format, true) + " bps";
    } else {
      displayValue = numberFormatterNoCurrency(measure.change, format, true) + '%';
    }

    // ✅ Correct logic for positive/negative styling
    const changeValue = isVarianceChecked ? measure.variance : isBpsChecked ? measure.bps : measure.change;
    const changeClass = changeValue > 0 ? 'kpi-positive' : 'kpi-negative';
    const arrow = changeValue > 0 ? '↑' : '↓';

    // ✅ Create KPI Measure Row
    const measureDiv = document.createElement('div');
    measureDiv.classList.add('kpi-measure');

    measureDiv.innerHTML = `
      <span class="${changeClass}">${arrow} ${displayValue}</span>
      <span class="comparisonKPIAbsoluteValue">(${formattedComparisonValue})</span>
      <span class="comparisonKPIName">vs. ${measure.label}</span>
    `;

    kpiContainer.appendChild(measureDiv);
  });
}

function insertCustomFont(customFontFaces) {
  customFontFaces.forEach((it) => {
    const font = new FontFace(it.family, `url(${it.url})`);
    document.fonts.add(font);
  });
}

async function render(ctx) {
  const chartModel = await ctx.getChartModel();
  const appConfig = ctx.getAppConfig();

  if (appConfig?.styleConfig?.customFontFaces?.length) {
    insertCustomFont(appConfig.styleConfig.customFontFaces);
  }

  const numberFormat = chartModel.visualProps.numberFormat || userNumberFormat;
  const isVarianceChecked = chartModel.visualProps.Variance || false;
  const isBpsChecked = chartModel.visualProps.bps || false;

  const kpiValues = calculateKpiValues(chartModel);
  updateKpiContainer(kpiValues.measures, kpiValues.mainKpiValue, numberFormat, isVarianceChecked, isBpsChecked);
}

const renderChart = async (ctx) => {
  try {
    ctx.emitEvent(ChartToTSEvent.RenderStart);
    await render(ctx);
  } catch (e) {
    ctx.emitEvent(ChartToTSEvent.RenderError, { hasError: true, error: e });
  } finally {
    ctx.emitEvent(ChartToTSEvent.RenderComplete);
  }
};

(async () => {
  const ctx = await getChartContext({
    getDefaultChartConfig: (chartModel) => {
      const measureColumns = _.filter(
        chartModel.columns,
        (col) => col.type === ColumnType.MEASURE
      );
      const axisConfig = {
        key: 'column',
        dimensions: [
          {
            key: 'x',
            columns: measureColumns.length > 0 ? [measureColumns[0]] : [],
          },
        ],
      };
      return [axisConfig];
    },
    getQueriesFromChartConfig: (chartConfig) => {
      return chartConfig.map((config) => {
        const mainKpiColumn = config.dimensions.find((it) => it.key === 'x');
        const measureColumns = mainKpiColumn?.columns ?? [];

        if (measureColumns.length === 0) {
          return { queryColumns: [] };
        }

        // Return a single query for the main measure
        // ThoughtSpot will automatically handle the time-series comparison
        // based on Liveboard filters and its internal time-series functions.
        return { queryColumns: measureColumns };
      });
    },
    renderChart,
    chartConfigEditorDefinition: [
      {
        key: 'column',
        label: 'Custom Column',
        descriptionText:
          'This chart accepts a single measure. It will automatically compare the selected time period with the previous period.',
        columnSections: [
          {
            key: 'x',
            label: 'Main KPI measure',
            allowAttributeColumns: false,
            allowMeasureColumns: true,
            allowTimeSeriesColumns: true,
            maxColumnCount: 1,
          },
        ],
      },
    ],
    visualPropEditorDefinition: {
      elements: [
        {
          key: 'numberFormat',
          type: 'text',
          defaultValue: '0.0',
          label: 'Number Format',
        },
        {
          key: 'Change%',
          type: 'checkbox',
          defaultValue: true,
          label: 'Show % Change',
        },
        {
          key: 'Variance',
          type: 'checkbox',
          defaultValue: false,
          label: 'Show Variance',
        },
        {
          key: 'bps',
          type: 'checkbox',
          defaultValue: false,
          label: 'Show bps',
        },
      ],
    },
    onPropChange: (propKey, propValue) => {
      if (propKey === 'numberFormat') {
        userNumberFormat = propValue || '0.0';
        renderChart(ctx);
      } else if (propKey === 'Change%' || propKey === 'Variance' || propKey === 'bps') {
        renderChart(ctx);
      } else if (propKey === 'columnOrder' || propKey.startsWith('column')) {
        renderChart(ctx);
      }
    },
  });

  renderChart(ctx);
})();
