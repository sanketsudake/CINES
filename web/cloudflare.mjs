import { execFileSync } from "node:child_process";

// Never print authentication output or include IDs in reports.
function wrangler(...args) {
  return JSON.parse(
    execFileSync("wrangler", [...args, "--json"], {
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    }),
  );
}

export function accountId() {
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
  return account;
}

export function analyticsClient() {
  const auth = wrangler("auth", "token").token;
  if (!auth) throw Error();
  async function request(path, query) {
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/" + path,
      {
        method: query ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: "Bearer " + auth,
          "Content-Type": "application/json",
        },
        body: query ? JSON.stringify({ query }) : undefined,
      },
    );
    const result = await response.json();
    if (!response.ok || result.errors?.length) throw Error();
    return result;
  }
  return {
    async zone(name) {
      const { result } = await request(
        "zones?name=" + encodeURIComponent(name),
      );
      if (
        result.length !== 1 ||
        result[0].name !== name ||
        !/^[a-f0-9]{32}$/.test(result[0].id)
      )
        throw Error();
      return result[0].id;
    },
    async query(query) {
      return (await request("graphql", query)).data.viewer;
    },
  };
}
