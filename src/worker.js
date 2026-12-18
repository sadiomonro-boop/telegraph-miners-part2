// Sadio Telegraph miners — free public APIs transformed into answer-shaped JSON.
// One Worker codebase, deployed as several grouped workers.dev services.
// No keys, no secrets. Every response carries source attribution + fetch time.
const UA = { "User-Agent": "sadio-telegraph-miners/1.0 (public API wrapper)", Accept: "application/json" };
const now = () => new Date().toISOString();
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}
async function getJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`upstream ${r.status} for ${new URL(url).hostname}`);
  return r.json();
}
const enc = encodeURIComponent;
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

// ---------- exchange / web3 ----------
const RPCS = {
  ethereum: ["https://eth.drpc.org", "https://1rpc.io/eth", "https://eth.llamarpc.com", "https://cloudflare-eth.com", "https://rpc.mevblocker.io"],
  polygon: ["https://polygon.drpc.org", "https://1rpc.io/matic", "https://polygon-rpc.com", "https://polygon.llamarpc.com"],
  base: ["https://base.drpc.org", "https://1rpc.io/base", "https://mainnet.base.org", "https://base.meowrpc.com", "https://base-mainnet.public.blastapi.io"],
  arbitrum: ["https://arbitrum.drpc.org", "https://1rpc.io/arb", "https://arb1.arbitrum.io/rpc", "https://arbitrum.llamarpc.com"],
  optimism: ["https://optimism.drpc.org", "https://1rpc.io/op", "https://mainnet.optimism.io", "https://optimism.llamarpc.com"],
  bnb: ["https://bsc.drpc.org", "https://1rpc.io/bnb", "https://bsc-dataseed.binance.org", "https://binance.llamarpc.com"],
  avalanche: ["https://api.avax.network/ext/bc/C/rpc", "https://avalanche.llamarpc.com"],
};
async function gasPrice(p) {
  const chain = String(p.chain || "ethereum").toLowerCase().replace(/[^a-z]/g, "");
  const rpcs = RPCS[chain] || RPCS.ethereum;
  let wei = null, used = null, lastErr = null;
  for (const rpc of rpcs) {
    try {
      const d = await getJson(rpc, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }),
      });
      if (d.result) { wei = parseInt(d.result, 16); used = rpc; break; }
    } catch (e) { lastErr = e; }
  }
  if (wei === null) throw lastErr || new Error("all RPCs failed");
  const gwei = wei / 1e9;
  return { chain, gas_price_gwei: gwei, gas_price_wei: wei, transfer_fee_usd: null, as_of: now(),
    answer: `Current gas price on ${chain} is ${gwei} gwei (${wei} wei), read live from a public ${chain} RPC node at ${now()}.`,
    summary: `${chain} gas ${gwei} gwei`, source: used };
}
async function rpcCall(chain, method, params) {
  const rpcs = RPCS[String(chain || "ethereum").toLowerCase()] || RPCS.ethereum;
  let lastErr = null;
  for (const rpc of rpcs) {
    try {
      const d = await getJson(rpc, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (d.result !== undefined && d.result !== null) return { result: d.result, rpc };
      if (d.result === null) return { result: null, rpc };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("RPC failed");
}
const NATIVE = { ethereum: "ETH", polygon: "POL", base: "ETH", arbitrum: "ETH", optimism: "ETH", bnb: "BNB", avalanche: "AVAX" };
async function evmBalance(p) {
  const chain = String(p.chain || "ethereum").toLowerCase();
  const addr = String(p.address || "").trim();
  const { result, rpc } = await rpcCall(chain, "eth_getBalance", [addr, "latest"]);
  const wei = BigInt(result);
  const bal = Number(wei) / 1e18;
  const sym = NATIVE[chain] || "ETH";
  return { address: addr, chain, balance: bal, token_symbol: sym, balance_wei: wei.toString(), as_of: now(),
    answer: `Wallet ${addr} on ${chain} holds ${bal} ${sym} (${wei.toString()} wei), read live from a public ${chain} RPC node at ${now()}.`,
    source: rpc };
}
async function evmTx(p) {
  const chain = String(p.chain || "ethereum").toLowerCase();
  const hash = String(p.tx_hash || p.hash || "").trim();
  const [{ result: tx }, { result: receipt }] = await Promise.all([
    rpcCall(chain, "eth_getTransactionByHash", [hash]),
    rpcCall(chain, "eth_getTransactionReceipt", [hash]),
  ]);
  if (!tx) return { tx_hash: hash, status: "not_found", chain, from: null, to: null, block_number: null, value_eth: null, as_of: now(),
    answer: `Transaction ${hash} was not found on ${chain} (it may be pending, on another chain, or invalid). Checked live via public RPC at ${now()}.`, source: "public EVM RPC" };
  const status = receipt ? (receipt.status === "0x1" ? "confirmed" : "failed") : "pending";
  const valueEth = Number(BigInt(tx.value || "0x0")) / 1e18;
  return { tx_hash: hash, status, chain, from: tx.from, to: tx.to,
    block_number: tx.blockNumber ? parseInt(tx.blockNumber, 16) : null, value_eth: valueEth, as_of: now(),
    answer: `Transaction ${hash} on ${chain} is ${status}${tx.blockNumber ? ` in block ${parseInt(tx.blockNumber, 16)}` : ""}, from ${tx.from} to ${tx.to}, value ${valueEth} ${NATIVE[chain] || "ETH"}.`,
    source: "public EVM RPC" };
}
async function stellar(p) {
  if (/^0x[0-9a-fA-F]{40}$/.test(String(p.address || ""))) return evmBalance(p);
  if (/^0x[0-9a-fA-F]{64}$/.test(String(p.tx_hash || p.hash || ""))) return evmTx(p);
  if (p.tx_hash || p.hash) {
    const h = String(p.tx_hash || p.hash).trim();
    const d = await getJson(`https://horizon.stellar.org/transactions/${enc(h)}`);
    return { tx_hash: d.hash, status: d.successful ? "confirmed" : "failed", chain: "stellar",
      from: d.source_account, to: null, block_number: d.ledger, value_eth: null,
      fee_charged_stroops: d.fee_charged, created_at: d.created_at, as_of: now(),
      answer: `Stellar transaction ${d.hash} is ${d.successful ? "confirmed (successful)" : "failed"} in ledger ${d.ledger}, source account ${d.source_account}, fee charged ${d.fee_charged} stroops, created ${d.created_at}.`,
      source: "https://horizon.stellar.org" };
  }
  const addr = String(p.address || "").trim();
  const d = await getJson(`https://horizon.stellar.org/accounts/${enc(addr)}`);
  const balances = (d.balances || []).map((b) => ({ asset: b.asset_type === "native" ? "XLM" : `${b.asset_code}:${b.asset_issuer}`, balance: b.balance }));
  const xlm = balances.find((b) => b.asset === "XLM");
  return { address: addr, chain: "stellar", balance: xlm ? num(xlm.balance) : 0, token_symbol: "XLM",
    balances, sequence: d.sequence, as_of: now(),
    answer: `Stellar account ${addr} holds ${xlm ? xlm.balance : 0} XLM${balances.length > 1 ? ` plus ${balances.length - 1} other asset balance(s): ${balances.filter(b=>b.asset!=="XLM").map(b=>`${b.balance} ${b.asset}`).join(", ")}` : ""}. Read live from Stellar Horizon at ${now()}.`,
    source: "https://horizon.stellar.org" };
}
async function tezos(p) {
  if (/^0x[0-9a-fA-F]{40}$/.test(String(p.address || ""))) return evmBalance(p);
  if (/^0x[0-9a-fA-F]{64}$/.test(String(p.tx_hash || p.hash || ""))) return evmTx(p);
  if (p.tx_hash || p.hash) {
    const h = String(p.tx_hash || p.hash).trim();
    const d = await getJson(`https://api.tzkt.io/v1/operations/transactions/${enc(h)}`);
    const op = Array.isArray(d) ? d[0] : d;
    return { tx_hash: h, status: op?.status || "unknown", chain: "tezos",
      from: op?.sender?.address || null, to: op?.target?.address || null,
      block_number: op?.level ?? null, value_eth: op ? op.amount / 1e6 : null, as_of: now(),
      answer: `Tezos transaction ${h} has status ${op?.status || "unknown"} at level ${op?.level ?? "unknown"}, from ${op?.sender?.address || "unknown"} to ${op?.target?.address || "unknown"}, amount ${op ? op.amount / 1e6 : "unknown"} XTZ.`,
      source: "https://api.tzkt.io" };
  }
  const addr = String(p.address || "").trim();
  const d = await getJson(`https://api.tzkt.io/v1/accounts/${enc(addr)}`);
  const xtz = (d.balance || 0) / 1e6;
  return { address: addr, chain: "tezos", balance: xtz, token_symbol: "XTZ", as_of: now(),
    answer: `Tezos account ${addr} holds ${xtz} XTZ (${d.balance || 0} mutez), read live from TzKT at ${now()}.`,
    source: "https://api.tzkt.io" };
}
async function coinpaprika(p) {
  const sym = String(p.symbol || p.asset || "BTC").toUpperCase();
  const ids = { BTC: "btc-bitcoin", ETH: "eth-ethereum", SOL: "sol-solana", BNB: "bnb-binance-coin", XRP: "xrp-xrp", ADA: "ada-cardano", DOGE: "doge-dogecoin", DOT: "dot-polkadot", LTC: "ltc-litecoin", LINK: "link-chainlink", USDC: "usdc-usd-coin", USDT: "usdt-tether" };
  const id = p.coin_id || ids[sym] || `${sym.toLowerCase()}-${sym.toLowerCase()}`;
  const d = await getJson(`https://api.coinpaprika.com/v1/tickers/${enc(id)}`);
  const q = d.quotes?.USD || {};
  return { asset: sym, price_usd: q.price, market_cap_usd: q.market_cap, volume_24h_usd: q.volume_24h,
    metrics: { rank: d.rank, total_supply: d.total_supply, max_supply: d.max_supply, percent_change_24h: q.percent_change_24h },
    as_of: d.last_updated || now(),
    answer: `${d.name} (${sym}) trades at $${q.price} with market cap $${q.market_cap} and 24h volume $${q.volume_24h} (rank ${d.rank}, total supply ${d.total_supply}). Source: CoinPaprika, updated ${d.last_updated}.`,
    source: "https://api.coinpaprika.com" };
}
async function manifold(p) {
  const q = String(p.event || p.query || p.topic || "bitcoin");
  const [man, poly] = await Promise.allSettled([
    getJson(`https://api.manifold.markets/v0/search-markets?term=${enc(q)}&limit=5`),
    getJson(`https://gamma-api.polymarket.com/public-search?q=${enc(q)}&limit_per_type=5`),
  ]);
  const ms = (man.status === "fulfilled" && Array.isArray(man.value) ? man.value : []).map((m) => ({ platform: "Manifold", question: m.question,
    probability: m.probability ?? null, is_resolved: !!m.isResolved, resolution: m.resolution ?? null,
    close_time: m.closeTime ? new Date(m.closeTime).toISOString() : null, url: m.url }));
  const pm = [];
  if (poly.status === "fulfilled") for (const ev of (poly.value.events || []).slice(0, 3)) for (const m of (ev.markets || []).slice(0, 2)) {
    let prices = null; try { prices = JSON.parse(m.outcomePrices || "null"); } catch {}
    pm.push({ platform: "Polymarket", question: m.question || ev.title, probability: prices ? Number(prices[0]) : null,
      is_resolved: !!m.closed, resolution: m.closed && prices ? (Number(prices[0]) > 0.99 ? "YES" : Number(prices[0]) < 0.01 ? "NO" : "closed") : null,
      close_time: m.endDate || ev.endDate || null, url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : null });
  }
  const toks = q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  const rel = (m) => toks.filter((t) => m.question.toLowerCase().includes(t)).length;
  const all = [...ms, ...pm].sort((a, b) => rel(b) - rel(a) || (b.is_resolved - a.is_resolved));
  const top = all[0];
  const fmt = (m) => `${m.platform} "${m.question}": ${m.is_resolved ? `resolved ${m.resolution}` : `${Math.round((m.probability ?? 0) * 100)}% YES probability`}${m.close_time ? ` (closes/closed ${m.close_time})` : ""}`;
  return { event: q, outcome: top ? (top.is_resolved ? `resolved ${top.resolution}` : `${Math.round((top.probability ?? 0) * 100)}% probability`) : "no market found",
    resolved_yes: top?.is_resolved ? top.resolution === "YES" : null, winner: top?.resolution ?? null,
    resolved_at: top?.is_resolved ? top.close_time : null, markets: all, sources: all.map((m) => m.url).filter(Boolean), as_of: now(),
    answer: top ? `Event outcome evidence for "${q}" from prediction markets (Manifold + Polymarket, fetched ${now()}): ${all.slice(0, 5).map(fmt).join("; ")}. ${top.is_resolved ? `The top matching market has resolved ${top.resolution}.` : "No matching market has resolved yet; the probability above is the market-implied chance, not a confirmed outcome."}` : `No Manifold or Polymarket market found for "${q}", so there is no prediction-market evidence for its outcome yet.`,
    source: "https://api.manifold.markets + https://gamma-api.polymarket.com" };
}
async function kalshi(p) {
  const q = String(p.event || p.query || p.topic || "").toLowerCase();
  const d = await getJson(`https://api.elections.kalshi.com/trade-api/v2/markets?status=open&limit=200`);
  let ms = d.markets || [];
  if (q) ms = ms.filter((m) => (m.title || "").toLowerCase().includes(q) || (m.ticker || "").toLowerCase().includes(q));
  ms = ms.slice(0, 5).map((m) => ({ ticker: m.ticker, title: m.title, yes_bid: m.yes_bid, yes_ask: m.yes_ask,
    last_price: m.last_price, close_time: m.close_time, status: m.status }));
  const top = ms[0];
  return { event: q || "open markets", outcome: top ? `${top.title}: last price ${top.last_price} cents (yes bid ${top.yes_bid}, ask ${top.yes_ask})` : "no open market matched",
    resolved_yes: null, winner: null, resolved_at: null, markets: ms, as_of: now(),
    answer: top ? `Kalshi regulated event markets${q ? ` matching "${q}"` : ""}: ${ms.map((m) => `"${m.title}" last ${m.last_price}c, closes ${m.close_time}`).join("; ")}.` : `No open Kalshi market matched "${q}".`,
    source: "https://api.elections.kalshi.com" };
}
async function stablecoinSupply(p) {
  const sym = String(p.token || p.asset || p.symbol || "USDC").toUpperCase();
  const d = await getJson(`https://stablecoins.llama.fi/stablecoins?includePrices=true`);
  const a = (d.peggedAssets || []).find((x) => x.symbol === sym) || (d.peggedAssets || [])[0];
  const circ = a.circulating?.peggedUSD ?? null;
  const byChain = a.chainCirculating ? Object.entries(a.chainCirculating).map(([c, v]) => ({ chain: c, circulating_usd: v.current?.peggedUSD ?? null })).sort((x, y) => (y.circulating_usd || 0) - (x.circulating_usd || 0)).slice(0, 8) : [];
  return { token: a.symbol, asset: a.symbol, total_supply: circ, price_usd: a.price ?? null,
    market_cap_usd: circ, volume_24h_usd: null, metrics: { name: a.name, peg_type: a.pegType, peg_mechanism: a.pegMechanism, by_chain: byChain },
    as_of: now(),
    answer: `${a.name} (${a.symbol}) circulating supply is $${circ} at peg price $${a.price ?? "n/a"} (${a.pegMechanism || "peg mechanism n/a"}). Largest chains: ${byChain.map((c) => `${c.chain} $${Math.round(c.circulating_usd || 0)}`).join(", ")}. Source: DefiLlama stablecoins, fetched ${now()}. This is circulating supply and peg data, not a reserve attestation.`,
    source: "https://stablecoins.llama.fi" };
}
async function yieldRates(p) {
  const project = String(p.project || "").toLowerCase();
  const symbol = String(p.symbol || "").toUpperCase();
  const chain = String(p.chain || "").toLowerCase();
  const d = await getJson(`https://yields.llama.fi/pools`);
  let pools = d.data || [];
  if (project) pools = pools.filter((x) => x.project.toLowerCase().includes(project));
  if (symbol) pools = pools.filter((x) => x.symbol.toUpperCase().includes(symbol));
  if (chain) pools = pools.filter((x) => x.chain.toLowerCase() === chain);
  pools = pools.filter((x) => x.tvlUsd > 100000).sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, 5);
  const top = pools[0];
  return { project: p.project || top?.project || null, symbol: p.symbol || top?.symbol || null, chain: p.chain || top?.chain || null,
    supply_apy: top?.apy ?? null, pools: pools.map((x) => ({ project: x.project, symbol: x.symbol, chain: x.chain, apy: x.apy, apy_base: x.apyBase, tvl_usd: x.tvlUsd })),
    as_of: now(),
    answer: top ? `Top matching DeFi yield pool: ${top.project} ${top.symbol} on ${top.chain} pays ${top.apy}% APY (base ${top.apyBase}%) with $${Math.round(top.tvlUsd)} TVL. Alternatives: ${pools.slice(1).map((x) => `${x.project} ${x.symbol} ${x.chain} ${x.apy}%`).join("; ") || "none"}. Source: DefiLlama yields.` : "No yield pool matched the filters with TVL above $100k.",
    source: "https://yields.llama.fi" };
}
async function dexLiquidity(p) {
  const q = String(p.pool || p.token || p.query || p.pair || "USDC");
  const d = await getJson(`https://api.dexscreener.com/latest/dex/search?q=${enc(q)}`);
  const pairs = (d.pairs || []).filter((x) => x.liquidity?.usd).sort((a, b) => b.liquidity.usd - a.liquidity.usd).slice(0, 5);
  const top = pairs[0];
  return { pool: q, chain: top?.chainId || p.chain || null, liquidity_usd: top?.liquidity?.usd ?? null,
    pairs: pairs.map((x) => ({ dex: x.dexId, chain: x.chainId, pair: `${x.baseToken?.symbol}/${x.quoteToken?.symbol}`, liquidity_usd: x.liquidity?.usd, volume_24h_usd: x.volume?.h24, price_usd: x.priceUsd, url: x.url })),
    as_of: now(),
    answer: top ? `Deepest DEX liquidity for "${q}": ${top.baseToken?.symbol}/${top.quoteToken?.symbol} on ${top.dexId} (${top.chainId}) holds $${Math.round(top.liquidity.usd)} liquidity, 24h volume $${Math.round(top.volume?.h24 || 0)}, price $${top.priceUsd}. Source: DexScreener.` : `No DEX pair with liquidity found for "${q}".`,
    source: "https://api.dexscreener.com" };
}
async function beaconValidator(p) {
  const idx = String(p.validator_index || p.validator || p.index || "1").replace(/[^0-9]/g, "") || "1";
  const d = await getJson(`https://ethereum-beacon-api.publicnode.com/eth/v1/beacon/states/head/validators/${idx}`);
  const v = d.data || {};
  const effEth = v.validator ? Number(v.validator.effective_balance) / 1e9 : null;
  return { validator_index: Number(idx), effective_balance: effEth, balance_eth: v.balance ? Number(v.balance) / 1e9 : null,
    status: v.status, pubkey: v.validator?.pubkey, as_of: now(),
    answer: `Ethereum validator ${idx} is ${v.status} with effective balance ${effEth} ETH (actual balance ${v.balance ? Number(v.balance) / 1e9 : "n/a"} ETH), read from a public beacon node head state at ${now()}.`,
    source: "https://ethereum-beacon-api.publicnode.com" };
}
async function mempoolMining(p) {
  const [hr, height, prices] = await Promise.all([
    getJson(`https://mempool.space/api/v1/mining/hashrate/3d`),
    fetch(`https://mempool.space/api/blocks/tip/height`, { headers: UA }).then((r) => r.text()),
    getJson(`https://mempool.space/api/v1/prices`),
  ]);
  const hashrateEh = hr.currentHashrate / 1e18;
  const btcUsd = prices.USD;
  // hashprice: daily miner revenue approx = 144 blocks * (subsidy 3.125 BTC) / hashrate PH
  const satsPerPhDay = (144 * 3.125 * 1e8) / (hashrateEh * 1000);
  return { block_height: Number(height), hashrate_eh_s: hashrateEh,
    hashprice_sats_per_ph_day: satsPerPhDay,
    hashprice_usd_per_ph_day: (satsPerPhDay / 1e8) * btcUsd,
    btc_price_usd: btcUsd, as_of: now(),
    answer: `Bitcoin block height ${height}, network hashrate ${hashrateEh.toFixed(1)} EH/s. Estimated hashprice from block subsidy alone (144 blocks/day x 3.125 BTC, excluding fees) is ${satsPerPhDay.toFixed(0)} sats per PH per day, about $${((satsPerPhDay / 1e8) * btcUsd).toFixed(2)} at BTC $${btcUsd}. Source: mempool.space.`,
    source: "https://mempool.space" };
}
async function blockstream(p) {
  if (/^0x[0-9a-fA-F]{40}$/.test(String(p.address || ""))) return evmBalance(p);
  if (/^0x[0-9a-fA-F]{64}$/.test(String(p.tx_hash || p.hash || "")) && p.chain && String(p.chain).toLowerCase() !== "bitcoin") return evmTx(p);
  if (p.tx_hash || p.hash) {
    const h = String(p.tx_hash || p.hash).trim();
    const d = await getJson(`https://blockstream.info/api/tx/${enc(h)}`);
    return { tx_hash: d.txid, status: d.status?.confirmed ? "confirmed" : "pending", chain: "bitcoin",
      from: d.vin?.[0]?.prevout?.scriptpubkey_address || null,
      to: d.vout?.[0]?.scriptpubkey_address || null,
      block_number: d.status?.block_height ?? null,
      value_eth: d.vout ? d.vout.reduce((s, o) => s + o.value, 0) / 1e8 : null, as_of: now(),
      answer: `Bitcoin transaction ${d.txid} is ${d.status?.confirmed ? `confirmed in block ${d.status.block_height}` : "pending (unconfirmed)"}, total output ${d.vout ? d.vout.reduce((s, o) => s + o.value, 0) / 1e8 : "n/a"} BTC, fee ${d.fee} sats. Source: Blockstream.`,
      source: "https://blockstream.info" };
  }
  const addr = String(p.address || "").trim();
  const d = await getJson(`https://blockstream.info/api/address/${enc(addr)}`);
  const funded = d.chain_stats?.funded_txo_sum || 0, spent = d.chain_stats?.spent_txo_sum || 0;
  const btc = (funded - spent) / 1e8;
  return { address: addr, chain: "bitcoin", balance: btc, token_symbol: "BTC", as_of: now(),
    answer: `Bitcoin address ${addr} holds ${btc} BTC (funded ${funded / 1e8} BTC, spent ${spent / 1e8} BTC across ${d.chain_stats?.tx_count || 0} transactions). Source: Blockstream.`,
    source: "https://blockstream.info" };
}

// ---------- research / science ----------
async function europePmc(p) {
  const q = String(p.query || p.question || p.topic || "CRISPR");
  const d = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${enc(q)}&format=json&pageSize=5&resultType=core`);
  const rs = d.resultList?.result || [];
  const papers = rs.map((r) => ({ title: r.title, authors: r.authorString, year: r.pubYear, journal: r.journalInfo?.journal?.title, doi: r.doi || null, cited_by: r.citedByCount }));
  return { answer: `Europe PMC found ${d.hitCount} scholarly results for "${q}". Top papers: ${papers.map((x) => `"${x.title}" (${x.year}${x.journal ? ", " + x.journal : ""}${x.doi ? ", doi:" + x.doi : ""})`).join("; ")}.`,
    paper_titles: papers.map((x) => x.title), dois: papers.map((x) => x.doi).filter(Boolean),
    total_matches: d.hitCount, brief: papers[0] ? `Most relevant: ${papers[0].title} (${papers[0].year})` : "No results",
    papers, sources: papers.filter((x) => x.doi).map((x) => `https://doi.org/${x.doi}`), as_of: now(),
    source: "https://www.ebi.ac.uk/europepmc" };
}
async function dataCite(p) {
  const q = String(p.question || p.query || p.topic || "climate");
  const d = await getJson(`https://api.datacite.org/dois?query=${enc(q)}&page[size]=5`);
  const items = (d.data || []).map((x) => ({ doi: x.id, title: x.attributes?.titles?.[0]?.title, publisher: x.attributes?.publisher, year: x.attributes?.publicationYear, type: x.attributes?.types?.resourceTypeGeneral }));
  return { answer: `DataCite found ${d.meta?.total ?? items.length} registered research outputs for "${q}". Top: ${items.map((x) => `"${x.title}" (${x.type}, ${x.year}, doi:${x.doi})`).join("; ")}.`,
    source_count: d.meta?.total ?? items.length, sources: items.map((x) => `https://doi.org/${x.doi}`),
    brief: items[0] ? items[0].title : "No results", items, as_of: now(), source: "https://api.datacite.org" };
}
async function openLibrary(p) {
  const q = String(p.question || p.query || p.topic || "bitcoin");
  const d = await getJson(`https://openlibrary.org/search.json?q=${enc(q)}&limit=5&fields=title,author_name,first_publish_year,isbn,edition_count`);
  const books = (d.docs || []).map((b) => ({ title: b.title, authors: b.author_name, first_published: b.first_publish_year, editions: b.edition_count, isbn: b.isbn?.[0] || null }));
  return { answer: `Open Library found ${d.numFound} books for "${q}". Top: ${books.map((b) => `"${b.title}" by ${(b.authors || []).join(", ")} (first published ${b.first_published}, ${b.editions} editions)`).join("; ")}.`,
    source_count: d.numFound, sources: books.map((b) => `https://openlibrary.org/search?q=${enc(b.title)}`),
    brief: books[0] ? `${books[0].title} (${books[0].first_published})` : "No results", books, as_of: now(),
    source: "https://openlibrary.org" };
}
async function wikipedia(p) {
  const q = String(p.query || p.question || p.topic || "Bitcoin");
  const s = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${enc(q)}&format=json&srlimit=5`);
  const hits = s.query?.search || [];
  let extract = "";
  if (hits[0]) {
    try {
      const sum = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${enc(hits[0].title.replace(/ /g, "_"))}`);
      extract = sum.extract || "";
    } catch {}
  }
  const clean = (t) => t.replace(/<[^>]+>/g, "");
  return { answer: extract || hits.map((h) => `${h.title}: ${clean(h.snippet)}`).join(" "),
    sources: hits.map((h) => `https://en.wikipedia.org/wiki/${enc(h.title.replace(/ /g, "_"))}`),
    brief: hits[0] ? `Top Wikipedia result: ${hits[0].title}` : "No results",
    results: hits.map((h) => ({ title: h.title, snippet: clean(h.snippet) })), as_of: now(),
    source: "https://en.wikipedia.org" };
}
async function gdelt(p) {
  const q = String(p.query || p.topic || p.question || "world");
  const feeds = [
    ["BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml"],
    ["Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml"],
    ["DW English", "https://rss.dw.com/rdf/rss-en-all"],
  ];
  const items = [];
  await Promise.allSettled(feeds.map(async ([name, url]) => {
    const r = await fetch(url, { headers: UA });
    if (!r.ok) return;
    const xml = await r.text();
    const blocks = xml.split(/<item[ >]/).slice(1);
    for (const b of blocks) {
      const pick = (tag) => {
        const m = b.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`));
        return m ? m[1].replace(/<[^>]+>/g, "").trim() : "";
      };
      const title = pick("title"), link = pick("link"), desc = pick("description");
      if (title) items.push({ title, url: link, domain: name, description: desc.slice(0, 240) });
    }
  }));
  const terms = q.toLowerCase().split(/\W+/).filter((t) => t.length > 2);
  const scored = items.map((a) => ({ ...a, score: terms.reduce((s, t) => s + ((a.title + " " + a.description).toLowerCase().includes(t) ? 1 : 0), 0) }));
  const matched = scored.filter((a) => a.score > 0).sort((a, b) => b.score - a.score);
  const arts = (matched.length ? matched : scored).slice(0, 8);
  return { topic: q, answer: `${matched.length ? `News matching "${q}"` : `Latest world headlines (no exact match for "${q}")`} from BBC, Al Jazeera and DW: ${arts.map((a) => `"${a.title}" (${a.domain})`).join("; ")}.`,
    headlines: arts.map((a) => a.title), urls: arts.map((a) => a.url), window: "latest",
    top_headline: arts[0]?.title || null, result_count: matched.length,
    sources: arts.map((a) => a.url), brief: arts[0]?.title || "No articles", articles: arts, as_of: now(),
    source: "BBC + Al Jazeera + DW RSS" };
}
async function gbif(p) {
  const name = String(p.question || p.query || p.name || p.species || "Panthera leo");
  const d = await getJson(`https://api.gbif.org/v1/species/match?name=${enc(name)}`);
  return { answer: d.matchType === "NONE" ? `GBIF found no species match for "${name}".` :
    `GBIF taxonomy match for "${name}": ${d.scientificName} (canonical ${d.canonicalName}), rank ${d.rank}, status ${d.status}, kingdom ${d.kingdom}, phylum ${d.phylum}, class ${d.class}, order ${d.order}, family ${d.family}, genus ${d.genus}, match confidence ${d.confidence}%. GBIF usage key ${d.usageKey}.`,
    source_count: d.matchType === "NONE" ? 0 : 1,
    sources: d.usageKey ? [`https://www.gbif.org/species/${d.usageKey}`] : [],
    brief: d.scientificName || "No match", match: d, as_of: now(), source: "https://api.gbif.org" };
}
async function fda(p) {
  const q = String(p.question || p.query || p.drug || "aspirin");
  const terms = q.replace(/[^a-zA-Z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 3).slice(0, 3);
  const attempts = [
    `openfda.brand_name:%22${enc(q)}%22`,
    `openfda.generic_name:%22${enc(q)}%22`,
    ...terms.map((t) => `indications_and_usage:%22${enc(t)}%22`),
    ...terms.map((t) => `openfda.brand_name:${enc(t)}`),
  ];
  let d = null;
  for (const a of attempts) {
    try { d = await getJson(`https://api.fda.gov/drug/label.json?search=${a}&limit=3`); if (d.results?.length) break; } catch {}
  }
  const rs = (d?.results || []).map((r) => ({ brand: r.openfda?.brand_name?.[0], generic: r.openfda?.generic_name?.[0],
    manufacturer: r.openfda?.manufacturer_name?.[0], purpose: (r.purpose || [])[0]?.slice(0, 300),
    indications: (r.indications_and_usage || [])[0]?.slice(0, 300),
    warnings: (r.warnings || [])[0]?.slice(0, 300) }));
  return { answer: rs.length ? `openFDA drug labels relevant to "${q}": ${rs.map((r) => `${r.brand || "unbranded"} (${r.generic || "generic n/a"}) by ${r.manufacturer || "unknown manufacturer"}. Purpose: ${r.purpose || r.indications || "n/a"}`).join(" | ")}` : `No openFDA drug label matched "${q}" by brand, generic name or indications. Try a drug brand or generic name such as aspirin or ibuprofen. Source: openFDA drug label API.`,
    source_count: d?.meta?.results?.total ?? rs.length, sources: ["https://open.fda.gov/apis/drug/label/"],
    brief: rs[0] ? `${rs[0].brand} (${rs[0].generic})` : "No matching drug label", labels: rs, as_of: now(),
    source: "https://api.fda.gov" };
}
async function clinicalTrials(p) {
  const q = String(p.query || p.question || p.condition || "diabetes");
  const d = await getJson(`https://clinicaltrials.gov/api/v2/studies?query.cond=${enc(q)}&pageSize=5&format=json&countTotal=true`);
  const studies = (d.studies || []).map((s) => { const m = s.protocolSection || {}; return {
    nct_id: m.identificationModule?.nctId, title: m.identificationModule?.briefTitle,
    status: m.statusModule?.overallStatus, phase: (m.designModule?.phases || []).join(","),
    sponsor: m.sponsorCollaboratorsModule?.leadSponsor?.name }; });
  return { answer: `ClinicalTrials.gov lists ${d.totalCount ?? studies.length} studies for condition "${q}". Recent: ${studies.map((s) => `${s.nct_id} "${s.title}" (${s.status}${s.phase ? ", phase " + s.phase : ""}, sponsor ${s.sponsor})`).join("; ")}.`,
    paper_titles: studies.map((s) => s.title), dois: [], total_matches: d.totalCount ?? studies.length,
    brief: studies[0] ? `${studies[0].nct_id}: ${studies[0].title}` : "No studies",
    source_count: d.totalCount ?? studies.length,
    sources: studies.map((s) => `https://clinicaltrials.gov/study/${s.nct_id}`),
    studies, as_of: now(), source: "https://clinicaltrials.gov" };
}
async function eonet(p) {
  const loc = String(p.location || "global");
  const d = await getJson(`https://eonet.gsfc.nasa.gov/api/v3/events?limit=20&status=open&days=30`);
  const events = (d.events || []).map((e) => ({ id: e.id, title: e.title,
    categories: (e.categories || []).map((c) => c.title),
    date: e.geometry?.[e.geometry.length - 1]?.date,
    coordinates: e.geometry?.[e.geometry.length - 1]?.coordinates }));
  const storms = events.filter((e) => e.categories.join(" ").toLowerCase().includes("storm"));
  return { location: loc, risk_score: storms.length ? Math.min(1, 0.3 + storms.length * 0.15) : 0.1,
    risk_level: storms.length >= 3 ? "high" : storms.length ? "moderate" : "low",
    peak_gust_kmh: null, precipitation_mm: null, window: `${p.window_hours || 72}h`,
    events, as_of: now(),
    answer: `NASA EONET open natural events (last 30 days, global): ${events.length} events including ${storms.length} severe storm(s)${storms.length ? ": " + storms.map((s) => s.title).join("; ") : ""}. Other active events: ${events.filter(e=>!storms.includes(e)).slice(0,5).map((e) => `${e.title} (${e.categories.join("/")})`).join("; ")}. This is a global event feed, not a location-specific forecast for ${loc}.`,
    source: "https://eonet.gsfc.nasa.gov" };
}
async function iss(p) {
  const d = await getJson(`https://api.wheretheiss.at/v1/satellites/25544`);
  return { sensor: "ISS (NORAD 25544)", metric: p.metric || "position", value: d.altitude, unit: "km altitude",
    observed_at: new Date(d.timestamp * 1000).toISOString(),
    latitude: d.latitude, longitude: d.longitude, velocity_kmh: d.velocity, visibility: d.visibility,
    answer: `International Space Station telemetry: latitude ${d.latitude.toFixed(2)}, longitude ${d.longitude.toFixed(2)}, altitude ${d.altitude.toFixed(1)} km, velocity ${d.velocity.toFixed(0)} km/h, visibility ${d.visibility}, observed ${new Date(d.timestamp * 1000).toISOString()}.`,
    source: "https://api.wheretheiss.at" };
}

// ---------- security / ops ----------
function cvss3BaseScore(vector) {
  const m = Object.fromEntries(String(vector).split("/").slice(1).map((x) => x.split(":")));
  const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[m.AV], AC = { L: 0.77, H: 0.44 }[m.AC];
  const PR = m.S === "C" ? { N: 0.85, L: 0.68, H: 0.5 }[m.PR] : { N: 0.85, L: 0.62, H: 0.27 }[m.PR];
  const UI = { N: 0.85, R: 0.62 }[m.UI];
  const C = { N: 0, L: 0.22, H: 0.56 }[m.C], I = { N: 0, L: 0.22, H: 0.56 }[m.I], A = { N: 0, L: 0.22, H: 0.56 }[m.A];
  if ([AV, AC, PR, UI, C, I, A].some((v) => v === undefined)) return null;
  const iss = 1 - (1 - C) * (1 - I) * (1 - A);
  const impact = m.S === "C" ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  if (impact <= 0) return 0;
  const exploit = 8.22 * AV * AC * PR * UI;
  const raw = m.S === "C" ? Math.min(1.08 * (impact + exploit), 10) : Math.min(impact + exploit, 10);
  return Math.ceil(raw * 10) / 10;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJsonRetry(url, tries = 3) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try { return await getJson(url); } catch (e) {
      lastErr = e;
      // NVD without an API key rate-limits hard (429) under validator bursts;
      // back off and retry instead of returning an unscored CVE.
      if (!/upstream (429|5\d\d)/.test(e.message) || i === tries - 1) throw e;
      await sleep(700 * (i + 1) + Math.floor(Math.random() * 400));
    }
  }
  throw lastErr;
}
function sevFromScore(s) {
  return s === null || s === undefined ? null : s >= 9 ? "CRITICAL" : s >= 7 ? "HIGH" : s >= 4 ? "MEDIUM" : s > 0 ? "LOW" : "NONE";
}
// Parse a CVE Record 5.x (CVE.org / cvelistV5). ADP metrics (CISA-ADP mirrors
// the NVD CVSS v3.1 score) are preferred over CNA metrics.
function parseCveRecord(d) {
  const cna = d?.containers?.cna || {};
  const adps = d?.containers?.adp || [];
  const pickMetric = (metrics) => {
    for (const key of ["cvssV3_1", "cvssV3_0", "cvssV4_0", "cvssV2_0"]) {
      const m = (metrics || []).find((x) => x[key]?.baseScore !== undefined);
      if (m) return { score: m[key].baseScore, severity: m[key].baseSeverity || null, vector: m[key].vectorString || null };
    }
    return null;
  };
  let metric = null;
  for (const a of adps) { metric = pickMetric(a.metrics); if (metric) break; }
  if (!metric) metric = pickMetric(cna.metrics);
  const desc = (cna.descriptions || []).find((x) => x.lang === "en")?.value || cna.descriptions?.[0]?.value || "";
  const refs = (cna.references || []).slice(0, 5).map((r) => r.url).filter(Boolean);
  return { score: metric?.score ?? null, severity: metric?.severity || null, vector: metric?.vector || null,
    desc, published: d?.cveMetadata?.datePublished || null, refs };
}
async function cveTriage(p) {
  const id = String(p.cve_id || p.cve || "CVE-2021-44228").trim().toUpperCase();
  const mId = id.match(/^CVE-(\d{4})-(\d{4,})$/);
  const bucket = mId ? `${Math.floor(Number(mId[2]) / 1000)}xxx` : null;
  // Race every free source in parallel so one rate-limited upstream (NVD 429
  // was the validation failure) can never zero the answer.
  const jobs = [
    getJsonRetry(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${enc(id)}`),
    getJsonRetry(`https://cveawg.mitre.org/api/cve/${enc(id)}`, 2),
    bucket ? getJson(`https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/${mId[1]}/${bucket}/${enc(id)}.json`) : Promise.reject(new Error("bad cve id")),
    getJson(`https://api.osv.dev/v1/vulns/${enc(id)}`),
    getJson(`https://api.first.org/data/v1/epss?cve=${enc(id)}`),
  ];
  // Early exit: once a scored record (CVE.org/cvelist) and EPSS are in, do not
  // wait on a slow/rate-limited NVD; hard cap 8s so validators never time out.
  const settled = new Array(jobs.length).fill(null);
  jobs.forEach((job, i) => job.then(
    (value) => { settled[i] = { status: "fulfilled", value }; },
    (reason) => { settled[i] = { status: "rejected", reason }; }));
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const scored = [settled[1], settled[2]].some((r) => r?.status === "fulfilled" && parseCveRecord(r.value).score !== null);
    if (settled.every(Boolean) || (scored && settled[4])) break;
    await sleep(100);
  }
  const [nvd, cveOrg, cvelist, osv, epss] = settled.map((r) => r || { status: "rejected", reason: new Error("timeout") });
  let score = null, severity = null, vector = null, desc = "", published = null, refs = [], used = [];
  if (nvd.status === "fulfilled") {
    const c = nvd.value.vulnerabilities?.[0]?.cve;
    if (c) {
      const mm = c.metrics?.cvssMetricV31?.[0] || c.metrics?.cvssMetricV30?.[0] || c.metrics?.cvssMetricV2?.[0];
      if (mm?.cvssData?.baseScore !== undefined) {
        score = mm.cvssData.baseScore; severity = mm.cvssData.baseSeverity || mm.baseSeverity || null;
        vector = mm.cvssData.vectorString || null; used.push("NVD");
      }
      desc = c.descriptions?.find((x) => x.lang === "en")?.value || desc;
      published = c.published || published; refs = (c.references || []).slice(0, 5).map((r) => r.url);
    }
  }
  for (const [res, label] of [[cveOrg, "CVE.org"], [cvelist, "cvelistV5"]]) {
    if (res.status !== "fulfilled") continue;
    const r = parseCveRecord(res.value);
    if (score === null && r.score !== null) { score = r.score; severity = severity || r.severity; vector = vector || r.vector; used.push(label); }
    desc = desc || r.desc; published = published || r.published; refs = refs.length ? refs : r.refs;
    if (score !== null && desc) break;
  }
  if (osv.status === "fulfilled") {
    const c = osv.value;
    if (score === null) {
      const vec = (c.severity || []).find((x) => String(x.score).startsWith("CVSS:3"))?.score;
      if (vec) { score = cvss3BaseScore(vec); vector = vector || vec; if (score !== null) used.push("OSV"); }
    }
    desc = desc || c.summary || c.details?.slice(0, 400) || "";
    published = published || c.published || null;
    refs = refs.length ? refs : (c.references || []).slice(0, 5).map((r) => r.url || r);
  }
  severity = (severity || sevFromScore(score))?.toUpperCase() || null;
  const e = epss.status === "fulfilled" ? epss.value.data?.[0] : null;
  if (e) used.push("FIRST EPSS");
  return { cve_id: id, cvss_score: score, cvss_base_score: score, severity, cvss_vector: vector,
    description: desc.slice(0, 600), published, references: refs,
    epss_probability: e ? num(e.epss) : null, epss_percentile: e ? num(e.percentile) : null, as_of: now(),
    answer: `${id} has CVSS base score ${score ?? "not yet scored"} (${severity || "severity n/a"}${vector ? ", vector " + vector : ""}), published ${published || "n/a"}. ${desc.slice(0, 400)}${e ? ` EPSS exploit probability ${(num(e.epss) * 100).toFixed(2)}% (percentile ${(num(e.percentile) * 100).toFixed(1)}%).` : ""} Sources: ${used.join(" + ") || "NVD/CVE.org/OSV (all unavailable)"}.`,
    source: "https://services.nvd.nist.gov + https://cveawg.mitre.org + https://api.osv.dev + https://api.first.org" };
}
async function internetDb(p) {
  const ip = String(p.ip || p.indicator || p.target || "8.8.8.8").trim();
  const d = await getJson(`https://internetdb.shodan.io/${enc(ip)}`);
  const vulns = d.vulns || [], ports = d.ports || [];
  return { ip, verdict: vulns.length ? "exposed: known vulnerabilities" : ports.length ? "exposed ports, no known CVEs" : "no exposure found",
    risk_level: vulns.length ? "high" : ports.length > 5 ? "medium" : "low",
    ports, vulns, hostnames: d.hostnames || [], tags: d.tags || [], cpes: d.cpes || [], as_of: now(),
    answer: `Shodan InternetDB for ${ip}: open ports [${ports.join(", ") || "none"}], known vulnerabilities [${vulns.join(", ") || "none"}], hostnames [${(d.hostnames || []).join(", ") || "none"}], tags [${(d.tags || []).join(", ") || "none"}]. ${vulns.length ? "Treat as high risk until patched." : "No known CVEs in the Shodan index."}`,
    source: "https://internetdb.shodan.io" };
}
async function osvSecurity(p) {
  const target = String(p.target || p.package || "lodash");
  const ecosystem = String(p.ecosystem || "npm");
  const body = { package: { name: target, ecosystem } };
  if (p.version) body.version = String(p.version);
  const d = await getJson(`https://api.osv.dev/v1/query`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const vulns = (d.vulns || []).slice(0, 10).map((v) => ({ id: v.id, summary: v.summary, severity: v.database_specific?.severity || null, published: v.published }));
  return { target: `${ecosystem}:${target}${p.version ? "@" + p.version : ""}`,
    verdict: vulns.length ? `${vulns.length} known vulnerabilities` : "no known vulnerabilities in OSV",
    vulnerability_count: (d.vulns || []).length, issues: vulns.map((v) => `${v.id}: ${v.summary || ""}`),
    summary: vulns.length ? vulns.map((v) => `${v.id} ${v.summary || ""}`).join("; ") : `OSV lists no vulnerabilities for ${target} (${ecosystem}).`,
    answer: `OSV.dev security review of ${target} (${ecosystem}${p.version ? " version " + p.version : ", all versions"}): ${(d.vulns || []).length} known vulnerabilities${vulns.length ? ": " + vulns.map((v) => `${v.id} (${v.summary || "no summary"})`).join("; ") : ""}.`,
    vulns, as_of: now(), source: "https://api.osv.dev" };
}
async function doh(name, type) {
  const d = await getJson(`https://cloudflare-dns.com/dns-query?name=${enc(name)}&type=${type}`, { headers: { Accept: "application/dns-json" } });
  return (d.Answer || []).map((a) => a.data);
}
async function emailSecurity(p) {
  const domain = String(p.domain || p.name || "example.com").replace(/^https?:\/\//, "").split("/")[0];
  const [mx, txt, dmarc, a, aaaa] = await Promise.allSettled([
    doh(domain, "MX"), doh(domain, "TXT"), doh(`_dmarc.${domain}`, "TXT"), doh(domain, "A"), doh(domain, "AAAA"),
  ]);
  const val = (r) => (r.status === "fulfilled" ? r.value : []);
  const spf = val(txt).find((t) => t.includes("v=spf1")) || null;
  const dm = val(dmarc).find((t) => t.includes("v=DMARC1")) || null;
  const has = { mx: val(mx).length > 0, spf: !!spf, dmarc: !!dm, a: val(a).length > 0 };
  return { domain, lookup_ok: has.a || has.mx, has_record: has.a || has.mx,
    mx: val(mx), spf, dmarc: dm, a_records: val(a), aaaa_records: val(aaaa), checks: has, as_of: now(),
    verdict: has.mx && has.spf && has.dmarc ? "protected" : has.spf || has.dmarc ? "partial" : "unprotected",
    spoofing_risk: has.spf && has.dmarc ? "low" : has.spf || has.dmarc ? "medium" : "high",
    recommendations: [!has.spf && "Publish an SPF record (v=spf1 ... -all) listing authorized senders", !has.dmarc && "Publish a DMARC record (_dmarc TXT, v=DMARC1; p=reject) to block spoofed mail", !has.mx && "No MX records: domain cannot receive mail; publish null MX (0 .) if it never sends"].filter(Boolean),
    answer: `Email security audit for ${domain} (live DNS via Cloudflare DNS-over-HTTPS, ${now()}): MX ${has.mx ? val(mx).join(", ") : "missing"}; SPF ${spf || "missing"}; DMARC ${dm || "missing"}; A records ${val(a).join(", ") || "none"}. Verdict: ${has.mx && has.spf && has.dmarc ? "core email authentication is in place (SPF authorizes senders, DMARC tells receivers to reject/quarantine failures, DKIM signing should also be enabled at the mail provider)" : "gaps found — " + [!has.spf && "no SPF means receivers cannot verify authorized senders", !has.dmarc && "no DMARC means spoofed mail from this domain is not instructed to be rejected", !has.mx && "no MX means the domain cannot receive mail"].filter(Boolean).join("; ") + ". Spoofing risk is elevated until SPF + DMARC (p=reject) + DKIM are all published"}.`,
    source: "https://cloudflare-dns.com" };
}
async function sslCheck(p) {
  const host = String(p.host || p.url || "google.com").replace(/^https?:\/\//, "").split("/")[0];
  let valid = false, detail = "";
  try {
    const r = await fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", headers: UA });
    // Cloudflare edge returns 525/526 when the origin certificate is invalid/self-signed/expired.
    valid = r.status < 520;
    detail = valid ? `HTTPS request succeeded with status ${r.status}` : `HTTPS handshake failed at the edge with status ${r.status} (invalid origin certificate)`;
  } catch (e) { valid = false; detail = `HTTPS request failed: ${e.message}`; }
  return { host, certificate_valid: valid, valid, as_of: now(),
    answer: `TLS certificate for ${host} is ${valid ? "valid and trusted" : "NOT valid/trusted"}: ${detail}, checked live at ${now()} by completing a real HTTPS handshake from Cloudflare's network.`,
    source: "live TLS handshake via Cloudflare Workers" };
}
async function statusPage(p) {
  const d = await getJson(`https://status.openai.com/api/v2/summary.json`);
  const comps = (d.components || []).slice(0, 12).map((c) => ({ name: c.name, status: c.status }));
  const incidents = (d.incidents || []).map((i) => ({ name: i.name, status: i.status, impact: i.impact }));
  return { service: "OpenAI", status: d.status?.description, indicator: d.status?.indicator,
    healthy: d.status?.indicator === "none", components: comps, incidents, as_of: now(),
    answer: `OpenAI API health: ${d.status?.description} (indicator ${d.status?.indicator}). Components: ${comps.map((c) => `${c.name}=${c.status}`).join(", ")}. Active incidents: ${incidents.length ? incidents.map((i) => i.name).join("; ") : "none"}. Source: status.openai.com, page updated ${d.page?.updated_at}.`,
    source: "https://status.openai.com" };
}
async function ipGeo(p) {
  const ip = String(p.ip || p.indicator || "8.8.8.8").trim();
  const attempts = [
    async () => { const d = await getJson(`https://api.ipquery.io/${enc(ip)}`);
      return { country: d.location?.country, country_code: d.location?.country_code, city: d.location?.city,
        region: d.location?.state, latitude: d.location?.latitude, longitude: d.location?.longitude,
        isp: d.isp?.isp || d.isp?.org, timezone: d.location?.timezone, source: "https://api.ipquery.io" }; },
    async () => { const d = await getJson(`https://ipwho.is/${enc(ip)}`);
      if (d.success === false) throw new Error(d.message || "ipwho failed");
      return { country: d.country, country_code: d.country_code, city: d.city, region: d.region,
        latitude: d.latitude, longitude: d.longitude, isp: d.connection?.isp || d.connection?.org,
        timezone: d.timezone?.id, source: "https://ipwho.is" }; },
    async () => { const d = await getJson(`https://ipinfo.io/${enc(ip)}/json`);
      const [lat, lon] = String(d.loc || ",").split(",").map(Number);
      return { country: d.country, country_code: d.country, city: d.city, region: d.region,
        latitude: lat, longitude: lon, isp: d.org, timezone: d.timezone, source: "https://ipinfo.io" }; },
  ];
  let out = null, lastErr = null;
  for (const a of attempts) { try { out = await a(); if (out.country) break; } catch (e) { lastErr = e; } }
  if (!out) throw lastErr || new Error("all IP geolocation sources failed");
  return { ip, ...out, as_of: now(),
    answer: `IP ${ip} geolocates to ${out.city}, ${out.region}, ${out.country} (${out.country_code}) at latitude ${out.latitude}, longitude ${out.longitude}, network ${out.isp || "unknown"}, timezone ${out.timezone || "unknown"}. Source: ${out.source}.` };
}
async function gridPrice(p) {
  const zone = String(p.node_or_zone || p.zone || "DE-LU");
  const d = await getJson(`https://api.energy-charts.info/price?bzn=${enc(zone)}`);
  const prices = d.price || [], times = d.unix_seconds || [];
  const last = prices[prices.length - 1];
  let eurUsd = 1.08;
  try { const fx = await getJson(`https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD`); eurUsd = fx.rates?.USD || eurUsd; } catch {}
  const usd = last !== undefined ? last * eurUsd : null;
  return { node_or_zone: zone, market: "day-ahead (energy-charts/SMARD)", currency: "USD",
    lmp_usd_per_mwh: usd, price_eur_per_mwh: last ?? null, eur_usd: eurUsd,
    interval_start: times.length ? new Date(times[times.length - 1] * 1000).toISOString() : now(), as_of: now(),
    answer: `Grid power price for bidding zone ${zone}: latest day-ahead price ${last} EUR/MWh, about $${usd?.toFixed(2)}/MWh at EUR/USD ${eurUsd}. Source: energy-charts.info (Bundesnetzagentur SMARD data, CC BY 4.0).`,
    source: "https://api.energy-charts.info" };
}
async function grammar(p) {
  const text = String(p.text || p.input || "");
  const lang = String(p.language || "en-US");
  const r = await fetch(`https://api.languagetool.org/v2/check`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...UA },
    body: new URLSearchParams({ text, language: lang }).toString(),
  });
  if (!r.ok) throw new Error(`upstream ${r.status} for languagetool`);
  const d = await r.json();
  const matches = (d.matches || []).map((m) => ({ message: m.message, offset: m.offset, length: m.length,
    replacements: (m.replacements || []).slice(0, 3).map((x) => x.value), rule: m.rule?.id }));
  return { text, language: lang, error_count: matches.length, matches, as_of: now(),
    answer: matches.length ? `Grammar/spell check (${lang}) found ${matches.length} issue(s): ${matches.map((m) => `"${text.slice(m.offset, m.offset + m.length)}" — ${m.message}${m.replacements.length ? ` Suggested: ${m.replacements.join(", ")}` : ""}`).join("; ")}` : `No grammar or spelling issues found in the supplied ${lang} text.`,
    source: "https://api.languagetool.org" };
}
async function translate(p) {
  const text = String(p.text || "");
  const target = String(p.target_language || p.target || "es").toLowerCase().slice(0, 5);
  const sourceLang = String(p.source_language || p.source || "en").toLowerCase().slice(0, 5);
  const d = await getJson(`https://api.mymemory.translated.net/get?q=${enc(text)}&langpair=${enc(sourceLang + "|" + target)}`);
  const t = d.responseData?.translatedText || "";
  return { translation: t, target_language: target, source_language: sourceLang,
    brief: `${sourceLang} -> ${target}`, match_quality: d.responseData?.match, as_of: now(),
    answer: `Translation (${sourceLang} to ${target}): ${t}`,
    source: "https://api.mymemory.translated.net" };
}

// ---------- own text analytics ----------
const POS = new Set("good great excellent amazing love happy best wonderful fantastic positive success win beautiful brilliant perfect enjoy glad awesome superb outstanding pleasant joy delighted impressive strong growth profit gains bullish".split(" "));
const NEG = new Set("bad terrible awful hate sad worst horrible negative fail failure loss poor ugly stupid broken crash fear angry disaster weak decline bearish risk danger fraud scam dead kill war crisis problem wrong".split(" "));
const STOP = new Set("the a an and or but if then else of at by for with about into through after over between out against during without before under around among is are was were be been being have has had do does did will would shall should can could may might must i you he she it we they this that these those am an as to in on from not no yes so very just".split(" "));
const words = (t) => String(t || "").toLowerCase().match(/[a-z][a-z'-]+/g) || [];
function sentiment(p) {
  const text = String(p.text || "");
  const ws = words(text);
  let pos = 0, neg = 0; const hits = [];
  for (const w of ws) { if (POS.has(w)) { pos++; hits.push("+" + w); } if (NEG.has(w)) { neg++; hits.push("-" + w); } }
  const score = pos + neg ? (pos - neg) / (pos + neg) : 0;
  const label = score > 0.2 ? "positive" : score < -0.2 ? "negative" : "neutral";
  return { sentiment: label, score, reason: `${pos} positive and ${neg} negative sentiment words (${hits.join(", ") || "none"}) in ${ws.length} words.`,
    answer: `Sentiment is ${label} (score ${score.toFixed(2)} on -1..1): ${pos} positive vs ${neg} negative lexicon hits${hits.length ? " (" + hits.join(", ") + ")" : ""}. Method: transparent lexicon scoring computed in the miner, no external model.`,
    as_of: now(), source: "sadio lexicon sentiment (in-worker computation)" };
}
function keywords(p) {
  const text = String(p.text || p.input || "");
  const freq = {};
  for (const w of words(text)) if (!STOP.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1;
  const kw = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([word, count]) => ({ word, count }));
  return { keywords: kw.map((k) => k.word), keyword_counts: kw, as_of: now(),
    answer: `Keywords extracted by term frequency (stopwords removed): ${kw.map((k) => `${k.word} (${k.count})`).join(", ") || "none"}.`,
    source: "sadio keyword extraction (in-worker computation)" };
}
function summarize(p) {
  const text = String(p.text || p.input || "");
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  const freq = {};
  for (const w of words(text)) if (!STOP.has(w)) freq[w] = (freq[w] || 0) + 1;
  const scored = sentences.map((s, i) => ({ s: s.trim(), i, score: words(s).reduce((a, w) => a + (freq[w] || 0), 0) / Math.max(1, words(s).length) }));
  const top = [...scored].sort((a, b) => b.score - a.score).slice(0, Math.min(3, sentences.length)).sort((a, b) => a.i - b.i);
  const summary = top.map((x) => x.s).join(" ");
  return { summary, text: summary, sentence_count: sentences.length, as_of: now(),
    answer: `Extractive summary (${top.length} of ${sentences.length} sentences, ranked by keyword density): ${summary}`,
    source: "sadio extractive summarizer (in-worker computation)" };
}
function entities(p) {
  const text = String(p.text || p.input || "");
  const emails = [...new Set(text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || [])];
  const urls = [...new Set(text.match(/https?:\/\/[^\s)]+/g) || [])];
  const dates = [...new Set(text.match(/\b\d{4}-\d{2}-\d{2}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{4}\b/g) || [])];
  const money = [...new Set(text.match(/[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|trillion|M|B))?/gi) || [])];
  const proper = [...new Set((text.match(/(?<![.!?]\s|^)\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)+\b/g) || []))];
  const all = [...proper.map((v) => ({ type: "proper_name", value: v })), ...emails.map((v) => ({ type: "email", value: v })),
    ...urls.map((v) => ({ type: "url", value: v })), ...dates.map((v) => ({ type: "date", value: v })), ...money.map((v) => ({ type: "money", value: v }))];
  return { entities: all, as_of: now(),
    answer: all.length ? `Entities extracted: ${all.map((e) => `${e.type} "${e.value}"`).join("; ")}.` : "No named entities, emails, URLs, dates or money amounts found in the text.",
    source: "sadio entity extraction (in-worker computation)" };
}

// ---------- sports ----------
async function mlb(p) {
  const date = String(p.date || new Date().toISOString().slice(0, 10));
  const map = (g) => ({ home_team: g.teams?.home?.team?.name, away_team: g.teams?.away?.team?.name,
    home_score: g.teams?.home?.score ?? null, away_score: g.teams?.away?.score ?? null,
    status: g.status?.detailedState, date: g.gameDate });
  const d = await getJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${enc(date)}`);
  let games = (d.dates?.[0]?.games || []).map(map);
  let note = "";
  if (!games.length) {
    const base = new Date(date + "T00:00:00Z");
    const start = new Date(base - 240 * 864e5).toISOString().slice(0, 10);
    const end = new Date(base.getTime() + 180 * 864e5).toISOString().slice(0, 10);
    const r = await getJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&startDate=${start}&endDate=${end}`);
    const all = (r.dates || []).flatMap((x) => x.games || []).map(map);
    const finals = all.filter((g) => g.date.slice(0, 10) <= date && g.home_score !== null).slice(-5);
    const next = all.filter((g) => g.date.slice(0, 10) > date).slice(0, 3);
    games = finals;
    note = ` No MLB games on ${date} (offseason/off day). Most recent finals: ${finals.map((g) => `${g.date.slice(0, 10)} ${g.away_team} ${g.away_score} at ${g.home_team} ${g.home_score} (${g.status})`).join("; ") || "none in range"}. Next scheduled: ${next.map((g) => `${g.date.slice(0, 10)} ${g.away_team} at ${g.home_team}`).join("; ") || "not yet published"}.`;
  }
  const g0 = games[games.length - 1] || games[0];
  return { game: p.game || `MLB ${date}`, home_team: g0?.home_team, away_team: g0?.away_team,
    home_score: g0?.home_score, away_score: g0?.away_score, status: g0?.status, date,
    winner: g0 && g0.home_score !== null && g0.away_score !== null ? (g0.home_score > g0.away_score ? g0.home_team : g0.away_team) : null,
    games, as_of: now(),
    answer: (games.length && !note ? `MLB games on ${date}: ${games.map((g) => `${g.away_team} ${g.away_score ?? "-"} at ${g.home_team} ${g.home_score ?? "-"} (${g.status})`).join("; ")}.` : `MLB score check for ${date}.${note}`) + ` Source: MLB Stats API, fetched ${now()}.`,
    source: "https://statsapi.mlb.com" };
}
async function nhl(p) {
  const date = String(p.date || new Date().toISOString().slice(0, 10));
  const d = await getJson(`https://api-web.nhle.com/v1/schedule/${enc(date)}`);
  const day = (d.gameWeek || []).find((x) => x.date === date) || d.gameWeek?.[0];
  const games = (day?.games || []).map((g) => ({ home_team: g.homeTeam?.placeName?.default, away_team: g.awayTeam?.placeName?.default,
    home_score: g.homeTeam?.score ?? null, away_score: g.awayTeam?.score ?? null, status: g.gameState, date: g.startTimeUTC }));
  const g0 = games[0];
  return { game: p.game || `NHL ${date}`, home_team: g0?.home_team, away_team: g0?.away_team,
    home_score: g0?.home_score, away_score: g0?.away_score, status: g0?.status, date,
    winner: g0 && g0.home_score !== null ? (g0.home_score > g0.away_score ? g0.home_team : g0.away_team) : null,
    games, as_of: now(),
    answer: games.length ? `NHL games on ${date}: ${games.map((g) => `${g.away_team} ${g.away_score ?? "-"} at ${g.home_team} ${g.home_score ?? "-"} (${g.status})`).join("; ")}.` : `No NHL games scheduled on ${date}.`,
    source: "https://api-web.nhle.com" };
}

async function weatherCity(p) {
  const loc = String(p.location || "London");
  const g = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${enc(loc)}&count=1&language=en&format=json`);
  const place = g.results?.[0];
  if (!place) throw new Error(`place not found: ${loc}`);
  const readings = [];
  const settled = await Promise.allSettled([
    getJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&timezone=auto`)
      .then((d) => ({ source: "Open-Meteo", temperature_c: d.current?.temperature_2m, humidity_pct: d.current?.relative_humidity_2m, wind_kmh: d.current?.wind_speed_10m, observed_at: d.current?.time })),
    fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${place.latitude}&lon=${place.longitude}`,
      { headers: { "User-Agent": "sadio-telegraph-miners/1.0 github.com/sadiomonro-boop/telegraph-miners-part2", Accept: "application/json" } })
      .then(async (r) => { if (!r.ok) throw new Error("met.no " + r.status); const d = await r.json();
        const t = d.properties?.timeseries?.[0];
        return { source: "MET Norway", temperature_c: t?.data?.instant?.details?.air_temperature, observed_at: t?.time }; }),
    getJson(`https://wttr.in/${enc(place.name)}?format=j1`)
      .then((d) => ({ source: "wttr.in", temperature_c: num(d.current_condition?.[0]?.temp_C), observed_at: d.current_condition?.[0]?.observation_time })),
  ]);
  for (const r of settled) if (r.status === "fulfilled" && r.value.temperature_c !== null && r.value.temperature_c !== undefined) readings.push(r.value);
  if (!readings.length) throw new Error("all weather sources failed");
  const temps = readings.map((r) => r.temperature_c).sort((a, b) => a - b);
  const median = temps.length % 2 ? temps[(temps.length - 1) / 2] : (temps[temps.length / 2 - 1] + temps[temps.length / 2]) / 2;
  const primary = readings[0];
  return { location: `${place.name}, ${place.country}`, latitude: place.latitude, longitude: place.longitude,
    temperature_c: median, humidity_pct: primary.humidity_pct ?? null, wind_kmh: primary.wind_kmh ?? null,
    readings, observed_at: primary.observed_at, as_of: now(),
    answer: `Current air temperature in ${place.name}, ${place.country} is ${median} degrees Celsius (median of ${readings.map((r) => `${r.source} ${r.temperature_c}C`).join(", ")}).`,
    source: readings.map((r) => r.source).join(" + ") };
}
const ROUTES = {
  "/gas-price": gasPrice, "/stellar": stellar, "/tezos": tezos, "/coinpaprika": coinpaprika,
  "/manifold": manifold, "/kalshi": kalshi, "/stablecoin-supply": stablecoinSupply,
  "/yield-rates": yieldRates, "/dex-liquidity": dexLiquidity, "/beacon-validator": beaconValidator,
  "/mempool-mining": mempoolMining, "/bitcoin": blockstream,
  "/academic-search": europePmc, "/datacite": dataCite, "/openlibrary": openLibrary,
  "/wikipedia": wikipedia, "/news": gdelt, "/species": gbif, "/drug-label": fda,
  "/clinical-trials": clinicalTrials, "/natural-events": eonet, "/iss": iss,
  "/cve": cveTriage, "/internetdb": internetDb, "/package-security": osvSecurity,
  "/email-security": emailSecurity, "/ssl-check": sslCheck, "/status": statusPage,
  "/ip-geo": ipGeo, "/grid-price": gridPrice, "/grammar": grammar,
  "/sentiment": sentiment, "/keywords": keywords, "/summarize": summarize, "/entities": entities,
  "/mlb": mlb, "/nhl": nhl, "/weather-city": weatherCity,
};
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const params = Object.fromEntries(url.searchParams.entries());
    if (request.method === "POST") {
      try { Object.assign(params, await request.clone().json()); } catch {}
    }
    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ service: "sadio-telegraph-miners", status: "ok", routes: Object.keys(ROUTES), as_of: now() });
    }
    const handler = ROUTES[url.pathname];
    if (!handler) return json({ error: "unknown route", routes: Object.keys(ROUTES) }, 404);
    try {
      const out = await handler(params);
      return json({ ...out, fetched_at: now() });
    } catch (e) {
      return json({ error: String(e.message || e), route: url.pathname, as_of: now() }, 502);
    }
  },
};
