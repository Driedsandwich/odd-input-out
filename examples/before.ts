export function shippingTotal(items: number[]) {
  return items.length === 0 ? 0 : items.reduce((sum, item) => sum + item);
}
