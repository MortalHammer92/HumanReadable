// Example: HumanReadable should flag `checkout` with HR001 long-function, its parameter `items`
// with HR003 vague-name, and the numbers 0.1, 50, 4.9, 20 and 0.2 with HR004 magic-number.
// It should leave the short `itemTotal` function alone.

interface CartItem {
  name: string;
  price: number;
  quantity: number;
}

export function itemTotal(item: CartItem): number {
  return item.price * item.quantity;
}

export const checkout = (items: CartItem[], couponCode: string | null, country: string): string => {
  let subtotal = 0;
  let itemCount = 0;
  const lines: string[] = [];
  for (const item of items) {
    const total = item.price * item.quantity;
    subtotal += total;
    itemCount += item.quantity;
    lines.push(`${item.name} x${item.quantity}: ${total.toFixed(2)}`);
  }
  let discount = 0;
  if (couponCode === "WELCOME10") {
    discount = subtotal * 0.1;
  } else if (couponCode === "FREESHIP") {
    discount = 0;
  } else if (couponCode !== null) {
    lines.push(`Unknown coupon: ${couponCode}`);
  }
  let shipping = 0;
  if (country === "FR") {
    shipping = subtotal > 50 ? 0 : 4.9;
  } else if (country === "BE" || country === "CH") {
    shipping = 9.9;
  } else {
    shipping = 19.9;
  }
  if (couponCode === "FREESHIP") {
    shipping = 0;
  }
  if (itemCount === 0) {
    lines.push("Your cart is empty.");
  }
  if (itemCount > 20) {
    lines.push("Large order: delivery may take longer.");
  }
  const vat = (subtotal - discount) * 0.2;
  const total = subtotal - discount + shipping + vat;
  lines.push("----");
  lines.push(`Items: ${itemCount}`);
  lines.push(`Subtotal: ${subtotal.toFixed(2)}`);
  lines.push(`Discount: -${discount.toFixed(2)}`);
  lines.push(`Shipping: ${shipping.toFixed(2)}`);
  lines.push(`VAT: ${vat.toFixed(2)}`);
  lines.push(`Total: ${total.toFixed(2)}`);
  return lines.join("\n");
};
