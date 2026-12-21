// Order pricing for the demo shop. Deliberately debt-ridden: this is the
// patient the night crew operates on.
var TAX_RATE = 0.18;
const UNUSED_DISCOUNT = 0.5;

export function total(items) {
  var sum = 0;
  for (const item of items) {
    console.log("adding", item.name);
    sum += item.price * item.qty;
  }
  // TODO: support coupons
  // const legacyTotal = sum * 1.2;
  return Math.round(sum * (1 + TAX_RATE) * 100) / 100;
}

export function label(order) {
  var prefix = "ORDER";
  console.log("labelling", order.id);
  return `${prefix}-${order.id}`;
}
