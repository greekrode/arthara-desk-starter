// Which outside series move which kind of business. Each Arthara theme (GET /v1/themes) gets its drivers and the reason
// they matter; a company without a theme falls back to rules on its IDX-IC industry code. Any /v1/macro/series id works:
// edit these tables to change what the Macro tab shows. The tab then measures how closely the stock actually moved with each.

const FX = 'fx.jisdor';
const RATE = 'id.policy_rate';
const Y10 = 'id.gov_bond_yield.10y';
const CPI = 'id.cpi.yoy';
const CONF = 'id.consumer_confidence';
const PMI = 'id.manufacturing_pmi';

export const THEME_DRIVERS = {
  // Commodities and energy
  'coal': [['commodity.coal_newcastle', 'commodity.coal_ici1', FX], 'Coal is sold in dollars at benchmark prices; the rupiah sets what that is worth at home.'],
  'base-metals-tin': [['commodity.copper', 'cn.industrial_production.yoy', FX], 'Metal prices follow Chinese factory demand.'],
  'cpo-palm-oil': [['commodity.palm_oil', 'commodity.brent_crude', FX], 'Palm oil tracks crude through biodiesel demand and is priced in dollars.'],
  'gas-lng-infrastructure': [['commodity.brent_crude', FX, Y10], 'Gas contracts reference oil; the pipes are long-lived assets valued off bond yields.'],
  'gold-miners-jewelry': [['commodity.gold', 'fx.usd_index', FX], 'Gold moves against the US dollar.'],
  'mining-services': [['commodity.coal_newcastle', 'commodity.nickel', FX], 'Contractors earn on how hard miners dig, which follows coal and nickel prices.'],
  'nickel-complex': [['commodity.nickel', 'cn.industrial_production.yoy', FX], 'Nickel prices follow steel and battery demand, mostly Chinese.'],
  'oil-gas': [['commodity.brent_crude', FX, 'fx.usd_index'], 'Oil is priced in dollars off Brent.'],
  'petrochemicals': [['commodity.brent_crude', 'cn.ppi.yoy', FX], 'Feedstock follows crude; selling prices follow Chinese producer prices.'],
  'sugar-rubber-agri': [['id.food_inflation.yoy', 'commodity.palm_oil', FX], 'Farm product prices move with food inflation and dollar crop prices.'],
  // Consumer
  'alcoholic-beverages': [[CPI, 'id.tourist_arrivals', CONF], 'Volumes follow tourism and how freely households spend.'],
  'auto-components': [['id.car_sales', 'id.motorbike_sales', RATE], 'Parts makers sell into new cars and motorbikes, most bought on credit.'],
  'cigarettes': [[CPI, CONF, 'id.retail_sales.yoy'], 'Excise-driven price rises meet household budgets.'],
  'consumer-staples-fmcg': [[CPI, CONF, FX], 'Volume follows household spending; imported inputs follow the rupiah.'],
  'diagnostics-labs': [[CONF, CPI, FX], 'Out-of-pocket health spending follows confidence; equipment is imported.'],
  'education-training': [[CONF, CPI], 'Fees are paid from household budgets.'],
  'fisheries-seafood': [[FX, 'id.exports.yoy', 'id.food_inflation.yoy'], 'Mostly exported, so the rupiah and export demand matter.'],
  'furniture-wood': [[FX, 'id.exports.yoy', 'us.retail_sales.yoy'], 'Exporters to American shoppers: the rupiah and US retail demand.'],
  'healthcare-hospitals': [[CONF, FX, CPI], 'Patient volumes follow confidence; drugs and equipment are imported.'],
  'hotels-leisure': [['id.tourist_arrivals', CONF, RATE], 'Rooms fill with foreign tourists and local leisure spending.'],
  'household-leisure-products': [[CONF, 'id.retail_sales.yoy', FX], 'Discretionary goods follow confidence and retail sales.'],
  'packaged-food-beverage': [[CPI, 'id.food_inflation.yoy', FX], 'Input costs follow food prices and the rupiah; volumes follow inflation.'],
  'personal-care': [[CONF, CPI, FX], 'Spending follows confidence; packaging and ingredients are imported.'],
  'poultry': [['id.food_inflation.yoy', FX, CPI], 'Feed is imported corn and soy, so the rupiah sets costs; selling prices follow food inflation.'],
  'restaurants': [[CONF, 'id.food_inflation.yoy', 'id.retail_sales.yoy'], 'Eating out follows confidence; food costs set margins.'],
  'retail': [['id.retail_sales.yoy', CONF, CPI], 'Sales follow national retail sales and confidence.'],
  'textiles-apparel': [[FX, 'id.exports.yoy', 'us.retail_sales.yoy'], 'Export-led: the rupiah and Western retail demand.'],
  'trading-distribution': [['id.retail_sales.yoy', FX, RATE], 'Distributors move goods into retail on borrowed working capital.'],
  // Digital economy
  'data-center-ai': [['us.gov_bond_yield.10y', Y10, FX], 'Valued on long-dated growth, so global and local yields matter; servers are imported.'],
  'digital-products-distribution': [[CONF, 'id.retail_sales.yoy', CPI], 'Prepaid and voucher volumes follow household spending.'],
  'fintech-payments': [[RATE, 'id.loan_growth.yoy', 'us.gov_bond_yield.10y'], 'Lending margins follow the policy rate; growth stocks follow global yields.'],
  'it-services': [[Y10, 'us.gov_bond_yield.10y', FX], 'Project spending follows corporate budgets and funding costs.'],
  'media-entertainment': [[CONF, 'id.retail_sales.yoy', CPI], 'Advertising budgets follow consumer spending.'],
  'tech-ecommerce': [['us.gov_bond_yield.10y', 'id.retail_sales.yoy', RATE], 'Global growth-stock rates and online spending.'],
  'tech-hardware': [[FX, CONF, PMI], 'Imported components and consumer demand.'],
  // Financials
  'conventional-big-banks': [[RATE, Y10, 'id.loan_growth.yoy'], 'Margins follow the policy rate; bond yields value the book; loan growth drives earnings.'],
  'digital-banks': [[RATE, 'id.loan_growth.yoy', 'us.gov_bond_yield.10y'], 'Funding costs and loan growth, valued like growth stocks.'],
  'insurance': [[Y10, 'id.bond_index', RATE], 'Insurers hold bonds: yields set investment income and asset values.'],
  'multifinance': [[RATE, 'id.car_sales', 'id.motorbike_sales'], 'They fund car and motorbike purchases with borrowed money.'],
  'regional-niche-banks': [[RATE, Y10, 'id.loan_growth.yoy'], 'Margins follow the policy rate and loan growth.'],
  'securities-investment': [[Y10, FX, 'us.vix'], 'Trading volumes and asset values follow risk appetite and yields.'],
  'sharia-banks': [[RATE, 'id.loan_growth.yoy', Y10], 'Financing margins follow the policy rate and credit growth.'],
  // Industrials and transport
  'diversified-holdings': [[FX, Y10, PMI], 'A mix of businesses: the rupiah, rates and factory activity.'],
  'facility-services': [[CPI, PMI], 'Wage-driven costs against client activity.'],
  'ground-transportation': [['id.gasoline_prices', CONF, CPI], 'Fuel costs against passenger demand.'],
  'heavy-equipment': [['commodity.coal_newcastle', PMI, FX], 'Machines are bought by miners and builders when coal and activity are strong.'],
  'marine-offshore': [['commodity.brent_crude', 'commodity.coal_newcastle', FX], 'Vessels serve oil, gas and coal; charters are in dollars.'],
  'office-printing': [[PMI, FX], 'Business activity and imported paper and ink.'],
  'paper-pulp-packaging': [[FX, 'cn.industrial_production.yoy', PMI], 'Pulp is a dollar export sold into Chinese demand.'],
  'plastics-rubber': [['commodity.brent_crude', FX, PMI], 'Resin follows crude; demand follows factories.'],
  'professional-business-services': [[PMI, CONF], 'Client budgets follow business activity.'],
  'shipping-logistics': [['commodity.coal_newcastle', 'commodity.brent_crude', 'id.exports.yoy'], 'Cargo volumes follow coal and exports; fuel follows crude.'],
  'steel-metal-products': [['cn.industrial_production.yoy', PMI, FX], 'Steel prices follow Chinese output; demand follows local factories.'],
  'tourism-aviation': [['id.tourist_arrivals', 'commodity.brent_crude', FX], 'Passengers against jet fuel priced in dollars.'],
  'wire-cable': [['commodity.copper', PMI, FX], 'Copper is the main input, priced in dollars.'],
  // Infrastructure and property
  'building-materials': [[RATE, 'id.house_price.yoy', FX], 'Demand follows housing and mortgage rates.'],
  'cement-building-materials': [[RATE, 'commodity.coal_newcastle', 'id.house_price.yoy'], 'Coal fires the kilns; demand follows building and mortgage rates.'],
  'commercial-landlords': [[Y10, RATE, 'id.tourist_arrivals'], 'Rental assets are valued off bond yields.'],
  'construction-soe': [[Y10, RATE, 'id.cds.5y'], 'State contractors live on government spending and borrowing costs.'],
  'industrial-estate': [[PMI, RATE, FX], 'Land sales follow factory investment.'],
  'ports-airports': [['id.tourist_arrivals', 'id.exports.yoy', Y10], 'Traffic follows trade and tourism; assets are valued off yields.'],
  'property-developers': [[RATE, Y10, 'id.house_price.yoy'], 'Buyers borrow, so mortgage rates and house prices drive sales.'],
  // Internet, power and environment
  'internet-broadband-networks': [[Y10, FX, RATE], 'Long-lived networks valued off yields, with imported equipment.'],
  'telco-towers': [[Y10, FX, RATE], 'Tower leases are bond-like: valued off yields, with dollar costs.'],
  'ev-battery': [['commodity.nickel', 'commodity.copper', FX], 'Battery metals priced in dollars.'],
  'renewables-utilities': [[Y10, 'commodity.coal_newcastle', FX], 'Regulated returns valued off yields; coal and dollars set fuel costs.'],
  'waste-collection-treatment': [[Y10, RATE], 'Contracted cash flows valued off yields.'],
  'wastetoenergy': [[Y10, RATE], 'Contracted cash flows valued off yields.'],
};

// Without a theme (or on a plan without theme data): rules on the IDX-IC industry code, most specific first.
const INDUSTRY_RULES = [
  ['G11', [RATE, Y10, 'id.loan_growth.yoy'], 'Banks: margins follow the policy rate; loan growth drives earnings.'],
  ['G41', [Y10, 'id.bond_index', RATE], 'Insurers hold bonds: yields set investment income.'],
  ['G', [Y10, RATE, FX], 'Financials: funding costs and asset values follow rates.'],
  ['A12', ['commodity.coal_newcastle', 'commodity.coal_ici1', FX], 'Coal: dollar benchmark prices and the rupiah.'],
  ['A1', ['commodity.brent_crude', FX], 'Oil and gas: dollar crude prices.'],
  ['B14', ['commodity.nickel', 'commodity.gold', FX], 'Metals and mining: dollar metal prices.'],
  ['B', [PMI, 'cn.industrial_production.yoy', FX], 'Materials: factory demand at home and in China.'],
  ['D23', ['commodity.palm_oil', FX], 'Plantations: dollar crop prices.'],
  ['D', [CPI, 'id.food_inflation.yoy', FX], 'Staples: inflation and imported inputs.'],
  ['E', [CONF, 'id.retail_sales.yoy', FX], 'Discretionary: confidence and retail sales.'],
  ['F', [CONF, FX], 'Healthcare: spending and imported supplies.'],
  ['H', [RATE, Y10, 'id.house_price.yoy'], 'Property: mortgage rates and house prices.'],
  ['I', ['us.gov_bond_yield.10y', Y10], 'Technology: valued on growth, so yields matter.'],
  ['J', [Y10, FX, RATE], 'Infrastructure: long-lived assets valued off yields.'],
  ['K', ['commodity.brent_crude', 'id.exports.yoy', FX], 'Transport: fuel costs and trade volumes.'],
  ['C', [PMI, FX], 'Industrials: factory activity and the rupiah.'],
];
const DEFAULT = [[Y10, FX], 'No specific rule: the bond yield and the rupiah move most Indonesian stocks.'];

/** The drivers for one company: its theme's when it has one, else its industry's. */
export function driversFor({ theme, themeName, industryCode = '', industry = '' } = {}) {
  if (theme && THEME_DRIVERS[theme]) {
    const [drivers, why] = THEME_DRIVERS[theme];
    return { drivers, why, basis: 'theme', label: themeName || theme };
  }
  const rule = INDUSTRY_RULES.filter(([code]) => industryCode.startsWith(code)).sort((a, b) => b[0].length - a[0].length)[0];
  const [drivers, why] = rule ? [rule[1], rule[2]] : DEFAULT;
  return { drivers, why, basis: rule ? 'industry' : 'default', label: industry || 'Indonesian stocks' };
}

export const MACRO_NAMES = {
  'id.policy_rate': 'BI policy rate', 'id.gov_bond_yield.10y': 'Indonesia 10-year bond yield', 'us.gov_bond_yield.10y': 'US 10-year Treasury yield',
  'fx.jisdor': 'USD/IDR (JISDOR)', 'fx.usd_index': 'US dollar index', 'id.cpi.yoy': 'Inflation, year on year',
  'id.food_inflation.yoy': 'Food inflation, year on year', 'id.consumer_confidence': 'Consumer confidence', 'id.manufacturing_pmi': 'Manufacturing PMI',
  'id.retail_sales.yoy': 'Retail sales, year on year', 'id.loan_growth.yoy': 'Loan growth, year on year', 'id.car_sales': 'Car sales',
  'id.motorbike_sales': 'Motorbike sales', 'id.tourist_arrivals': 'Tourist arrivals', 'id.exports.yoy': 'Exports, year on year',
  'id.house_price.yoy': 'House prices, year on year', 'id.bond_index': 'Composite bond index (ICBI)', 'id.cds.5y': 'Indonesia 5-year CDS',
  'id.gasoline_prices': 'Gasoline prices', 'us.retail_sales.yoy': 'US retail sales, year on year', 'us.vix': 'VIX volatility index',
  'cn.industrial_production.yoy': 'China industrial production, year on year', 'cn.ppi.yoy': 'China producer prices, year on year',
  'commodity.coal_newcastle': 'Newcastle coal', 'commodity.coal_ici1': 'Indonesian Coal Index 1', 'commodity.brent_crude': 'Brent crude',
  'commodity.palm_oil': 'Crude palm oil', 'commodity.nickel': 'Nickel', 'commodity.gold': 'Gold', 'commodity.copper': 'Copper',
};
