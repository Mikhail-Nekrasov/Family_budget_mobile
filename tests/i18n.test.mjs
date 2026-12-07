import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));

function loadDataModule(relativePath) {
  const file = path.join(sourceRoot, relativePath);
  const source = fs.readFileSync(file, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(result.outputText, { exports }, { filename: file });
  return exports;
}

// Read the actual registry so a newly added language is included in these checks.
const registryFile = path.join(sourceRoot, 'i18n/languages.ts');
const registry = ts.createSourceFile(registryFile, fs.readFileSync(registryFile, 'utf8'), ts.ScriptTarget.Latest, true);
const languageDeclaration = registry.statements.filter(ts.isVariableStatement)
  .flatMap((statement) => [...statement.declarationList.declarations])
  .find((declaration) => declaration.name.getText(registry) === 'languages');
const languageObject = languageDeclaration.initializer.expression;
const codes = languageObject.properties.map((property) => property.name.getText(registry));
const dictionaries = Object.fromEntries(codes.map((code) => [code, loadDataModule(`i18n/${code}.ts`)[code]]));

function checkShape(actual, expected, location) {
  assert.equal(typeof actual, typeof expected, location);
  if (typeof expected === 'function') {
    assert.equal(actual.length, expected.length, `${location}: interpolation arguments`);
  } else if (typeof expected === 'string') {
    assert.ok(actual.trim().length > 0, `${location}: empty translation`);
  } else {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${location}: message keys`);
    for (const key of Object.keys(expected)) checkShape(actual[key], expected[key], `${location}.${key}`);
  }
}

test('every registered language has the same complete, non-empty message structure', () => {
  assert.ok(codes.includes('en'));
  for (const code of codes) checkShape(dictionaries[code], dictionaries.en, code);
});

test('every catalog icon and section has a label in every language; geometry contains no labels', () => {
  const { CATEGORY_ICON_SECTIONS } = loadDataModule('constants/category-icon-catalog.ts');
  const ids = CATEGORY_ICON_SECTIONS.map((section) => section.id);
  const keys = CATEGORY_ICON_SECTIONS.flatMap((section) => section.icons.map((icon) => icon.key));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(keys).size, keys.length);
  for (const section of CATEGORY_ICON_SECTIONS) {
    assert.ok(!Object.hasOwn(section, 'title'));
    for (const icon of section.icons) assert.ok(!Object.hasOwn(icon, 'label'));
  }
  for (const code of codes) {
    assert.deepEqual(Object.keys(dictionaries[code].icons.sections).sort(), [...ids].sort(), code);
    assert.deepEqual(Object.keys(dictionaries[code].icons.extraLabels).sort(), [...keys].sort(), code);
  }
});

test('dynamic messages still interpolate amounts of items, titles, years, and analytics periods', () => {
  for (const code of codes) {
    const text = dictionaries[code];
    for (const count of [0, 1, 23]) {
      assert.ok(text.filters.selectedAccounts(count).includes(String(count)), code);
      assert.ok(text.filters.selectedCategories(count).includes(String(count)), code);
    }
    assert.ok(text.entries.openEntry('Review title').includes('Review title'), code);
    assert.ok(text.entries.deleteEntryConfirmation('Review title').includes('Review title'), code);
    assert.ok(text.accounts.deleteAccountConfirmation('Review account').includes('Review account'), code);
    assert.ok(text.entries.entryDateInvalid(2026).includes('2026'), code);
    const heading = text.analytics.analyticsEntriesTitle('Review category', 'Review period');
    assert.ok(heading.includes('Review category') && heading.includes('Review period'), code);
  }
});

test('language-specific message maps cannot reappear outside the six dictionaries', () => {
  function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(file) : [file];
    });
  }
  for (const file of walk(sourceRoot).filter((file) => /\.tsx?$/.test(file))) {
    const relative = path.relative(sourceRoot, file);
    if (relative === path.join('i18n', 'languages.ts')
        || codes.some((code) => relative === path.join('i18n', `${code}.ts`))) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function inspect(node) {
      if (ts.isObjectLiteralExpression(node)) {
        const keys = node.properties.map((property) => property.name?.getText(source));
        assert.ok(!(keys.includes('en') && keys.includes('ru')), `${relative}: embedded translation map`);
      }
      ts.forEachChild(node, inspect);
    }
    inspect(source);
  }
  assert.ok(!fs.existsSync(path.join(sourceRoot, 'i18n/sync-page-text.ts')));
});
