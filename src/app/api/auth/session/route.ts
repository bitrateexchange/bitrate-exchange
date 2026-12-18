import { NextRequest, NextResponse } from "next/server";
import { deriveDepositIdentity } from "@/lib/server/addresses";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  getServerSession,
  signSessionToken,
  verifyGoogleCredential,
} from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import {
  findExistingExchangeUserUid,
  getUserSnapshotByUid,
  grantSignupBrtBonusOnce,
  upsertExchangeUser,
} from "@/lib/server/ledger";
import type { ExperienceLevel } from "@/lib/types";

export async function GET() {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ authenticated: false, persistence: "local-fallback" });
    }

    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ authenticated: false, persistence: "neon-postgres" });
    }

    const snapshot = await getUserSnapshotByUid(session.uid);
    if (!snapshot.user) {
      return NextResponse.json({ authenticated: false, persistence: "neon-postgres" });
    }

    return NextResponse.json({
      authenticated: true,
      persistence: "neon-postgres",
      ...snapshot,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load session." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      credential?: string;
      email?: string;
      name?: string;
      age?: number;
      experienceLevel?: ExperienceLevel;
      picture?: string;
      ifExistsOnly?: boolean;
      referredByUid?: string;
    };

    const googleClientConfigured = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim());
    let email = (body.email || "").trim().toLowerCase();
    let name = (body.name || "").trim();
    let picture = body.picture;

    if (googleClientConfigured) {
      if (!body.credential) {
        return NextResponse.json(
          { error: "Google OAuth credential is required." },
          { status: 401 }
        );
      }
      const verified = await verifyGoogleCredential(body.credential);
      if (!verified) {
        return NextResponse.json(
          { error: "Google token verification failed." },
          { status: 401 }
        );
      }
      email = verified.email;
      if (!name) name = verified.name;
      picture = verified.picture;
    }

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Valid Google email required." }, { status: 400 });
    }

    if (isDatabaseConfigured()) {
      if (body.ifExistsOnly) {
        const existingUid = await findExistingExchangeUserUid(email);
        if (!existingUid) {
          return NextResponse.json({
            authenticated: false,
            isNewUser: true,
            email,
            name: name || email.split("@")[0],
            picture,
          });
        }
        const awarded = await grantSignupBrtBonusOnce(existingUid);
        const snapshot = await getUserSnapshotByUid(existingUid);
        if (snapshot.user) {
          const token = signSessionToken({ uid: snapshot.user.uid, email: snapshot.user.email });
          const res = NextResponse.json({
            authenticated: true,
            isExistingUser: true,
            brtBonusAwarded: awarded,
            persistence: "neon-postgres",
            user: snapshot.user,
            balances: snapshot.balances,
            trades: snapshot.trades,
            limitOrders: snapshot.limitOrders,
            transfers: snapshot.transfers,
            referralStats: snapshot.referralStats,
          });
          res.cookies.set(buildSessionCookieHeader(token));
          return res;
        }
      }

      const { brtBonusAwarded, referralBonusAwarded, ...profile } = await upsertExchangeUser({
        email,
        name,
        age: body.age,
        experienceLevel: body.experienceLevel,
        picture,
        referredByUid: body.referredByUid,
      });
      const snapshot = await getUserSnapshotByUid(profile.uid);
      const token = signSessionToken({ uid: profile.uid, email: profile.email });
      const res = NextResponse.json({
        authenticated: true,
        brtBonusAwarded,
        referralBonusAwarded,
        persistence: "neon-postgres",
        user: profile,
        balances: snapshot.balances,
        trades: snapshot.trades,
        limitOrders: snapshot.limitOrders,
        transfers: snapshot.transfers,
        referralStats: snapshot.referralStats,
      });
      res.cookies.set(buildSessionCookieHeader(token));
      return res;
    }

    const { uid, depositAddresses } = deriveDepositIdentity(email);
    const token = signSessionToken({ uid, email });
    const res = NextResponse.json({
      authenticated: true,
      brtBonusAwarded: true,
      persistence: "local-fallback",
      user: {
        uid,
        email,
        name: name || email.split("@")[0],
        age: body.age,
        experienceLevel: body.experienceLevel || "beginner",
        picture,
        depositAddress: depositAddresses.evm,
        depositAddresses,
        signedInAt: Date.now(),
      },
    });
    res.cookies.set(buildSessionCookieHeader(token));
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication failed." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(buildClearSessionCookieHeader());
  return res;
}
