// DuckDB-WASM setup: the census tables are Parquet files queried directly in the browser.
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

let conn;
let ready;

/** Start loading DuckDB in the background; queries wait for it. The library is loaded on demand so the map can draw first. */
export function initDB(dataBase) {
  ready ??= open(dataBase);
  return ready;
}

async function open(dataBase) {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  for (const f of ['census.parquet', 'citywide.parquet']) {
    const url = new URL(dataBase + f, window.location.href).href;
    await db.registerFileURL(f, url, duckdb.DuckDBDataProtocol.HTTP, false);
  }
  conn = await db.connect();
  // The citywide summary is small: load it into memory once.
  await conn.query(`CREATE TABLE cw AS SELECT * FROM 'citywide.parquet'`);
  // The main table stays remote; DuckDB fetches only the row groups it needs.
  await conn.query(`CREATE VIEW census AS SELECT * FROM 'census.parquet'`);
  return conn;
}

const toPlain = (v) => (typeof v === 'bigint' ? Number(v) : v);

/** Run a parameterised query and return plain JS objects. */
export async function q(sql, ...params) {
  await ready;
  const stmt = await conn.prepare(sql);
  try {
    const res = await stmt.query(...params);
    return res.toArray().map((row) => {
      const o = row.toJSON();
      for (const k in o) o[k] = toPlain(o[k]);
      return o;
    });
  } finally {
    await stmt.close();
  }
}
