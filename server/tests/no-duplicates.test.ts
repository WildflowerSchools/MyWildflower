// npx tsx server/tests/no-duplicates.test.ts   (no database)
//
// Two quiet ways code went dead in this server, each found by the Dec 2026 review:
//  - a class with the same method written twice: the later one wins and the earlier one never runs (server/storage.ts
//    had six of these);
//  - the same method and path registered twice in server/routes: the first one registered answers and the other never
//    does (three of these).
// Both look fine to a reader of either copy. This fails when one comes back.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const root = join(import.meta.dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  if (statSync(p).isDirectory()) return name === "node_modules" ? [] : files(p);
  return /\.ts$/.test(name) && !/\.d\.ts$/.test(name) ? [p] : [];
});

const problems: string[] = [];

// 1. A concrete method defined twice in one class (overload signatures have no body and are not counted).
for (const file of files(root)) {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if (ts.isClassLike(node)) {
      const seen = new Map<string, number>();
      for (const m of node.members) {
        if (!ts.isMethodDeclaration(m) || !m.body || !m.name || !(ts.isIdentifier(m.name) || ts.isStringLiteral(m.name))) continue;
        const isStatic = m.modifiers?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword) ? "static " : "";
        const key = isStatic + m.name.text;
        const line = src.getLineAndCharacterOfPosition(m.getStart()).line + 1;
        if (seen.has(key)) problems.push(`${relative(root, file)}: ${key}() is defined at line ${seen.get(key)} and again at line ${line}; only the later one runs`);
        else seen.set(key, line);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
}

// 2. The same method and path registered twice across server/routes (app.get("/x", ...) with a literal path).
const routes = new Map<string, string>();
for (const file of files(join(root, "routes"))) {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)
      && node.expression.expression.text === "app" && ["get", "post", "put", "patch", "delete"].includes(node.expression.name.text)) {
      const first = node.arguments[0];
      if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && node.arguments.length > 1) {
        const key = `${node.expression.name.text.toUpperCase()} ${first.text}`;
        const at = `${relative(root, file)}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
        if (routes.has(key)) problems.push(`${key} is registered at ${routes.get(key)} and again at ${at}; only the first one registered answers`);
        else routes.set(key, at);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
}

if (problems.length) {
  console.error(`no-duplicates: ${problems.length} problem(s)\n` + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log(`no-duplicates: no method is defined twice in a class, and none of ${routes.size} routes is registered twice`);
