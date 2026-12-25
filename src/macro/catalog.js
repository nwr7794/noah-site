// Every chart on /macro, in the order shown. To add a chart, add an entry here. Nothing else changes.
//
// id       the address: /macro/<id>
// unit     '%' or 'points' (percentage points), 'K' (thousands), 'index' or '$'
// about    what it shows and how to read it, in one or two short sentences
// target   optional. A dashed reference line at this value.
// lines    one or two. More is hard to read on a phone.
//   name     label beside the latest value
//   series   FRED series id. fred.stlouisfed.org/series/<id> describes it.
//   units    FRED does the arithmetic: 'lin' as published (default), 'pc1' change from a year ago in %, 'chg' change
//   daily    true for daily series, so a long range asks for one value a month
//   average  mean of the last n values
//   sum      total of the last n values
//   over     divide by the latest value of this other series, then multiply by `scale`
//   scale    multiply each value
export const GROUPS = [
  { name: 'Inflation', charts: [
    { id: 'cpi', title: 'Consumer prices', unit: '%', target: 2,
      about: 'Change from a year ago. Core leaves out food and energy, so it shows the trend.',
      lines: [{ name: 'Core', series: 'CPILFENS', units: 'pc1' }, { name: 'All items', series: 'CPIAUCNS', units: 'pc1' }] },
    { id: 'pce', title: 'PCE prices', unit: '%', target: 2,
      about: 'Change from a year ago. This is the measure that the Fed targets at 2%.',
      lines: [{ name: 'Core', series: 'PCEPILFE', units: 'pc1' }, { name: 'All items', series: 'PCEPI', units: 'pc1' }] },
    { id: 'breakeven', title: 'Expected inflation', unit: '%', target: 2,
      about: 'What bond prices imply for average inflation over the next 10 years, and for the 5 years that start 5 years from now.',
      lines: [{ name: '10 years', series: 'T10YIE', daily: true }, { name: '5 years, in 5 years', series: 'T5YIFR', daily: true }] },
  ] },
  { name: 'Growth', charts: [
    { id: 'gdp', title: 'Real GDP', unit: '%',
      about: 'Output after inflation. Change from a year ago.',
      lines: [{ name: 'Real GDP', series: 'GDPC1', units: 'pc1' }] },
    { id: 'unemployment', title: 'Unemployment rate', unit: '%',
      about: 'Share of the labor force without a job. It tends to rise fast once it turns up.',
      lines: [{ name: 'Unemployment', series: 'UNRATE' }] },
    { id: 'payrolls', title: 'Jobs added each month', unit: 'K',
      about: 'Average monthly change in payrolls over the last three months, in thousands.',
      lines: [{ name: '3-month average', series: 'PAYEMS', units: 'chg', average: 3 }] },
    { id: 'spending', title: 'Real consumer spending', unit: '%',
      about: 'Spending after inflation. Change from a year ago.',
      lines: [{ name: 'Spending', series: 'PCEC96', units: 'pc1' }] },
    { id: 'sentiment', title: 'Consumer sentiment', unit: 'index',
      about: 'University of Michigan survey. 100 is the level of early 1966.',
      lines: [{ name: 'Sentiment', series: 'UMCSENT' }] },
  ] },
  { name: 'Rates', charts: [
    { id: 'treasuries', title: 'Treasury yields', unit: '%',
      about: 'The 2-year follows expected Fed policy. The 10-year also reflects growth, inflation and supply.',
      lines: [{ name: '10-year', series: 'DGS10', daily: true }, { name: '2-year', series: 'DGS2', daily: true }] },
    { id: 'curve', title: 'Yield curve', unit: 'points', target: 0,
      about: '10-year yield minus 2-year yield. Below zero has often come before a recession.',
      lines: [{ name: '10-year minus 2-year', series: 'T10Y2Y', daily: true }] },
    { id: 'real-yield', title: 'Real 10-year yield', unit: '%',
      about: 'Yield on 10-year inflation-protected Treasuries. Higher real yields usually weigh on gold and long-duration assets.',
      lines: [{ name: 'Real 10-year', series: 'DFII10', daily: true }] },
    { id: 'fed-funds', title: 'Fed funds rate', unit: '%',
      about: 'The overnight rate that the Fed steers.',
      lines: [{ name: 'Fed funds', series: 'DFF', daily: true }] },
  ] },
  { name: 'US government', charts: [
    { id: 'deficit', title: 'Federal balance', unit: '%', target: 0,
      about: 'Receipts minus spending over the last 12 months, as a share of GDP. Below zero is a deficit.',
      lines: [{ name: 'Share of GDP', series: 'MTSDS133FMS', sum: 12, over: 'GDP', scale: 0.1 }] }, // $ millions over $ billions, in %
    { id: 'debt', title: 'Federal debt', unit: '%',
      about: 'Debt held by the public, as a share of GDP.',
      lines: [{ name: 'Share of GDP', series: 'FYGFGDQ188S' }] },
    { id: 'interest', title: 'Interest bill', unit: '%',
      about: 'Federal interest payments as a share of federal receipts.',
      lines: [{ name: 'Share of receipts', series: 'A091RC1Q027SBEA', over: 'FGRECPT', scale: 100 }] },
  ] },
  { name: 'Markets', charts: [
    { id: 'credit', title: 'Junk bond spread', unit: 'points',
      about: 'Extra yield that investors ask for on high-yield bonds. It jumps when they fear defaults. FRED carries only recent years.',
      lines: [{ name: 'Spread', series: 'BAMLH0A0HYM2', daily: true }] },
    { id: 'stocks', title: 'S&P 500', unit: 'index',
      about: 'Closing level, without dividends. FRED carries the last 10 years.',
      lines: [{ name: 'S&P 500', series: 'SP500', daily: true }] },
  ] },
];

export const CHARTS = GROUPS.flatMap((group) => group.charts);
export const RANGES = [['1y', '1 year', 1], ['5y', '5 years', 5], ['10y', '10 years', 10], ['max', 'All', 100]];
