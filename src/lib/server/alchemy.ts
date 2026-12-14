/**
 * Alchemy Notify API Client:
 * Automatically adds every new Bitrate user's EVM deposit address to Alchemy's
 * Address Activity webhook so deposits are detected without manual work.
 */
export function isAlchemyAutoWatchConfigured(): boolean {
  return Boolean(
    process.env.ALCHEMY_AUTH_TOKEN?.trim() &&
      process.env.ALCHEMY_WEBHOOK_ID?.trim()
  );
}

export async function registerAddressesWithAlchemy(addresses: string[]): Promise<{
  ok: boolean;
  addedCount: number;
  error?: string;
}> {
  const token = process.env.ALCHEMY_AUTH_TOKEN?.trim();
  const webhookIds = (process.env.ALCHEMY_WEBHOOK_ID ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const clean = Array.from(
    new Set(addresses.map((a) => a.trim()).filter((a) => /^0x[a-fA-F0-9]{40}$/.test(a)))
  );

  if (!token || webhookIds.length === 0 || clean.length === 0) {
    return { ok: false, addedCount: 0, error: "Alchemy Auth Token or Webhook ID missing." };
  }

  try {
    // Alchemy allows up to 500 addresses per PATCH request across each configured webhook
    for (const webhookId of webhookIds) {
      for (let i = 0; i < clean.length; i += 500) {
        const batch = clean.slice(i, i + 500);
        const res = await fetch("https://dashboard.alchemy.com/api/update-webhook-addresses", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Alchemy-Token": token,
          },
          body: JSON.stringify({
            webhook_id: webhookId,
            addresses_to_add: batch,
            addresses_to_remove: [],
          }),
          signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          return { ok: false, addedCount: 0, error: `Alchemy API ${res.status}: ${text}` };
        }
      }
    }
    return { ok: true, addedCount: clean.length };
  } catch (err) {
    return {
      ok: false,
      addedCount: 0,
      error: err instanceof Error ? err.message : "Alchemy Notify request failed.",
    };
  }
}
