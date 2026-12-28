// Verify only after an admission check. Never send invitations or seat keys
// to the challenge provider, or accept a token for a different action.
export async function verifyCreation(
  secret: string,
  response: string,
  hostname: string,
  requestId: string,
  request = fetch,
) {
  try {
    const result = await request(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response }),
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!result.ok) return false;
    const data: {
      success?: boolean;
      hostname?: string;
      action?: string;
      cdata?: string;
    } = await result.json();
    return (
      data.success === true &&
      data.hostname === hostname &&
      data.action === "create_room" &&
      data.cdata === requestId
    );
  } catch {
    return false;
  }
}
