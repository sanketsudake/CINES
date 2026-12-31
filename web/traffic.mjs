import { analyticsClient } from "./cloudflare.mjs";
import { hosting } from "./hosting.mjs";

const host = hosting.play.host;
const day = 86400000;
function iso(ms) {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

// Keep each query within a 24-hour window on Free. Do not request paths,
// query strings, referrers, IP addresses, user agents or client identifiers.
async function report() {
  const client = analyticsClient();
  const zone = await client.zone(hosting.zone);
  const end = Date.now() - 300000;
  const rows = [];
  for (let i = 6; i >= 0; i--) {
    const until = end - i * day;
    const since = until - day;
    const period = `datetime_geq:"${iso(since)}",datetime_lt:"${iso(until)}",clientRequestHTTPHost:"${host}",requestSource:"eyeball",userAgent_neq:"CINES-Test"`;
    const query = `{viewer{zones(filter:{zoneTag:"${zone}"}) {
      pages:httpRequestsAdaptiveGroups(limit:8,filter:{${period},edgeResponseContentTypeName:"html",edgeResponseStatus:200,clientRequestPath:"/"}){dimensions{clientDeviceType} count sum{visits}}
      requests:httpRequestsAdaptiveGroups(limit:1,filter:{${period}}){count}
      upgrades:httpRequestsAdaptiveGroups(limit:1,filter:{${period},edgeResponseStatus:101,clientRequestPath_in:["/cines/web/v1","/cines/v1"]}){count}
      refused:httpRequestsAdaptiveGroups(limit:1,filter:{${period},edgeResponseStatus_in:[403,429]}){count}
      errors:httpRequestsAdaptiveGroups(limit:1,filter:{${period},edgeResponseStatus_geq:500,edgeResponseStatus_lt:600}){count}
    }}}`;
    const [data] = (await client.query(query)).zones;
    const total = (groups, measure = (group) => group.count) =>
      groups.reduce((sum, group) => {
        const n = measure(group);
        if (!Number.isFinite(n)) throw Error();
        return sum + n;
      }, 0);
    const device = (name) =>
      total(data.pages.filter((g) => g.dimensions.clientDeviceType === name));
    rows.push({
      from: iso(since),
      visits: total(data.pages, (g) => g.sum.visits),
      pages: total(data.pages),
      mobile: device("mobile"),
      desktop: device("desktop"),
      tablet: device("tablet"),
      requests: total(data.requests),
      upgrades: total(data.upgrades),
      refused: total(data.refused),
      errors: total(data.errors),
    });
  }
  console.log(host + " estimates for seven 24-hour periods ending " + iso(end));
  console.table(rows);
}
report().catch(() => {
  console.error(
    "Traffic unavailable. Check Wrangler login, zone read and Analytics access.",
  );
  process.exitCode = 1;
});
