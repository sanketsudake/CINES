import { execFileSync } from "node:child_process";

// The dashboard measures the whole account. Never print authentication
// output or include IDs, addresses, game data or URLs in the report.
function wrangler(...args) {
  return JSON.parse(
    execFileSync("wrangler", [...args, "--json"], {
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    }),
  );
}

async function report() {
  const accounts = wrangler("whoami").accounts;
  const account =
    process.env.CLOUDFLARE_ACCOUNT_ID ??
    (accounts.length === 1 ? accounts[0].id : undefined);
  if (
    !account ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !accounts.some((a) => a.id === account)
  )
    throw Error();
  const auth = wrangler("auth", "token").token;
  if (!auth) throw Error();
  const date = new Date().toISOString().slice(0, 10);
  const since = date + "T00:00:00Z";
  const query = `{viewer{accounts(filter:{accountTag:"${account}"}) {
    workersInvocationsAdaptive(limit:1,filter:{datetime_geq:"${since}"}){sum{requests errors}}
    durableObjectsPeriodicGroups(limit:1,filter:{datetime_geq:"${since}"}){sum{rowsRead rowsWritten exceededCpuErrors exceededMemoryErrors fatalInternalErrors}}
  }}}`;
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: "Bearer " + auth,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length) throw Error();
  const [data] = result.data.viewer.accounts;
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
