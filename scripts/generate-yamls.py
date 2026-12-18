#!/usr/bin/env python3
"""Generate Telegraph miner YAMLs. English, canonical intents only."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
EX = "https://sadio-exchange-miners.sadiomonro.workers.dev"
RE = "https://sadio-research-miners.sadiomonro.workers.dev"
SE = "https://sadio-security-miners.sadiomonro.workers.dev"
TX = "https://sadio-text-miners.sadiomonro.workers.dev"
REPO = "https://github.com/sadiomonro-boop/telegraph-miners-part2"

def q(name, desc, typ="string"): return ("query", name, typ, desc)
def pp(name, desc, typ="string"): return ("path", name, typ, desc)

# slug, name, description, base_url, docs_url, endpoints, intent_mapping(optional)
# endpoint: path, external_path, method, description, intents, params
M = [
 ("sadio-okx-spot","Sadio OKX Spot Price",
  "Live spot price from OKX public market API (no key). Answers the current USD price of BTC, ETH, SOL, BNB, XRP and other listed pairs. Price is the last traded price in data[0].last for the requested instId such as BTC-USDT (USDT is within tolerance of USD).",
  "https://www.okx.com","https://www.okx.com/docs-v5/en/",
  [("/ticker","/api/v5/market/ticker","GET",
    "Current spot ticker from OKX. Call with instId set to the trading pair: symbol plus -USDT, for example BTC-USDT for BTC, ETH-USDT for ETH, SOL-USDT, BNB-USDT, XRP-USDT. Returns data[0].last (last price), bidPx, askPx, vol24h.",
    ["CRYPTO_PRICE_USD"],[q("instId","Trading pair, symbol plus -USDT, e.g. BTC-USDT, ETH-USDT, SOL-USDT, BNB-USDT, XRP-USDT")])],
  {"CRYPTO_PRICE_USD":{"endpoint":"/ticker","input":{"instId":{"from":"symbol","how":"Upper-case symbol plus -USDT, e.g. BTC becomes BTC-USDT"}},
    "output":{"price_usd":{"path":"data.0.last","how":"Last traded price in USDT, treated as USD"}}}}),
 ("sadio-coinbase-exchange","Sadio Coinbase Exchange Price",
  "Live spot price from Coinbase Exchange public API (no key). Answers the current USD price of BTC, ETH, SOL, BNB, XRP via product ids such as BTC-USD. Price is the top-level price field.",
  "https://api.exchange.coinbase.com","https://docs.cdp.coinbase.com/exchange/docs/welcome",
  [("/ticker","/products/{product_id}/ticker","GET",
    "Current Coinbase Exchange ticker. product_id is symbol plus -USD, for example BTC-USD, ETH-USD, SOL-USD, XRP-USD. Returns price, bid, ask, volume, time.",
    ["CRYPTO_PRICE_USD"],[pp("product_id","Product id, symbol plus -USD, e.g. BTC-USD, ETH-USD, SOL-USD, XRP-USD")])],
  {"CRYPTO_PRICE_USD":{"endpoint":"/ticker","input":{"product_id":{"from":"symbol","how":"Upper-case symbol plus -USD, e.g. BTC becomes BTC-USD"}},
    "output":{"price_usd":{"path":"price","how":"Last traded price in USD"}}}}),
 ("sadio-currency-rates","Sadio Currency Rates FX",
  "Daily mid-market FX rates from the open currency-api dataset (no key). One call returns how many EUR, CAD and SEK one US dollar buys at usd.eur, usd.cad, usd.sek. Do not invert.",
  "https://latest.currency-api.pages.dev","https://github.com/fawazahmed0/exchange-api",
  [("/usd-rates","/v1/currencies/usd.json","GET",
    "Latest USD exchange-rate table. Takes no parameters. Returns {date, usd:{eur, cad, sek, ...}} where each value is how many units of that currency one US dollar buys, e.g. usd.eur=0.932 means 1 USD = 0.932 EUR.",
    ["FX_NOW_EUR","FX_NOW_CAD","FX_NOW_SEK"],[])],
  {f"FX_NOW_{c}":{"endpoint":"/usd-rates","input":{},"output":{"rate":{"path":f"usd.{c.lower()}","how":f"{c} per 1 USD, exactly as returned. Do not invert."}}} for c in ["EUR","CAD","SEK"]}),
 ("sadio-wttr-weather","Sadio Open-Meteo Weather",
  "Current weather via Open-Meteo geocoding plus forecast current conditions (no key), transformed in a Cloudflare Worker. Answers current air temperature in Celsius for a city such as London, Karachi or Tokyo at temperature_c. Slug retained from the first registration; upstream is Open-Meteo.",
  RE,REPO,
  [("/weather","/weather-city","GET",
    "Current weather for a place name. location is a city name such as London, Karachi or Tokyo. Returns temperature_c, humidity_pct, wind_kmh, observed_at and an answer sentence.",
    ["WEATHER_CHECK_TEMPERATURE"],[q("location","City or place name, e.g. London, Karachi, Tokyo")])],
  {"WEATHER_CHECK_TEMPERATURE":{"endpoint":"/weather","input":{"location":{"from":"location","how":"City name only, e.g. London"}},
    "output":{"temperature_c":{"path":"temperature_c","how":"Current temperature in degrees Celsius"}}}}),
 ("sadio-yahoo-stock","Sadio Yahoo Finance Stock Price",
  "Live US equity price from Yahoo Finance chart API (no key). Answers current share price in USD for tickers such as AAPL, MSFT, GOOGL, AMZN, NVDA at chart.result[0].meta.regularMarketPrice.",
  "https://query2.finance.yahoo.com","https://finance.yahoo.com",
  [("/chart","/v8/finance/chart/{ticker}","GET",
    "Yahoo Finance chart quote. ticker is the US stock symbol, e.g. AAPL, MSFT, GOOGL, AMZN, NVDA. Send interval=1d and range=1d. Price is chart.result[0].meta.regularMarketPrice in USD.",
    ["STOCK_PRICE_US_EQUITY"],[pp("ticker","US stock ticker, e.g. AAPL, MSFT, GOOGL, AMZN, NVDA"),q("interval","Always 1d"),q("range","Always 1d")])],
  {"STOCK_PRICE_US_EQUITY":{"endpoint":"/chart","input":{"ticker":{"from":"ticker","how":"Upper-case ticker, e.g. AAPL"},"interval":{"from":"const","value":"1d"},"range":{"from":"const","value":"1d"}},
    "output":{"price_usd":{"path":"chart.result.0.meta.regularMarketPrice","how":"Regular market price in USD"}}}}),
 # ---- worker exchange ----
 ("sadio-multichain-gas","Sadio Multi-Chain Gas Price",
  "Live gas price in gwei for ethereum, polygon, base, arbitrum, optimism, bnb and avalanche, read from public JSON-RPC nodes with fallbacks and returned as answer-shaped JSON.",
  EX,REPO,
  [("/gas-price","/gas-price","GET","Current gas price for a chain. chain is one of ethereum, polygon, base, arbitrum, optimism, bnb, avalanche. Returns chain, gas_price_gwei, gas_price_wei, answer, as_of.",
    ["GAS_PRICE_GENERAL"],[q("chain","Chain name: ethereum, polygon, base, arbitrum, optimism, bnb or avalanche")])],
  {"GAS_PRICE_GENERAL":{"endpoint":"/gas-price","input":{"chain":{"from":"chain","how":"Lower-case chain name"}},
    "output":{"chain":{"path":"chain"},"gas_price_gwei":{"path":"gas_price_gwei"},"as_of":{"path":"as_of"}}}}),
 ("sadio-stellar-horizon","Sadio Stellar Horizon",
  "Stellar network intelligence from Horizon: account XLM and asset balances, and transaction confirmation status by hash.",
  EX,REPO,
  [("/account","/stellar","GET","Stellar account balance. address is a Stellar public key starting with G. Returns balance in XLM plus all asset balances and an answer sentence.",
    ["WALLET_BALANCE_CHECK_GENERAL"],[q("address","Stellar account public key, starts with G, 56 characters")]),
   ("/transaction","/stellar","GET","Stellar transaction lookup. tx_hash is the 64-hex Stellar transaction hash. Returns status confirmed/failed, ledger, source account, fee.",
    ["ONCHAIN_TX_LOOKUP_GENERAL"],[q("tx_hash","Stellar transaction hash, 64 hex characters")])],
  None),
 ("sadio-tzkt-tezos","Sadio TzKT Tezos",
  "Tezos network intelligence from TzKT: account XTZ balance and transaction status by operation hash.",
  EX,REPO,
  [("/account","/tezos","GET","Tezos account balance. address starts with tz1/tz2/tz3/KT1. Returns balance in XTZ and an answer sentence.",
    ["WALLET_BALANCE_CHECK_GENERAL"],[q("address","Tezos address starting tz1, tz2, tz3 or KT1")]),
   ("/transaction","/tezos","GET","Tezos transaction lookup by operation hash (starts with o). Returns status, level, sender, target, amount in XTZ.",
    ["ONCHAIN_TX_LOOKUP_GENERAL"],[q("tx_hash","Tezos operation hash starting with o")])],
  None),
 ("sadio-coinpaprika-market","Sadio CoinPaprika Market Data",
  "Crypto market data from CoinPaprika: USD price, market cap, 24h volume, rank and supply for BTC, ETH, SOL, BNB, XRP and other assets.",
  EX,REPO,
  [("/market","/coinpaprika","GET","Crypto asset market data. symbol is BTC, ETH, SOL, BNB, XRP etc. Returns price_usd, market_cap_usd, volume_24h_usd, rank, supply and an answer sentence.",
    ["FINANCIAL_DATA_GENERAL","CRYPTO_PRICE_USD"],[q("symbol","Asset symbol, e.g. BTC, ETH, SOL, BNB, XRP")])],
  {"CRYPTO_PRICE_USD":{"endpoint":"/market","input":{"symbol":{"from":"symbol","how":"Upper-case symbol"}},
     "output":{"price_usd":{"path":"price_usd"}}},
   "FINANCIAL_DATA_GENERAL":{"endpoint":"/market","input":{"symbol":{"from":"asset","how":"Upper-case asset symbol"}},
     "output":{"asset":{"path":"asset"},"market_cap_usd":{"path":"market_cap_usd"},"volume_24h_usd":{"path":"volume_24h_usd"},"as_of":{"path":"as_of"}}}}),
 ("sadio-manifold-events","Sadio Manifold Event Markets",
  "Prediction-market event outcome intelligence from Manifold Markets: search markets by topic and read probability or resolution.",
  EX,REPO,
  [("/events","/manifold","GET","Search Manifold prediction markets. event is the topic or question keywords. Returns top market probability or resolution, close time and URLs.",
    ["EVENT_OUTCOME_RESOLUTION_GENERAL"],[q("event","Event topic or keywords, e.g. bitcoin, election, AI")])],None),
 ("sadio-kalshi-events","Sadio Kalshi Event Markets",
  "Regulated event-contract intelligence from Kalshi public API: open markets matching a topic with last price in cents and close time.",
  EX,REPO,
  [("/events","/kalshi","GET","Open Kalshi markets matching a topic. event is a keyword. Returns market titles, last price, yes bid/ask, close times.",
    ["EVENT_OUTCOME_RESOLUTION_GENERAL"],[q("event","Event keyword, e.g. bitcoin, fed, election")])],None),
 ("sadio-stablecoin-supply","Sadio Stablecoin Supply",
  "Stablecoin circulating supply, peg price and per-chain breakdown from DefiLlama stablecoins data for USDT, USDC, DAI and others. Supply and peg data, honestly labelled not a reserve attestation.",
  EX,REPO,
  [("/supply","/stablecoin-supply","GET","Stablecoin circulating supply. token is USDT, USDC, DAI etc. Returns total_supply in USD, peg price, largest chains and an answer sentence.",
    ["TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL"],[q("token","Stablecoin symbol, e.g. USDT, USDC, DAI")])],
  {"TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL":{"endpoint":"/supply","input":{"token":{"from":"token","how":"Upper-case stablecoin symbol"}},
     "output":{"total_supply":{"path":"total_supply"}}}}),
 ("sadio-yield-rates","Sadio DeFi Yield Rates",
  "DeFi yield pool APY from DefiLlama yields: filter by project, symbol and chain, ranked by TVL, with base APY and TVL.",
  EX,REPO,
  [("/yields","/yield-rates","GET","DeFi yield pools. project e.g. lido or aave, symbol e.g. STETH or USDC, chain e.g. Ethereum. Returns supply_apy of the largest matching pool plus alternatives.",
    ["CRYPTO_YIELD_RATE_GENERAL"],[q("project","Protocol/project name, e.g. lido, aave"),q("symbol","Token symbol, e.g. STETH, USDC, ETH"),q("chain","Chain name, e.g. Ethereum, Solana, Base")])],
  {"CRYPTO_YIELD_RATE_GENERAL":{"endpoint":"/yields","input":{"project":{"from":"project"},"symbol":{"from":"symbol"},"chain":{"from":"chain"}},
     "output":{"supply_apy":{"path":"supply_apy"}}}}),
 ("sadio-dex-liquidity","Sadio DEX Liquidity Depth",
  "DEX liquidity depth from DexScreener: deepest pair for a token or pair search with liquidity USD, 24h volume and price across chains.",
  EX,REPO,
  [("/liquidity","/dex-liquidity","GET","Deepest DEX liquidity for a token/pair. pool is a token symbol, pair or contract search term, e.g. USDC, WETH, PEPE. Returns liquidity_usd of the deepest pair plus alternatives.",
    ["LIQUIDITY_DEPTH_VERIFY_GENERAL"],[q("pool","Token symbol or pair search term, e.g. USDC, WETH"),q("chain","Optional chain name, e.g. ethereum, solana, base")])],
  {"LIQUIDITY_DEPTH_VERIFY_GENERAL":{"endpoint":"/liquidity","input":{"pool":{"from":"pool"},"chain":{"from":"chain"}},
     "output":{"liquidity_usd":{"path":"liquidity_usd"}}}}),
 ("sadio-beacon-validator","Sadio Ethereum Beacon Validator",
  "Ethereum validator effective balance and status from a public beacon node head state by validator index.",
  EX,REPO,
  [("/validator","/beacon-validator","GET","Ethereum validator status. validator_index is the numeric validator index. Returns effective_balance in ETH, actual balance, status, pubkey.",
    ["VALIDATOR_PERFORMANCE_VERIFY_GENERAL"],[q("validator_index","Numeric Ethereum validator index, e.g. 1, 123456","integer")])],
  {"VALIDATOR_PERFORMANCE_VERIFY_GENERAL":{"endpoint":"/validator","input":{"validator_index":{"from":"validator_index"}},
     "output":{"effective_balance":{"path":"effective_balance"}}}}),
 ("sadio-mempool-mining","Sadio Bitcoin Mining Hashprice",
  "Bitcoin mining intelligence from mempool.space: block height, network hashrate and estimated hashprice in sats and USD per PH per day from block subsidy.",
  EX,REPO,
  [("/mining","/mempool-mining","GET","Bitcoin mining snapshot. Takes no required parameters. Returns block_height, hashrate_eh_s, hashprice_sats_per_ph_day, hashprice_usd_per_ph_day and methodology in the answer.",
    ["MINING_HASHPRICE_VERIFY_GENERAL"],[])],None),
 ("sadio-blockstream-bitcoin","Sadio Blockstream Bitcoin",
  "Bitcoin intelligence from Blockstream: address BTC balance with funded/spent totals, and transaction confirmation status by txid.",
  EX,REPO,
  [("/address","/bitcoin","GET","Bitcoin address balance. address is a BTC address. Returns balance in BTC, funded/spent totals, transaction count.",
    ["WALLET_BALANCE_CHECK_GENERAL"],[q("address","Bitcoin address")]),
   ("/transaction","/bitcoin","GET","Bitcoin transaction lookup. tx_hash is the 64-hex txid. Returns confirmed/pending, block height, total output BTC, fee sats.",
    ["ONCHAIN_TX_LOOKUP_GENERAL"],[q("tx_hash","Bitcoin txid, 64 hex characters")])],None),
 # ---- research ----
 ("sadio-europepmc-academic","Sadio Europe PMC Academic Search",
  "Scholarly paper search over Europe PMC (life sciences and biomedicine): titles, journals, years, DOIs and total matches for a research query.",
  RE,REPO,
  [("/search","/academic-search","GET","Search scholarly papers. query is the research topic. Returns answer with top papers, paper_titles, dois, total_matches.",
    ["ACADEMIC_SEARCH_GENERAL"],[q("query","Research topic or keywords, e.g. CRISPR gene editing")])],None),
 ("sadio-datacite-research","Sadio DataCite Research Search",
  "Research output search over DataCite DOI registry: datasets, papers and other registered outputs with DOIs, publishers and years.",
  RE,REPO,
  [("/search","/datacite","GET","Search DataCite registered research outputs. question is the topic. Returns answer, source_count, DOI sources and top items.",
    ["RESEARCH_QUERY_GENERAL"],[q("question","Research question or topic keywords")])],None),
 ("sadio-openlibrary-research","Sadio Open Library Book Research",
  "Book research over Open Library: titles, authors, first publication year and edition counts for a topic or title search.",
  RE,REPO,
  [("/search","/openlibrary","GET","Search books. question is a topic, title or author. Returns answer with top books, source_count and sources.",
    ["RESEARCH_QUERY_GENERAL"],[q("question","Book topic, title or author keywords")])],None),
 ("sadio-wikipedia-search","Sadio Wikipedia Search and Summary",
  "Web search and question answering over English Wikipedia: ranked articles with snippets plus the lead summary extract of the top article, with source URLs.",
  RE,REPO,
  [("/search","/wikipedia","GET","Search Wikipedia and summarise the top article. query is the topic or question. Returns answer extract, sources and ranked results.",
    ["WEB_SEARCH_GENERAL","QUESTION_ANSWERING_GENERAL"],[q("query","Topic or question, e.g. Bitcoin, photosynthesis")])],None),
 ("sadio-world-news-rss","Sadio World News Headlines",
  "World news headlines and topic search aggregated live from BBC World, Al Jazeera and DW English RSS feeds, ranked by topic match with source URLs.",
  RE,REPO,
  [("/news","/news","GET","Latest world news matching a topic. query or topic is keywords, e.g. climate, Ukraine, bitcoin. Returns headlines, urls, top_headline and an answer summary.",
    ["NEWS_SEARCH_GENERAL","NEWS_HEADLINES_GENERAL"],[q("query","News topic keywords, e.g. climate, Ukraine, bitcoin")])],None),
 ("sadio-gbif-species","Sadio GBIF Species Taxonomy",
  "Species taxonomy lookup from GBIF: scientific name, rank, status and full classification with match confidence for a species name.",
  RE,REPO,
  [("/species","/species","GET","GBIF species match. question is a species common or scientific name, e.g. Panthera leo. Returns classification, confidence and GBIF source URL.",
    ["RESEARCH_QUERY_GENERAL"],[q("question","Species name, scientific or common, e.g. Panthera leo")])],None),
 ("sadio-fda-drug-label","Sadio openFDA Drug Labels",
  "Drug label intelligence from openFDA: brand and generic names, manufacturer, purpose and warnings for a drug brand search. Healthcare and life-sciences mission.",
  RE,REPO,
  [("/drug","/drug-label","GET","Search openFDA drug labels by brand name. question is the drug brand, e.g. aspirin, ibuprofen. Returns labels with purpose and warnings.",
    ["RESEARCH_QUERY_GENERAL"],[q("question","Drug brand name, e.g. aspirin")])],None),
 ("sadio-clinical-trials","Sadio ClinicalTrials.gov Search",
  "Clinical trial search from ClinicalTrials.gov: NCT ids, titles, status, phases and sponsors for a condition, with total study count.",
  RE,REPO,
  [("/trials","/clinical-trials","GET","Search clinical trials by condition. query is a condition, e.g. diabetes, asthma. Returns studies with NCT ids, status, phase, sponsor and total_matches.",
    ["ACADEMIC_SEARCH_GENERAL"],[q("query","Medical condition, e.g. diabetes")])],None),
 ("sadio-eonet-events","Sadio NASA EONET Natural Events",
  "Open natural events from NASA EONET: severe storms, wildfires, volcanoes and other active events with dates and coordinates, honestly labelled as a global feed.",
  RE,REPO,
  [("/events","/natural-events","GET","Open NASA EONET natural events, last 30 days. location is accepted for context; feed is global. Returns storm count, risk level and event list.",
    ["STORM_ALERT_GENERAL"],[q("location","Location context, e.g. Florida, global"),q("window_hours","Window in hours, e.g. 72","integer")])],None),
 ("sadio-iss-telemetry","Sadio ISS Telemetry",
  "International Space Station live telemetry: latitude, longitude, altitude, velocity and visibility from wheretheiss.at.",
  RE,REPO,
  [("/iss","/iss","GET","ISS position telemetry. sensor/metric accepted for context. Returns latitude, longitude, altitude km, velocity km/h, observed_at.",
    ["SENSOR_TELEMETRY_VERIFY_GENERAL"],[q("sensor","Sensor name, ISS"),q("metric","Metric, e.g. position, altitude")])],None),
 # ---- security / ops ----
 ("sadio-cve-triage","Sadio CVE Triage NVD CVE.org OSV plus EPSS",
  "Vulnerability triage merging CVSS score, severity, vector, description and references from NVD with CVE.org/cvelistV5 and OSV fallbacks (rate-limit resilient), plus FIRST EPSS exploit probability, for a CVE id.",
  SE,REPO,
  [("/cve","/cve","GET","CVE lookup and triage. cve_id e.g. CVE-2021-44228. Returns cvss_score, severity, description, published, references, EPSS probability and an answer summary.",
    ["CVE_LOOKUP_CVSS","VULNERABILITY_TRIAGE_GENERAL"],[q("cve_id","CVE identifier, e.g. CVE-2021-44228")])],
  {"CVE_LOOKUP_CVSS":{"endpoint":"/cve","input":{"cve_id":{"from":"cve_id"}},
     "output":{"cve_id":{"path":"cve_id"},"cvss_score":{"path":"cvss_score"},"severity":{"path":"severity"},"description":{"path":"description"},"published":{"path":"published"},"references":{"path":"references"}}},
   "VULNERABILITY_TRIAGE_GENERAL":{"endpoint":"/cve","input":{"cve_id":{"from":"cve_id"}},
     "output":{"cvss_base_score":{"path":"cvss_base_score"}}}}),
 ("sadio-internetdb-threat","Sadio Shodan InternetDB Threat",
  "IP exposure and threat intelligence from Shodan InternetDB: open ports, known CVEs, hostnames, tags and a risk verdict for an IP address.",
  SE,REPO,
  [("/ip","/internetdb","GET","IP exposure lookup. ip is an IPv4 address. Returns ports, vulns, hostnames, tags, verdict and risk level.",
    ["THREAT_IP_REPUTATION_GENERAL","PORT_SCAN_AUDIT_GENERAL"],[q("ip","IPv4 address, e.g. 8.8.8.8")])],None),
 ("sadio-osv-package-security","Sadio OSV Package Security Review",
  "Open-source package security review from OSV.dev: known vulnerabilities for a package and ecosystem with advisory ids and summaries.",
  SE,REPO,
  [("/package","/package-security","GET","Package vulnerability review. target is package name, ecosystem is npm/PyPI/Go etc, optional version. Returns vulnerability_count, issues and verdict.",
    ["SECURITY_REVIEW_GENERAL"],[q("target","Package name, e.g. lodash, requests"),q("ecosystem","Ecosystem, e.g. npm, PyPI, Go, Maven"),q("version","Optional exact version")])],None),
 ("sadio-email-security-dns","Sadio Email Security DNS",
  "Email authentication and DNS record checks via Cloudflare DNS-over-HTTPS: MX, SPF, DMARC, A and AAAA records with a spoofing-protection verdict.",
  SE,REPO,
  [("/dns","/email-security","GET","Email security DNS check. domain e.g. google.com. Returns mx, spf, dmarc, a_records, lookup_ok and an answer verdict.",
    ["EMAIL_SECURITY_GENERAL","DNS_RECORD_LOOKUP_GENERAL"],[q("domain","Domain name, e.g. google.com"),q("record_type","Record type context: MX, TXT, A, AAAA")])],None),
 ("sadio-ssl-cert-check","Sadio TLS Certificate Check",
  "Live TLS certificate validity check by completing a real HTTPS handshake from Cloudflare's network; expired and self-signed certificates correctly return invalid.",
  SE,REPO,
  [("/ssl","/ssl-check","GET","TLS certificate check. host is a hostname, e.g. google.com, github.com, expired.badssl.com. Returns certificate_valid boolean and evidence detail.",
    ["SSL_VERIFICATION_CERT"],[q("host","Hostname without scheme, e.g. google.com")])],
  {"SSL_VERIFICATION_CERT":{"endpoint":"/ssl","input":{"host":{"from":"host"}},
     "output":{"certificate_valid":{"path":"certificate_valid"}}}}),
 ("sadio-openai-status","Sadio OpenAI API Health",
  "OpenAI API health and uptime status from status.openai.com: overall indicator, component statuses and active incidents.",
  SE,REPO,
  [("/status","/status","GET","OpenAI service health. service accepted for context, currently OpenAI. Returns status description, healthy boolean, components and incidents.",
    ["API_HEALTH_CHECK_GENERAL","SERVER_UPTIME_MONITOR_GENERAL"],[q("service","Service name, OpenAI")])],None),
 ("sadio-ip-geolocation","Sadio IP Geolocation",
  "IP geolocation from freeipapi: country, city, region, latitude, longitude, network organisation and timezone for an IP address.",
  SE,REPO,
  [("/geo","/ip-geo","GET","IP geolocation lookup. ip is an IPv4 address. Returns country, city, latitude, longitude, isp/network and an answer sentence.",
    ["IP_GEOLOCATION_GENERAL"],[q("ip","IPv4 address, e.g. 8.8.8.8")])],None),
 ("sadio-grid-power-price","Sadio European Grid Power Price",
  "European day-ahead grid power price by bidding zone from energy-charts.info SMARD data, converted EUR/MWh to USD/MWh with a live ECB rate.",
  SE,REPO,
  [("/grid","/grid-price","GET","Grid power price. node_or_zone is a bidding zone, e.g. DE-LU, FR, NL, BE, AT. Returns lmp_usd_per_mwh, EUR price, interval and source.",
    ["GRID_POWER_PRICE_GENERAL"],[q("node_or_zone","Bidding zone code, e.g. DE-LU, FR, NL"),q("interval_start","Interval context, latest day-ahead is returned")])],None),
 # ---- text / sports ----
 ("sadio-grammar-check","Sadio LanguageTool Grammar Check",
  "Grammar and spelling check via LanguageTool public API: issues with offsets, messages and replacement suggestions for supplied text.",
  TX,REPO,
  [("/grammar","/grammar","GET","Grammar/spell check. text is the text to check, language e.g. en-US. Returns error_count, matches with suggestions and an answer summary.",
    ["GRAMMAR_SPELL_CHECK_GENERAL"],[q("text","Text to check for grammar and spelling"),q("language","Language code, e.g. en-US, en-GB, de-DE")])],None),
 ("sadio-text-analytics","Sadio Text Sentiment and Keywords",
  "Transparent in-miner text analytics computed in the Worker: lexicon sentiment scoring with hit evidence, and keyword extraction by term frequency with stopwords removed. No external model, fully reproducible.",
  TX,REPO,
  [("/sentiment","/sentiment","GET","Sentiment analysis. text is the text to score. Returns sentiment label, score -1..1, positive/negative hit evidence.",
    ["SENTIMENT_ANALYSIS_GENERAL"],[q("text","Text to analyse for sentiment")]),
   ("/keywords","/keywords","GET","Keyword extraction. text is the source text. Returns ranked keywords with counts.",
    ["KEYWORD_EXTRACTION_GENERAL"],[q("text","Text to extract keywords from")])],None),
 ("sadio-text-extract","Sadio Text Summary and Entities",
  "Transparent in-miner text extraction computed in the Worker: extractive summarisation ranked by keyword density, and entity extraction for proper names, emails, URLs, dates and money.",
  TX,REPO,
  [("/summarize","/summarize","GET","Extractive summarisation. text is the document. Returns summary sentences in original order with method note.",
    ["TEXT_SUMMARIZATION_GENERAL"],[q("text","Document text to summarise")]),
   ("/entities","/entities","GET","Entity extraction. text is the source text. Returns typed entities: proper names, emails, URLs, dates, money.",
    ["ENTITY_EXTRACTION_GENERAL"],[q("text","Text to extract entities from")])],None),
 ("sadio-mlb-scores","Sadio MLB Scores",
  "MLB game scores and schedule from the official MLB Stats API by date: teams, scores, status and winner.",
  TX,REPO,
  [("/mlb","/mlb","GET","MLB games for a date. date is YYYY-MM-DD, game optional context. Returns games with home/away teams, scores, status, winner.",
    ["SPORTS_SCORE_GENERAL","GAME_RESULT_GENERAL"],[q("date","Date YYYY-MM-DD"),q("game","Game or team context")])],None),
 ("sadio-nhl-scores","Sadio NHL Scores",
  "NHL game scores and schedule from the official NHL web API by date: teams, scores, game state and winner.",
  TX,REPO,
  [("/nhl","/nhl","GET","NHL games for a date. date is YYYY-MM-DD, game optional context. Returns games with home/away teams, scores, status, winner.",
    ["SPORTS_SCORE_GENERAL","GAME_RESULT_GENERAL"],[q("date","Date YYYY-MM-DD"),q("game","Game or team context")])],None),
]

def dump_yaml(m):
    slug,name,desc,base,docs,endpoints,mapping = m
    intents=[]
    for e in endpoints:
        for i in e[4]:
            if i not in intents: intents.append(i)
    L=[]
    L.append('version: "1"'); L.append('kind: miner'); L.append(f'slug: {slug}')
    L.append('protocol: generic'); L.append(f'name: {json.dumps(name)}')
    L.append(f'description: {json.dumps(desc)}'); L.append(f'base_url: {base}')
    L.append('auth:'); L.append('  type: none')
    L.append('rate_limit_per_sec: 2'); L.append('cache_ttl_sec: 60')
    L.append('circuit_threshold: 5'); L.append('circuit_cooldown_seconds: 30')
    L.append('docs:'); L.append(f'  documentation: {docs}'); L.append(f'  repository: {REPO}')
    L.append('endpoints:')
    for path,ext,method,edesc,eintents,params in endpoints:
        L.append(f'  - path: {path}'); L.append(f'    external_path: {ext}')
        L.append(f'    method: {method}'); L.append(f'    description: {json.dumps(edesc)}')
        L.append(f'    intents: [{", ".join(eintents)}]')
        if params:
            L.append('    params:')
            for group in ('query','path'):
                gp=[p for p in params if p[0]==group]
                if not gp: continue
                L.append(f'      {group}:'); L.append('        required:')
                for _,pname,ptyp,pdesc in gp:
                    L.append(f'          - name: {pname}'); L.append(f'            type: {ptyp}')
                    L.append('            intents: ["*"]'); L.append(f'            description: {json.dumps(pdesc)}')
    if mapping:
        L.append('intent_mapping:')
        for intent,mp in mapping.items():
            L.append(f'  {intent}:'); L.append(f'    endpoint: {mp["endpoint"]}')
            if mp.get('input'):
                L.append('    input:')
                for pname,spec in mp['input'].items():
                    L.append(f'      {pname}:')
                    L.append(f'        from: {spec["from"]}')
                    if 'value' in spec: L.append(f'        value: {json.dumps(spec["value"])}')
                    if 'how' in spec: L.append(f'        how: {json.dumps(spec["how"])}')
            L.append('    output:')
            for field,spec in mp['output'].items():
                L.append(f'      {field}:'); L.append(f'        path: {json.dumps(spec["path"])}')
                if 'how' in spec: L.append(f'        how: {json.dumps(spec["how"])}')
    L.append('semantics:'); L.append('  signal_mapping:'); L.append('    label_field: answer')
    L.append('  supported_intents:')
    for i in intents: L.append(f'    - {i}')
    return "\n".join(L)+"\n", intents

if __name__=='__main__':
    out=ROOT/'yamls'; out.mkdir(exist_ok=True)
    manifest=[]
    for m in M:
        y,intents=dump_yaml(m)
        (out/f'{m[0]}.yaml').write_text(y)
        manifest.append({'slug':m[0],'name':m[1],'base_url':m[3],'intents':intents,'yaml':f'yamls/{m[0]}.yaml'})
    (ROOT/'miners-manifest.json').write_text(json.dumps(manifest,indent=2)+"\n")
    print(len(manifest),'miners',sum(len(x['intents']) for x in manifest),'intent pairs')
    for x in manifest: print(x['slug'],x['intents'])
