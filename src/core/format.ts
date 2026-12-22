import type { Input, Parameter, Shape } from "./types.ts";

export function inputText(value: Input): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (Array.isArray(value)) return "[" + value.map(inputText).join(", ") + "]";
  if (value !== null && typeof value === "object") return "{ " + Object.entries(value)
    .map(([key, item]) => "[" + JSON.stringify(key) + "]: " + inputText(item)).join(", ") + " }";
  return JSON.stringify(value);
}

function shapeText(shape: Shape): string {
  switch (shape.kind) {
    case "literal":
      return shape.value === undefined ? "undefined" : Object.is(shape.value, -0) ? "-0" : JSON.stringify(shape.value);
    case "union":
      return shape.options.map(shapeText).join(" | ");
    case "array":
      return `Array<${shapeText(shape.element)}>`;
    case "tuple": {
      const slots = shape.slots.map(({ shape, optional }) => optional ? `(${shapeText(shape)})?` : shapeText(shape));
      if (shape.rest) slots.push(`...Array<${shapeText(shape.rest)}>`);
      return `[${slots.join(", ")}]`;
    }
    case "object":
      return `{ ${Object.entries(shape.fields).map(([key, { shape, optional }]) =>
        `${JSON.stringify(key)}${optional ? "?" : ""}: ${shapeText(shape)}`).join(", ")} }`;
    default:
      return shape.kind;
  }
}

export function guessedParameters(parameters: readonly Parameter[]): string[] {
  return parameters.filter(({ guessed }) => guessed).map(({ name, shape, optional, rest }) =>
    `${rest ? "..." : ""}${name}${optional ? "?" : ""}: ${shapeText(shape)}`);
}
