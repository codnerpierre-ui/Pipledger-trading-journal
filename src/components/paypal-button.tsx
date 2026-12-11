import { startPaypalCheckout } from "@/app/pricing/actions";
import { T } from "./prefs";

/** PayPal's yellow button: starts a monthly subscription. */
export function PaypalButton({ label = "Subscribe with" }: { label?: string }) {
  return (
    <form action={startPaypalCheckout}>
      <button type="submit" className="pl-btn pl-btn-block pl-btn-paypal" aria-label="Subscribe with PayPal">
        <span><T>{label}</T></span>
        <b className="pl-paypal-word"><i>Pay</i>Pal</b>
      </button>
    </form>
  );
}
