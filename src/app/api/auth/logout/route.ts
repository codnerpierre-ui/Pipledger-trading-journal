import { NextResponse, type NextRequest } from "next/server";
import { deleteSession } from "@/lib/auth";
import { appOrigin } from "@/lib/google";
import { SESSION_COOKIE } from "@/lib/session-token";

/** Sign out: forget this browser's session. POST only, so a link can't sign you out. */
export async function POST(request: NextRequest) {
  await deleteSession(request.cookies.get(SESSION_COOKIE)?.value);
  const res = NextResponse.redirect(`${appOrigin(request.url)}/`, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
