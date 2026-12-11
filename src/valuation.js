// Which valuation multiple fits which business. Pure: a company row, its valuation row and (sometimes) its segments in,
// one method out. A bank, a property developer and a coal miner are not judged with the same multiple.
// The decision follows the company's business, not only its IDX sector label: the statement template, the industry and,
// where the label is a poor guide, the business segments.

export const MULTIPLE_NAMES = { pb: 'P/B', pe: 'P/E', ev_ebitda: 'EV/EBITDA', ev_sales: 'EV/Sales' };

const METHODS = {
  pb_roe: {
    multiple: 'pb', label: 'P/B, read with return on equity', short: 'P/B with ROE',
    why: 'Loans, deposits and premiums are the business, not financing, so enterprise value means nothing here. P/B shows what you pay for each rupiah of equity; ROE shows how well that equity earns. A low P/B with a low ROE is often deserved.',
  },
  nav_discount: {
    multiple: 'pb', label: 'Discount to net asset value (P/B stands in)', short: 'P/B as the NAV stand-in',
    why: 'A property company is worth its land, buildings and projects, so the usual measure is how far its price sits below net asset value (NAV).',
    note: 'The data has no NAV figure, so P/B stands in for it.',
  },
  holding: {
    multiple: 'pb', label: 'Sum of the parts or discount to NAV (P/B stands in)', short: 'P/B as the sum-of-parts stand-in',
    why: 'A holding company owns stakes in other businesses, so its value is the sum of those stakes, or its price against net asset value. Its own EBITDA or profit mixes very different units.',
    note: 'The desk has no value for each part, so P/B stands in for the sum of the parts.',
  },
  ev_ebitda: {
    multiple: 'ev_ebitda', label: 'EV/EBITDA', short: 'EV/EBITDA',
    why: 'It carries heavy assets and debt, and its profit swings with the cycle. EV/EBITDA compares the whole business, debt included, with cash earnings, so it is fairer than P/E.',
  },
  pe: {
    multiple: 'pe', label: 'P/E', short: 'P/E',
    why: 'Profit is the cleanest guide here. P/E is the price paid for each rupiah of yearly profit.',
  },
  ev_sales: {
    multiple: 'ev_sales', label: 'EV/Sales', short: 'EV/Sales',
    why: 'It has no profit to price, so EV/Sales is used. It compares the whole business, debt included, with what it sells.',
  },
};

const HOLDING_SUBS = new Set(['C311', 'G511', 'G512']); // multi-sector holdings, financial holdings, investment companies
const FINANCIAL_TEMPLATES = new Set(['bank', 'insurance', 'financing', 'securities']);
const FINANCIAL_INDUSTRIES = new Set(['G11', 'G21', 'G31', 'G41']); // banks, consumer financing, investment services, insurance
const EBITDA_INDUSTRIES = { A11: 'oil and gas', A12: 'coal', B11: 'chemicals', B12: 'cement', B15: 'pulp and paper', B14: 'metals', J11: 'transport infrastructure', J31: 'telecom', J32: 'telecom tower', J41: 'utility' };
const EBITDA_SUBS = { D232: 'plantation' };
const TECH_SECTOR = 'I';
// IDX files these as industrials, trading and services; a miner or a mining contractor can sit among them (UNTR).
const SEGMENT_CHECK = /^(C12|C13|C14|C21|C22|C23)$/;
const MINING_WORDS = /\b(coal|min(ing|eral)|gold|nickel|copper|metal|oil|gas|petroleum)/i;
const MINING_SHARE = 50; // percent of segment revenue

/** Does the label leave doubt about the business, so the desk should read the segments? Costs one call. */
export const needsSegments = (company) => SEGMENT_CHECK.test(company?.industry_code || '');

/** The share of gross segment revenue (latest full year, products, parent segments only) that is mining, oil or gas. */
export function miningShare(rows) {
  const ok = (rows || []).filter((r) => r.period_type === 'annual' && r.measure === 'revenue' && (r.axis || 'product') === 'product'
    && !r.parent_segment_id && Number.isFinite(r.value) && r.value > 0); // eliminations are negative and left out
  const period = ok.map((r) => r.period_end).sort().pop();
  const latest = ok.filter((r) => r.period_end === period);
  const total = latest.reduce((a, r) => a + r.value, 0);
  if (!total) return null;
  const mining = latest.filter((r) => MINING_WORDS.test(`${r.name} ${r.segment_id}`)).reduce((a, r) => a + r.value, 0);
  return { share: Math.round((100 * mining) / total), period };
}

const make = (key, basis, group) => {
  const m = METHODS[key];
  return { key, multiple: m.multiple, name: MULTIPLE_NAMES[m.multiple], label: m.label, short: m.short, basis,
    why: group ? `A ${group} business: ${m.why[0].toLowerCase()}${m.why.slice(1)}` : m.why, note: m.note ?? null, standin: Boolean(m.note) };
};

/**
 * One valuation method per company.
 *   holding companies                                          -> sum of the parts / NAV, P/B as the stand-in
 *   banks, insurers, finance companies, brokers (template or industry) -> P/B with ROE, never EV
 *   property (template or industry)                            -> discount to NAV, P/B as the stand-in
 *   coal, oil and gas, chemicals, metals, cement, pulp and paper, telecoms, towers, utilities, plantations, infrastructure template -> EV/EBITDA
 *   an industrial whose segments are mostly mining              -> EV/EBITDA
 *   everything else (consumer, retail, healthcare, industrials, tech with a profit) -> P/E
 * A P/E or EV/EBITDA that cannot be read (a loss) falls back to EV/Sales.
 */
export function chooseMethod({ company = {}, valuation = null, segments = null } = {}) {
  const template = valuation?.template ?? null;
  const ind = company.industry_code, sub = company.sub_industry_code;
  const val = (k) => valuation?.values?.[k]?.value ?? null;
  const basis = [template && `statement template ${template}`, company.industry_name && `industry ${company.industry_name}`].filter(Boolean).join(', ');
  if (HOLDING_SUBS.has(sub)) return make('holding', basis);
  if (FINANCIAL_TEMPLATES.has(template) || FINANCIAL_INDUSTRIES.has(ind)) return make('pb_roe', basis);
  if (template === 'property' || ind === 'H11') return make('nav_discount', basis);

  let key = 'pe', group = null, how = basis;
  const labelled = EBITDA_INDUSTRIES[ind] ?? EBITDA_SUBS[sub] ?? (template === 'infrastructure' ? 'infrastructure' : null);
  const mix = !labelled && segments ? miningShare(segments) : null;
  if (labelled) { key = 'ev_ebitda'; group = labelled; }
  else if (mix && mix.share >= MINING_SHARE) {
    key = 'ev_ebitda'; group = 'mining';
    how = `${basis}; ${mix.share}% of its segment revenue (${mix.period}) is mining, which outweighs its IDX label`;
  }
  const m = make(key, how, group);
  // A multiple that cannot be read: a loss for P/E, negative EBITDA for EV/EBITDA.
  if (valuation && !(val(m.multiple) > 0) && val('ev_sales') > 0) {
    const f = make('ev_sales', how);
    const why = key === 'ev_ebitda' ? 'Its EBITDA is not positive' : 'It lost money over the last 12 months';
    return { ...f, why: `${why}, so ${m.name} cannot be read. EV/Sales is used until that changes.` };
  }
  if (key === 'pe' && val('pe') > 30) m.note = 'The P/E is very high because profit is small against the price; read EV/Sales and the profit trend before trusting it.';
  return m;
}
