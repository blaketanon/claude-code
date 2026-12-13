// ESLint flat config: eslint-config-expo plus Dawnling's own rules.
// Run with `npx expo lint` (lints src/). On a restricted network use `EXPO_OFFLINE=1 npx expo lint`.
//
// Project rules (all errors), defined below as a small in-file plugin:
//   dawnling/no-native-modal    spec 6.1: no natively presented modal anywhere.
//   dawnling/layer-imports      spec 12.4: pure domain, isolated features, a ui kit with no implementations.
//   dawnling/public-env         spec 12.3: only the two public build variables may be read.
const path = require('node:path');

const expoConfig = require('eslint-config-expo/flat');
const { defineConfig } = require('eslint/config');

const SRC_DIR = path.join(__dirname, 'src');

// ---------------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------------

/** The string a node always evaluates to, or null. */
function staticString(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

/** Name of a non-computed property key or member property, or null. */
function keyName(node, computed) {
  if (!node) return null;
  if (!computed && (node.type === 'Identifier' || node.type === 'JSXIdentifier')) return node.name;
  return staticString(node);
}

function isRequireOf(node, test) {
  return (
    !!node &&
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'require' &&
    node.arguments.length > 0 &&
    test(staticString(node.arguments[0]))
  );
}

/** Calls `visit(sourceNode, specifier)` for every static module specifier in a file. */
function moduleSpecifierVisitors(visit) {
  const fromSource = (node) => {
    if (node.source) visit(node.source, node.source.value);
  };
  return {
    ImportDeclaration: fromSource,
    ExportNamedDeclaration: fromSource,
    ExportAllDeclaration: fromSource,
    ImportExpression(node) {
      const specifier = staticString(node.source);
      if (specifier !== null) visit(node.source, specifier);
    },
    CallExpression(node) {
      if (isRequireOf(node, (specifier) => specifier !== null)) visit(node.arguments[0], staticString(node.arguments[0]));
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// dawnling/no-native-modal
// ---------------------------------------------------------------------------------------------------

// Every react-native-screens presentation except the plain push ('card' in expo-router) is drawn by the
// operating system above the React tree, where the in-tree overlay host and the Help button cannot reach.
const NATIVE_PRESENTATIONS = new Set([
  'modal',
  'formSheet',
  'transparentModal',
  'containedModal',
  'containedTransparentModal',
  'fullScreenModal',
  'pageSheet',
]);
const PRESENTATION_KEYS = new Set(['presentation', 'stackPresentation']);

const isReactNative = (specifier) => specifier === 'react-native';
const isModalModule = (specifier) => typeof specifier === 'string' && /^react-native\/Libraries\/Modal(\/|$)/.test(specifier);

/** Every string a value expression can evaluate to, looking through `a ? b : c`, `a || b` and TS casts. */
function possibleStrings(node, out = []) {
  if (!node) return out;
  const literal = staticString(node);
  if (literal !== null) out.push(literal);
  else if (node.type === 'ConditionalExpression') {
    possibleStrings(node.consequent, out);
    possibleStrings(node.alternate, out);
  } else if (node.type === 'LogicalExpression') {
    possibleStrings(node.left, out);
    possibleStrings(node.right, out);
  } else if (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' || node.type === 'TSNonNullExpression') {
    possibleStrings(node.expression, out);
  } else if (node.type === 'JSXExpressionContainer') {
    possibleStrings(node.expression, out);
  }
  return out;
}

const noNativeModal = {
  meta: {
    type: 'problem',
    docs: { description: "Ban React Native's <Modal> and natively presented screens (spec 6.1)." },
    schema: [],
    messages: {
      modal:
        "React Native's <Modal> is banned (spec 6.1): it is presented natively and can cover the Help button. Use an in-tree overlay hosted by the root layout.",
      presentation:
        "{{key}}: '{{value}}' presents the screen natively, which is banned (spec 6.1). Use an ordinary stack screen with animation: 'slide_from_bottom', or an in-tree overlay.",
    },
  },
  create(context) {
    /** Local names bound to the whole react-native module (`import * as RN`, `const RN = require(...)`). */
    const namespaces = new Set();
    const checkPresentation = (key, valueNode, reportNode) => {
      if (!PRESENTATION_KEYS.has(key)) return;
      for (const value of possibleStrings(valueNode)) {
        if (NATIVE_PRESENTATIONS.has(value)) {
          context.report({ node: reportNode, messageId: 'presentation', data: { key, value } });
          return;
        }
      }
    };
    return {
      ImportDeclaration(node) {
        if (isModalModule(node.source.value)) {
          context.report({ node, messageId: 'modal' });
          return;
        }
        if (!isReactNative(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportSpecifier') {
            if (keyName(specifier.imported, false) === 'Modal') context.report({ node: specifier, messageId: 'modal' });
          } else {
            namespaces.add(specifier.local.name);
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (!node.source || !isReactNative(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (keyName(specifier.local, false) === 'Modal') context.report({ node: specifier, messageId: 'modal' });
        }
      },
      VariableDeclarator(node) {
        if (!isRequireOf(node.init, isReactNative)) return;
        if (node.id.type === 'Identifier') namespaces.add(node.id.name);
        if (node.id.type !== 'ObjectPattern') return;
        for (const property of node.id.properties) {
          if (property.type === 'Property' && keyName(property.key, property.computed) === 'Modal') {
            context.report({ node: property, messageId: 'modal' });
          }
        }
      },
      CallExpression(node) {
        if (isRequireOf(node, isModalModule)) context.report({ node, messageId: 'modal' });
      },
      MemberExpression(node) {
        if (keyName(node.property, node.computed) !== 'Modal') return;
        const fromNamespace = node.object.type === 'Identifier' && namespaces.has(node.object.name);
        if (fromNamespace || isRequireOf(node.object, isReactNative)) context.report({ node, messageId: 'modal' });
      },
      JSXMemberExpression(node) {
        if (node.property.name === 'Modal' && node.object.type === 'JSXIdentifier' && namespaces.has(node.object.name)) {
          context.report({ node, messageId: 'modal' });
        }
      },
      Property(node) {
        // Only object literals: a destructuring pattern has no value to check.
        if (node.parent.type !== 'ObjectExpression') return;
        checkPresentation(keyName(node.key, node.computed), node.value, node);
      },
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier') checkPresentation(node.name.name, node.value, node);
      },
    };
  },
};

// ---------------------------------------------------------------------------------------------------
// dawnling/layer-imports
// ---------------------------------------------------------------------------------------------------

const IMPLEMENTATION_LAYERS = ['state', 'platform', 'platform-native', 'services', 'pet', 'shell'];

// Packages that pull React, React Native or Expo into a file.
const UI_RUNTIME_PACKAGES = [
  /^react(\/|$)/,
  /^react-dom(\/|$)/,
  /^react-native([/-]|$)/, // react-native, react-native/..., react-native-svg, react-native-reanimated, ...
  /^expo([/-]|$)/, // expo, expo/..., expo-router, expo-crypto, ...
  /^@expo\//,
  /^@react-native(-[a-z-]+)?\//, // @react-native/..., @react-native-async-storage/...
  /^@testing-library\/react-native(\/|$)/,
];

/**
 * The directories of src/features/ that belong to one module (spec 14.2). A module may share code between
 * its own directories; a directory not listed here is a group of its own.
 */
const FEATURE_GROUPS = [
  ['onboarding'],
  ['home', 'checkin', 'ceremony', 'haven'],
  ['lapse'],
  ['sos', 'help', 'kit'],
  ['journey', 'reflection', 'shelf', 'returning'],
  ['talk', 'memory'],
  ['settings'],
];
const featureGroupOf = (dir) => FEATURE_GROUPS.find((group) => group.includes(dir)) ?? [dir];

/**
 * What each restricted layer may not import. Layers without an entry are not restricted by this rule.
 *   packages          banned package patterns
 *   layers            banned top-level directories of src/ (reached through "@/x" or a relative path)
 *   isolateSiblings   src/<layer>/<a>/** may not import src/<layer>/<b>/** unless a and b are in one group
 */
const LAYER_POLICY = {
  domain: {
    packages: UI_RUNTIME_PACKAGES,
    layers: ['ui', 'features', ...IMPLEMENTATION_LAYERS],
    why: 'src/domain is pure TypeScript: no React, React Native or Expo, and nothing from the layers above it',
  },
  features: {
    packages: [],
    layers: IMPLEMENTATION_LAYERS,
    isolateSiblings: true,
    sameGroup: (a, b) => featureGroupOf(a).includes(b),
    why: 'a feature may import only @/contracts, @/domain, @/content and @/ui; it reaches implementations through usePorts() and other screens through ROUTES',
  },
  ui: {
    packages: [],
    layers: ['features', ...IMPLEMENTATION_LAYERS],
    why: 'the ui kit may not import features or implementations; pass what it needs as props or through contracts',
  },
};

/** "features/home/HomeScreen.tsx" -> ["features", "home", "HomeScreen.tsx"]; null for a file outside src/. */
function srcSegments(absolutePath) {
  const relative = path.relative(SRC_DIR, absolutePath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return relative.split(path.sep);
}

/** The src/ segments an import specifier points at, or null for a package or a file outside src/. */
function targetSegments(specifier, filename) {
  if (specifier === '@') return [];
  if (specifier.startsWith('@/')) return specifier.slice(2).split('/').filter(Boolean);
  if (specifier.startsWith('.')) return srcSegments(path.resolve(path.dirname(filename), specifier));
  return null;
}

const layerImports = {
  meta: {
    type: 'problem',
    docs: { description: 'Enforce the dependency direction between the directories of src/ (spec 12.4).' },
    schema: [],
    messages: {
      package: "'{{specifier}}' may not be imported here: {{why}}.",
      layer: "'{{specifier}}' reaches into src/{{layer}}, which may not be imported here: {{why}}.",
      sibling:
        "'{{specifier}}' reaches into another feature module ({{other}}). Feature modules never import each other: navigate with ROUTES, and share code through @/ui or @/contracts. (Directories of one module, such as home and checkin, may import each other.)",
    },
  },
  create(context) {
    const filename = context.filename;
    const own = srcSegments(filename);
    if (!own) return {};
    const policy = Object.hasOwn(LAYER_POLICY, own[0]) ? LAYER_POLICY[own[0]] : null;
    if (!policy) return {};

    return moduleSpecifierVisitors((node, specifier) => {
      if (typeof specifier !== 'string') return;
      const target = targetSegments(specifier, filename);
      if (target === null) {
        if (!specifier.startsWith('.') && policy.packages.some((pattern) => pattern.test(specifier))) {
          context.report({ node, messageId: 'package', data: { specifier, why: policy.why } });
        }
        return;
      }
      const layer = target[0];
      if (policy.layers.includes(layer)) {
        context.report({ node, messageId: 'layer', data: { specifier, layer, why: policy.why } });
        return;
      }
      // own.length > 2 means the file sits inside a sub-directory such as src/features/home/.
      if (policy.isolateSiblings && layer === own[0] && own.length > 2 && target.length > 1 && target[1] !== own[1]) {
        if (policy.sameGroup && policy.sameGroup(own[1], target[1])) return;
        context.report({ node, messageId: 'sibling', data: { specifier, other: target[1] } });
      }
    });
  },
};

// ---------------------------------------------------------------------------------------------------
// dawnling/public-env
// ---------------------------------------------------------------------------------------------------

// EXPO_PUBLIC_* values are inlined into the bundle and readable by anyone who has the app.
const PUBLIC_ENV_ALLOWED = new Set(['EXPO_PUBLIC_COMPANION_API_URL', 'EXPO_PUBLIC_E2E']);

const publicEnv = {
  meta: {
    type: 'problem',
    docs: { description: 'Only the public build variables named in spec 12.3 may be read.' },
    schema: [],
    messages: {
      unknown:
        '{{name}} is not one of the public build variables ({{allowed}}). EXPO_PUBLIC_* values ship inside the app bundle, so a secret must never be one (spec 12.3).',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const name = keyName(node.property, node.computed);
        if (!name || !name.startsWith('EXPO_PUBLIC_') || PUBLIC_ENV_ALLOWED.has(name)) return;
        const object = node.object;
        const isProcessEnv =
          object.type === 'MemberExpression' &&
          keyName(object.property, object.computed) === 'env' &&
          object.object.type === 'Identifier' &&
          object.object.name === 'process';
        if (isProcessEnv) {
          context.report({ node, messageId: 'unknown', data: { name, allowed: [...PUBLIC_ENV_ALLOWED].join(', ') } });
        }
      },
    };
  },
};

// ---------------------------------------------------------------------------------------------------

const dawnling = {
  // ESLint keys its cache on the plugin name and version: raise the version whenever a rule changes.
  meta: { name: 'eslint-plugin-dawnling', version: '1.1.0' },
  rules: {
    'no-native-modal': noNativeModal,
    'layer-imports': layerImports,
    'public-env': publicEnv,
  },
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/**',
      'web-build/**',
      '.expo/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'blob-report/**',
      // Copies of shared/, written by `node ../shared/sync.mjs`.
      'src/contracts/generated/**',
    ],
  },
  {
    files: ['**/*.{js,jsx,cjs,mjs,ts,tsx}'],
    plugins: { dawnling },
    rules: {
      'dawnling/no-native-modal': 'error',
      'dawnling/layer-imports': 'error',
      'dawnling/public-env': 'error',
    },
  },
  {
    // Tooling configuration runs in Node, not in the app.
    files: ['*.config.js'],
    languageOptions: {
      globals: { __dirname: 'readonly', __filename: 'readonly', module: 'writable', process: 'readonly', require: 'readonly' },
    },
  },
]);
