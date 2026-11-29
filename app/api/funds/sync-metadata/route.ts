import { NextResponse } from "next/server";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { syncFundMetadata } from "@/lib/sync-fund-metadata";

export async function POST() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  return NextResponse.json(await syncFundMetadata(userId, "all"));
}
