# Design

The desk uses the look of Arthara's own app: a cool grey ground, white cards with a thin outline, one blue accent, and numbers in a monospace face. Every token lives at the top of `public/style.css`. Use a token; never type a new colour, size or radius into a rule.

## Rules

1. **One accent.** `--accent` (#007198) marks what you can press, the current choice, focus and links. Nothing else is blue except data.
2. **Green and red mean up and down, nothing else.** `--up` and `--down` colour a signed number or a bar that went up or down. Never use them for buttons, badges, headings or "good" and "bad".
3. **A signed number always shows its sign.** `+9.6%`, `−13.3%` (a real minus, U+2212). Colour follows the sign. Zero has no sign and no colour.
4. **No purple, no gradients on surfaces, no shadows on cards.** A card is `--panel` with a 1px `--card-edge` outline and a 16px radius. The one gradient allowed is the fade under a line chart.
5. **Two typefaces.** Plus Jakarta Sans for words (400 body, 500 values, 600 titles); IBM Plex Mono for figures, axis ticks and small uppercase labels. Figures use tabular numerals so columns line up.
6. **Sizes:** page title 24, card title 15, body 14, meta 13, micro label 11 (mono, uppercase, 0.08em tracking). KPI value 24. Nothing smaller than 11.
7. **Spacing:** 16px card padding and gap between cards, a 48px card header with a 1px rule under it, 28px table and fact rows.
8. **Every number carries its date.** A card's subtitle or a fact's row says what the data is as of. A number without a date does not go on the page.
9. **Money in IDR** with T, B and M: `Rp293B`, `Rp15.1T`. Ratios with ×: `7.3×`. Percentage-point changes in `pp`.
10. **Charts:** the main series in `--data`, a second series in `--ember`, `--gold` or `--teal`. A 1px `--edge-strong` baseline, min and max labels on the left, first and last dates under it. No gridlines, no legends for a single series, no chart titles inside the chart (the micro label above says what it is).
11. **States:** a loading card keeps its height; an error says which call failed and why, in `--down`; an empty panel says so in words.
12. **Words:** plain English, sentence case, no exclamation marks, no emoji. Say what a number is ("Foreign net, 20 sessions"), not a code ("FNB20").
13. **Footer** always says "Not investment advice" and where the data came from.

## Layout

| Row | What |
|---|---|
| Top bar (sticky) | brand left; search box (code, name or theme) and All tickers right |
| Recent | recent tickers as chips |
| Hero | code and board, company name, industry, sector, themes (accent chips), main index lists; price, today's change, close date, 52-week range bar |
| Key figures | market cap, the company's own valuation multiple first and marked main, then enterprise value (never for a bank) and two other multiples, ROE, dividend yield, beta; a figure that does not apply says why |
| Tabs (sticky) | Overview · Technicals · Sector · Flow & ownership · Financials · Valuation · Macro · Company · Signals · The view; one panel at a time, loaded when opened |
| Panel | cards on a 12-column grid: a wide chart card (8) beside a facts card (4), then pairs (6 and 6, or 7 and 5) |

Under 1,100px cards go one across and the key figures four across; under 560px two across. Line charts take a hover read-out of the date and values. A tab loads with skeleton rows that hold its height.
