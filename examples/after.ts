export function shippingTotal(items: number[]) {
  return items.reduce((sum, item) => sum + item);
}
