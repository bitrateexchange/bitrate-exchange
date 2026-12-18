import { NextRequest, NextResponse } from "next/server";
import { deriveDepositIdentity } from "@/lib/server/addresses";
import { buildSessionCookieHeader, signSessionToken, verifyGoogleCredential } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { upsertExchangeUser } from "@/lib/server/ledger";
import type { ExperienceLevel } from "@/lib/types";

/**
 * Phase-1 Centralized Exchange Account Provisioner:
 * Reuses shared server deposit identity derivation and persists to Neon Postgres when configured.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      credential?: string;
      email?: string;
      name?: string;
      age?: number;
      experienceLevel?: ExperienceLevel;
      picture?: string;
    };

    let email = (body.email || "").trim().toLowerCase();
    let verifiedName = (body.name || "").trim();
    let picture = body.picture;

    if (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || process.env.NODE_ENV === "production") {
      if (!body.credential) {
        return NextResponse.json(
          { error: "Google OAuth credential is required." },
          { status: 401 }
        );
      }
      const verified = await verifyGoogleCredential(body.credential);
      if (!verified) {
        return NextResponse.json({ error: "Invalid Google credential." }, { status: 401 });
      }
      email = verified.email;
      if (!verifiedName) verifiedName = verified.name;
      picture = verified.picture;
    }

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Valid Google email required." }, { status: 400 });
    }

    if (isDatabaseConfigured()) {
      const user = await upsertExchangeUser({
        email,
        name: verifiedName,
        age: body.age,
        experienceLevel: body.experienceLevel,
        picture,
      });
      const token = signSessionToken({ uid: user.uid, email: user.email });
      const res = NextResponse.json({
        ...user,
        custodyModel: "centralized-pooled",
        persistence: "neon-postgres",
      });
      res.cookies.set(buildSessionCookieHeader(token));
      return res;
    }

    const { uid, depositAddresses } = deriveDepositIdentity(email);
    const token = signSessionToken({ uid, email });
    const res = NextResponse.json({
      uid,
      email,
      name: verifiedName || email.split("@")[0],
      age: body.age,
      experienceLevel: body.experienceLevel || "beginner",
      picture,
      depositAddress: depositAddresses.evm,
      depositAddresses,
      custodyModel: "centralized-pooled",
      persistence: "local-fallback",
    });
    res.cookies.set(buildSessionCookieHeader(token));
    return res;
  } catch {
    return NextResponse.json({ error: "Failed to provision exchange account." }, { status: 500 });
  }
}
