import { accountId, analyticsClient } from "./cloudflare.mjs";

async function report() {
  const account = accountId();
  const date = new Date().toISOString().slice(0, 10);
  const since = date + "T00:00:00Z";
  const query = `{viewer{accounts(filter:{accountTag:"${account}"}) {
    workersInvocationsAdaptive(limit:1,filter:{datetime_geq:"${since}"}){sum{requests errors}}
    durableObjectsPeriodicGroups(limit:1,filter:{datetime_geq:"${since}"}){sum{rowsRead rowsWritten exceededCpuErrors exceededMemoryErrors fatalInternalErrors}}
  }}}`;
  const [data] = (await analyticsClient().query(query)).accounts;
  function sums(groups) {
    if (!Array.isArray(groups)) throw Error();
    return groups.length ? groups[0].sum : null;
  }
  const workers = sums(data.workersInvocationsAdaptive);
  const storage = sums(data.durableObjectsPeriodicGroups);
  console.log("Account estimates since " + date + " 00:00 UTC");
  function usage(label, count, limit) {
    if (count === undefined) {
      console.log(label + " — no data");
      return;
    }
    if (!Number.isFinite(count)) throw Error();
    const band = [85, 70, 50].find((n) => count >= (limit * n) / 100);
    console.log(
      label +
        "   " +
        count +
        " / " +
        limit +
        (band ? "   ALERT ≥ " + band + "%" : ""),
    );
    if (band) process.exitCode = 2;
  }
  usage("Worker requests", workers?.requests, 100000);
  usage("SQLite rows written", storage?.rowsWritten, 100000);
  usage("SQLite rows read", storage?.rowsRead, 5000000);
  const errors =
    (workers?.errors ?? 0) +
    (storage?.exceededCpuErrors ?? 0) +
    (storage?.exceededMemoryErrors ?? 0) +
    (storage?.fatalInternalErrors ?? 0);
  if (errors) {
    console.warn("ALERT   Worker or resource errors", errors);
    process.exitCode = 2;
  }
}

report().catch(() => {
  console.error(
    "Usage unavailable. Check Wrangler login, account selection and Analytics access.",
  );
  process.exitCode = 1;
});
