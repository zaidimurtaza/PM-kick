import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { getMyWork } from "@/lib/store";

/** Tasks assigned to the caller across every team (the "My Work" view). */
export async function GET() {
  return withAuth(async (user) => {
    return NextResponse.json({ tasks: await getMyWork(user.tenantId, user.id) });
  });
}
