import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { applyPaypalSubscription, getSubscription } from "@/lib/paypal-billing";

/** PayPal sends the trader back here after they approve the subscription. */
export async function GET(request: Request) {
  const user = await getUser();
  if (!user) redirect("/api/auth/google?next=/settings");
  const id = new URL(request.url).searchParams.get("subscription_id") ?? "";
  if (!/^I-[A-Z0-9]{6,40}$/.test(id)) redirect("/pricing?checkout=cancelled");
  let ok = false;
  try {
    // Read it from PayPal (never trust the query string), and only for the user who started it.
    ok = await applyPaypalSubscription(await getSubscription(id), user.id);
  } catch (e) {
    console.error(e);
  }
  redirect(ok ? "/settings?checkout=success" : "/pricing?error=paypal-failed");
}
