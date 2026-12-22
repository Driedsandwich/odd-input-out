import ts from "typescript";
import type { Analysis, Parameter, Shape, Slot } from "./types.ts";

type Declaration = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
type LocalType = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;

const number: Shape = { kind: "number" };
const string: Shape = { kind: "string" };
const boolean: Shape = { kind: "boolean" };
const undefinedShape: Shape = { kind: "literal", value: undefined };
const fallback: Shape = { kind: "union", options: [number, string, boolean] };

function union(options: Shape[]): Shape {
  const distinct = [...new Map(options.flatMap((option) => option.kind === "union" ? option.options : [option])
    .map((option) => [JSON.stringify(option, (_key, value: unknown) => Object.is(value, -0) ? { negativeZero: true } : value), option])).values()];
  return distinct.length === 1 ? distinct[0]! : { kind: "union", options: distinct };
}

function unparenthesize(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

function literal(expression: ts.Expression): Shape | undefined {
  if (ts.isNumericLiteral(expression)) return { kind: "literal", value: Number(expression.text) };
  if (ts.isStringLiteralLike(expression)) return { kind: "literal", value: expression.text };
  if (expression.kind === ts.SyntaxKind.TrueKeyword) return { kind: "literal", value: true };
  if (expression.kind === ts.SyntaxKind.FalseKeyword) return { kind: "literal", value: false };
  if (expression.kind === ts.SyntaxKind.NullKeyword) return { kind: "literal", value: null };
  if (ts.isIdentifier(expression) && expression.text === "undefined") return undefinedShape;
  if (ts.isPrefixUnaryExpression(expression) && ts.isNumericLiteral(expression.operand)) {
    const value = Number(expression.operand.text);
    if (expression.operator === ts.SyntaxKind.MinusToken) return { kind: "literal", value: -value };
    if (expression.operator === ts.SyntaxKind.PlusToken) return { kind: "literal", value };
  }
  return undefined;
}

function fieldName(name: ts.PropertyName): string {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) {
    const value = literal(name.expression);
    if (value?.kind === "literal" && (typeof value.value === "string" || typeof value.value === "number")) {
      return String(value.value);
    }
  }
  throw new Error("Computed property name is outside the supported input types");
}

export function analyse(source: string, functionName?: string): Analysis {
  const file = ts.createSourceFile("function.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const types = new Map<string, LocalType[]>();
  const functions: { fn: Declaration; name: string; exportName: string | null; expression?: ts.Expression }[] = [];
  const aliases = new Map<string, string>();
  const hasModifier = (node: ts.HasModifiers, kind: ts.SyntaxKind) =>
    ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false;

  function addExpression(expression: ts.Expression, name: string, exportName: string | null, bare = false) {
    const fn = unparenthesize(expression);
    if (ts.isFunctionExpression(fn) || ts.isArrowFunction(fn)) {
      functions.push({ fn, name, exportName, ...(bare ? { expression } : {}) });
    }
  }

  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) || ts.isImportEqualsDeclaration(statement) ||
        (ts.isExportDeclaration(statement) && statement.moduleSpecifier)) {
      throw new Error("Provide self-contained source without imports or external re-exports");
    }
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      const name = statement.name.text;
      types.set(name, [...(types.get(name) ?? []), statement]);
    }
    if (ts.isFunctionDeclaration(statement) && statement.body) {
      const name = statement.name?.text ?? "anonymous";
      const exportName = hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? "default"
        : hasModifier(statement, ts.SyntaxKind.ExportKeyword) ? name : null;
      functions.push({ fn: statement, name, exportName });
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer) {
          const name = declaration.name.text;
          addExpression(declaration.initializer, name, hasModifier(statement, ts.SyntaxKind.ExportKeyword) ? name : null);
        }
      }
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const expression = unparenthesize(statement.expression);
      if (ts.isIdentifier(expression)) aliases.set("default", expression.text);
      else addExpression(statement.expression, "default", "default");
    }
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly &&
        statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly) aliases.set(element.name.text, (element.propertyName ?? element.name).text);
      }
    }
    if (ts.isExpressionStatement(statement)) addExpression(statement.expression, "anonymous", null, true);
  }

  const exported = new Map(functions.flatMap((candidate) =>
    candidate.exportName === null ? [] : [[candidate.exportName, candidate] as const]));
  for (const [name, local] of aliases) {
    const candidate = functions.find((entry) => entry.name === local);
    if (candidate) exported.set(name, { ...candidate, exportName: name });
  }
  const distinctExports = new Set([...exported.values()].map((candidate) => candidate.fn));
  const firstExport = exported.values().next().value;
  const selected = functionName !== undefined ? exported.get(functionName)
    : exported.get("default") ?? (distinctExports.size === 1 ? firstExport
      : functions.length === 1 && exported.size === 0 ? functions[0] : undefined);
  const available = [...exported.keys()].join(", ") || "(none)";
  if (!selected) {
    if (functionName !== undefined) {
      throw new Error(`No exported function named "${functionName}". Available exports: ${available}.`);
    }
    throw new Error(`Expected a default export, one exported function, or one top-level function. Use --function or enter a function name. Available exports: ${available}.`);
  }
  const typeParameters = new Set(selected.fn.typeParameters?.map((parameter) => parameter.name.text));

  interface TypeContext {
    guess(whole: boolean): Shape;
    visited: ReadonlySet<string>;
    whole: boolean;
  }

  function members(nodes: ts.NodeArray<ts.TypeElement>, context: TypeContext): Record<string, Slot> {
    const fields: Record<string, Slot> = Object.create(null) as Record<string, Slot>;
    for (const member of nodes) {
      if (!ts.isPropertySignature(member) || !member.type) {
        throw new Error("Object input types must contain typed properties");
      }
      fields[fieldName(member.name)] = { shape: readType(member.type, { ...context, whole: false }), optional: Boolean(member.questionToken) };
    }
    return fields;
  }

  function localType(name: string, context: TypeContext): Shape {
    const { visited } = context;
    const declarations = types.get(name);
    if (!declarations || visited.has(name) || declarations.some((node) => node.typeParameters?.length)) {
      throw new Error("Unsupported, recursive, or unresolved input type: " + name);
    }
    const path = { ...context, visited: new Set([...visited, name]) };
    const first = declarations[0]!;
    if (ts.isTypeAliasDeclaration(first)) return readType(first.type, path);
    const fields: Record<string, Slot> = Object.create(null) as Record<string, Slot>;
    for (const declaration of declarations) {
      if (!ts.isInterfaceDeclaration(declaration)) throw new Error("Conflicting local type declarations: " + name);
      for (const clause of declaration.heritageClauses ?? []) {
        for (const base of clause.types) {
          if (!ts.isIdentifier(base.expression) || base.typeArguments?.length) {
            throw new Error("Interface bases must be non-generic local object types");
          }
          const parent = localType(base.expression.text, path);
          if (parent.kind !== "object") throw new Error("Interface bases must describe objects");
          Object.assign(fields, parent.fields);
        }
      }
      Object.assign(fields, members(declaration.members, path));
    }
    return { kind: "object", fields };
  }

  function readType(node: ts.TypeNode, context: TypeContext): Shape {
    if (node.kind === ts.SyntaxKind.AnyKeyword || node.kind === ts.SyntaxKind.UnknownKeyword) {
      return context.guess(context.whole);
    }
    const child = { ...context, whole: false };
    if (node.kind === ts.SyntaxKind.NumberKeyword) return number;
    if (node.kind === ts.SyntaxKind.StringKeyword) return string;
    if (node.kind === ts.SyntaxKind.BooleanKeyword) return boolean;
    if (node.kind === ts.SyntaxKind.UndefinedKeyword) return undefinedShape;
    if (ts.isLiteralTypeNode(node)) {
      const value = literal(node.literal);
      if (value) return value;
    }
    if (ts.isUnionTypeNode(node)) return union(node.types.map((option) => readType(option, context)));
    if (ts.isParenthesizedTypeNode(node) ||
        (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword)) {
      return readType(node.type, context);
    }
    if (ts.isArrayTypeNode(node)) return { kind: "array", element: readType(node.elementType, child) };
    if (ts.isTupleTypeNode(node)) {
      const slots: Slot[] = [];
      let rest: Shape | undefined;
      for (const element of node.elements) {
        const named = ts.isNamedTupleMember(element);
        const slot = named || ts.isOptionalTypeNode(element) || ts.isRestTypeNode(element) ? element.type : element;
        const shape = readType(slot, child);
        if (ts.isRestTypeNode(element) || (named && element.dotDotDotToken)) {
          if (shape.kind !== "array" || element !== node.elements.at(-1)) {
            throw new Error("Tuple rest elements must be trailing arrays");
          }
          rest = shape.element;
        } else {
          slots.push({ shape, optional: ts.isOptionalTypeNode(element) || (named && Boolean(element.questionToken)) });
        }
      }
      return { kind: "tuple", slots, ...(rest ? { rest } : {}) };
    }
    if (ts.isTypeLiteralNode(node)) return { kind: "object", fields: members(node.members, child) };
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      if (node.typeArguments?.length === 1 && ["Array", "ReadonlyArray"].includes(node.typeName.text)) {
        return { kind: "array", element: readType(node.typeArguments[0]!, child) };
      }
      if (!node.typeArguments?.length) {
        const name = node.typeName.text;
        if (typeParameters.has(name) && context.visited.size === 0) return context.guess(context.whole);
        return localType(name, context);
      }
    }
    throw new Error("Unsupported input type: " + node.getText(file));
  }

  const parameters: Parameter[] = selected.fn.parameters.map((parameter, index) => {
    if (ts.isIdentifier(parameter.name) && parameter.name.text === "this") {
      throw new Error("Explicit receivers are outside the supported input types");
    }
    const name = ts.isIdentifier(parameter.name) ? parameter.name.text : "arg" + (index + 1);
    let guessed = false;
    function guess(whole: boolean) {
      guessed = true;
      return whole ? infer(parameter.name, parameter.initializer, selected!.fn.body) : fallback;
    }
    let shape: Shape;
    try {
      shape = parameter.type ? readType(parameter.type, { guess, visited: new Set(), whole: true }) : guess(true);
      if (parameter.dotDotDotToken && shape.kind !== "array" && shape.kind !== "tuple") {
        if (!guessed) throw new Error("Unsupported rest input type. Use an array or tuple.");
        shape = { kind: "array", element: parameter.type ? shape : fallback };
      }
    } catch (error) {
      throw new Error(`Parameter "${name}". ${error instanceof Error ? error.message : String(error)}`);
    }
    return {
      name, shape, optional: Boolean(parameter.questionToken || parameter.initializer),
      guessed, rest: Boolean(parameter.dotDotDotToken),
    };
  });

  const numbers = new Set<number>();
  const strings = new Set<string>();
  function harvest(node: ts.Node) {
    // Visit literal type nodes too, but ignore import paths and object property identifiers.
    if (ts.isExpression(node)) {
      const value = literal(node);
      if (value?.kind === "literal") {
        if (typeof value.value === "number") {
          numbers.add(value.value);
          if (ts.isPrefixUnaryExpression(node)) return;
        }
        if (typeof value.value === "string") strings.add(value.value);
      }
    } else if (ts.isStringLiteralLike(node)) {
      strings.add(node.text);
    } else if (ts.isNumericLiteral(node)) {
      numbers.add(Number(node.text));
    }
    ts.forEachChild(node, harvest);
  }
  harvest(file);

  let executable = source;
  let entry = selected.exportName;
  if (entry === null) {
    entry = "__behaviouralDiffEntry";
    while (source.includes(entry)) entry += "_";
    if (selected.expression) {
      executable = source.slice(0, selected.expression.getStart(file)) +
        "export const " + entry + " = " + selected.expression.getText(file) + source.slice(selected.expression.end);
    } else if (ts.isFunctionDeclaration(selected.fn) && !selected.fn.name) {
      executable = source.slice(0, selected.fn.getStart(file)) + "export default " + source.slice(selected.fn.getStart(file));
      entry = "default";
    } else {
      executable += "\nexport { " + selected.name + " as " + entry + " };\n";
    }
  }
  const compiled = ts.transpileModule(executable, {
    fileName: "function.ts",
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, isolatedModules: true },
    reportDiagnostics: true,
  });
  const errors = compiled.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error);
  if (errors?.length) throw new Error(errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, "\n")).join("\n"));
  return { name: selected.name, exportName: selected.exportName, parameters,
    literals: { numbers: [...numbers], strings: [...strings] }, program: { code: compiled.outputText, entry } };
}

interface Evidence {
  shapes: Shape[];
  fields: Map<string, Evidence>;
  element?: Evidence;
  length?: boolean;
  optional?: boolean;
}

function evidence(): Evidence {
  return { shapes: [], fields: new Map() };
}

function fromEvidence(item: Evidence): Shape {
  const options = [...item.shapes];
  if (item.element) options.push({ kind: "array", element: fromEvidence(item.element) });
  if (item.fields.size) {
    options.push({ kind: "object", fields: Object.fromEntries([...item.fields].map(([key, child]) =>
      [key, { shape: fromEvidence(child), optional: child.optional ?? false }])) });
  }
  if (item.length && !item.element && !item.fields.size && !options.some((option) => option.kind === "string")) {
    options.push(string, { kind: "array", element: fallback });
  }
  if (options.every((shape) => shape.kind === "literal" && shape.value == null)) options.push(fallback);
  return union(options);
}

function fromInitializer(node: ts.Expression): Shape | undefined {
  const value = literal(node);
  if (value?.kind === "literal") {
    if (typeof value.value === "number") return number;
    if (typeof value.value === "string") return string;
    if (typeof value.value === "boolean") return boolean;
    return value;
  }
  if (ts.isArrayLiteralExpression(node)) {
    const shapes = node.elements.flatMap((element) => {
      const shape = fromInitializer(element);
      return shape ? [shape] : [];
    });
    return { kind: "array", element: shapes.length ? union(shapes) : fallback };
  }
  if (ts.isObjectLiteralExpression(node)) {
    return { kind: "object", fields: Object.fromEntries(node.properties.flatMap((property) => {
      if (!ts.isPropertyAssignment(property)) return [];
      return [[fieldName(property.name), { shape: fromInitializer(property.initializer) ?? fallback, optional: false }]];
    })) };
  }
  return undefined;
}

const arrayMethods = new Set(["at", "every", "filter", "find", "findIndex", "flat", "flatMap", "forEach",
  "join", "map", "pop", "push", "reduce", "reduceRight", "reverse", "shift", "sort", "splice", "unshift"]);
const stringMethods = new Set(["charAt", "charCodeAt", "codePointAt", "endsWith", "match", "normalize",
  "padEnd", "padStart", "replace", "replaceAll", "split", "startsWith", "substring", "toLowerCase",
  "toUpperCase", "trim", "trimEnd", "trimStart"]);
const sharedMethods = new Set(["includes", "indexOf", "lastIndexOf", "slice", "concat"]);
const numericOperators = new Set([ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken, ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.LessThanLessThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken]);

function infer(name: ts.BindingName, initializer: ts.Expression | undefined, body: ts.ConciseBody | undefined): Shape {
  if (ts.isObjectBindingPattern(name)) {
    return { kind: "object", fields: Object.fromEntries(name.elements.filter((item) => !item.dotDotDotToken)
      .map((item) => [fieldName(item.propertyName ?? (item.name as ts.Identifier)),
        { shape: infer(item.name, item.initializer, body), optional: Boolean(item.initializer) }])) };
  }
  if (ts.isArrayBindingPattern(name)) {
    return { kind: "tuple", slots: name.elements.filter((item) => !ts.isBindingElement(item) || !item.dotDotDotToken)
      .map((item) => ts.isBindingElement(item)
        ? { shape: infer(item.name, item.initializer, body), optional: Boolean(item.initializer) }
        : { shape: fallback, optional: false }) };
  }
  const root = evidence();
  const parameterName = name.text;
  const initial = initializer && fromInitializer(initializer);
  if (initial) root.shapes.push(initial);

  function resolve(expression: ts.Expression): Evidence | undefined {
    expression = unparenthesize(expression);
    if (ts.isIdentifier(expression)) return expression.text === parameterName ? root : undefined;
    if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
      const parent = resolve(expression.expression);
      if (!parent) return undefined;
      if (expression.questionDotToken) parent.shapes.push(undefinedShape, { kind: "literal", value: null });
      if (ts.isElementAccessExpression(expression)) {
        const index = literal(expression.argumentExpression);
        if (index?.kind !== "literal" || typeof index.value !== "string") return parent.element ??= evidence();
        return property(parent, index.value);
      }
      return property(parent, expression.name.text);
    }
    return undefined;
  }

  function property(parent: Evidence, key: string): Evidence {
    const child = parent.fields.get(key) ?? evidence();
    parent.fields.set(key, child);
    return child;
  }

  function hint(expression: ts.Expression, shape: Shape) {
    resolve(expression)?.shapes.push(shape);
  }

  function walk(node: ts.Node) {
    if (ts.isTypeNode(node) || ts.isFunctionLike(node)) return;
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (numericOperators.has(operator)) {
        hint(node.left, number);
        hint(node.right, number);
      } else if (operator !== ts.SyntaxKind.EqualsToken &&
                 operator !== ts.SyntaxKind.AmpersandAmpersandToken &&
                 operator !== ts.SyntaxKind.BarBarToken && operator !== ts.SyntaxKind.QuestionQuestionToken) {
        const right = fromInitializer(node.right);
        const left = fromInitializer(node.left);
        if (right) hint(node.left, right);
        if (left) hint(node.right, left);
        if (ts.isTypeOfExpression(node.left) && right?.kind === "string") {
          const type = literal(node.right);
          if (type?.kind === "literal" && ["string", "boolean", "number"].includes(String(type.value))) {
            hint(node.left.expression, { kind: type.value as "string" | "boolean" | "number" });
          }
        }
      }
    }
    if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) hint(node.operand, boolean);
      else hint(node.operand, number);
    }
    if (ts.isPropertyAccessExpression(node)) {
      const parent = resolve(node.expression);
      if (parent) {
        const key = node.name.text;
        if (node.questionDotToken) parent.shapes.push(undefinedShape, { kind: "literal", value: null });
        const called = ts.isCallExpression(node.parent) && node.parent.expression === node;
        if (key === "length") parent.length = true;
        else if (called && stringMethods.has(key)) parent.shapes.push(string);
        else if (called && arrayMethods.has(key)) parent.element ??= evidence();
        else if (called && sharedMethods.has(key)) {
          parent.length = true;
          parent.shapes.push(string);
          parent.element ??= evidence();
        } else if (called && ["toFixed", "toPrecision", "toExponential"].includes(key)) parent.shapes.push(number);
        else if (!called) property(parent, key);
      }
    }
    if (ts.isElementAccessExpression(node)) resolve(node);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const owner = node.expression.expression;
      if (ts.isIdentifier(owner) && owner.text === "Math") {
        node.arguments.forEach((argument) => hint(argument, number));
      }
      if (node.expression.name.text === "isArray" && ts.isIdentifier(owner) && owner.text === "Array" && node.arguments[0]) {
        const item = resolve(node.arguments[0]);
        if (item) item.element ??= evidence();
      }
    }
    const condition = ts.isIfStatement(node) ? node.expression : ts.isConditionalExpression(node) ? node.condition : undefined;
    if (condition && ts.isIdentifier(condition) && condition.text === parameterName && !root.shapes.length) {
      root.shapes.push(boolean);
    }
    ts.forEachChild(node, walk);
  }
  if (body) walk(body);
  return fromEvidence(root);
}
