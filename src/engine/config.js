// Reglas del perfil "medio". Los pesos son fracciones del dinero total.
export const MEDIUM = {
  safe: 'SGOV', // ETF de deuda de EE.UU. a 0-3 meses
  core: { VTI: 0.35, VXUS: 0.10 }, // ETFs: todo EE.UU. y resto del mundo
  stocks: [
    'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'JPM', 'BAC', 'V', 'MA',
    'JNJ', 'UNH', 'LLY', 'MRK', 'PFE', 'PG', 'KO', 'PEP', 'WMT', 'COST',
    'HD', 'MCD', 'XOM', 'CVX', 'CAT', 'HON', 'DIS', 'CSCO', 'ORCL', 'TXN',
  ],
  stockSlots: 3,
  stockWeight: 0.05, // máximo por empresa
  trendDays: 200,
  trendBuffer: 0.01, // margen para no entrar y salir a cada rato
  maxVolatility: 0.45,
  driftBand: 0.25, // rebalancea si se desvía más de 25% de su objetivo
  minOrder: 1, // mínimo de Alpaca, en dólares
  cashCushion: 0.01,
  maxDrawdown: 0.10, // freno: deja de comprar
};

// Plan principal. Ver strong.js.
export const STRONG = {
  plan: 'strong',
  safe: null,
  core: { SPY: 0.5 },
  stocks: MEDIUM.stocks,
  stockSlots: 5,
  stockWeight: 0.1,
  driftBand: 0.25,
  minOrder: 1,
  cashCushion: 0.01,
  maxDrawdown: 0.25, // con la bolsa entera caer 10% es normal; un freno más corto la dejaría fuera casi siempre
};

// La IA escoge empresas y cantidades; estos son los límites que no puede romper. Ver judge.js.
export const AI = {
  plan: 'ai',
  safe: 'SGOV',
  core: { SPY: 1 },
  stocks: [...MEDIUM.stocks,
    'AVGO', 'TSLA', 'AMD', 'NFLX', 'CRM', 'INTC', 'QCOM', 'IBM', 'PLTR', 'UBER',
    'BRK.B', 'GS', 'WFC', 'ABBV', 'TMO', 'GE', 'BA', 'NEE', 'LIN', 'VZ'],
  stockWeight: 0.2,
  minOrder: 1,
  cashCushion: 0.01,
  maxDrawdown: 0.25,
};

export const NAMES = {
  SPY: 'S&P 500',
  SGOV: 'Deuda de EE.UU. a corto plazo', VTI: 'Bolsa completa de EE.UU.', VXUS: 'Bolsas del resto del mundo',
  AAPL: 'Apple', MSFT: 'Microsoft', GOOGL: 'Alphabet (Google)', AMZN: 'Amazon', NVDA: 'Nvidia', META: 'Meta',
  JPM: 'JPMorgan', BAC: 'Bank of America', V: 'Visa', MA: 'Mastercard', JNJ: 'Johnson & Johnson',
  UNH: 'UnitedHealth', LLY: 'Eli Lilly', MRK: 'Merck', PFE: 'Pfizer', PG: 'Procter & Gamble', KO: 'Coca-Cola',
  PEP: 'PepsiCo', WMT: 'Walmart', COST: 'Costco', HD: 'Home Depot', MCD: "McDonald's", XOM: 'ExxonMobil',
  CVX: 'Chevron', CAT: 'Caterpillar', HON: 'Honeywell', DIS: 'Disney', CSCO: 'Cisco', ORCL: 'Oracle', TXN: 'Texas Instruments',
  AVGO: 'Broadcom', TSLA: 'Tesla', AMD: 'AMD', NFLX: 'Netflix', CRM: 'Salesforce', INTC: 'Intel', QCOM: 'Qualcomm', IBM: 'IBM',
  PLTR: 'Palantir', UBER: 'Uber', 'BRK.B': 'Berkshire Hathaway', GS: 'Goldman Sachs', WFC: 'Wells Fargo', ABBV: 'AbbVie',
  TMO: 'Thermo Fisher', GE: 'GE Aerospace', BA: 'Boeing', NEE: 'NextEra Energy', LIN: 'Linde', VZ: 'Verizon',
};

export const symbolsOf = (c) => [c.safe, ...Object.keys(c.core), ...c.stocks].filter(Boolean);
export const maxWeight = (c, s) => (s === c.safe ? 1 : c.core[s] ?? (c.stocks.includes(s) ? c.stockWeight : 0));
