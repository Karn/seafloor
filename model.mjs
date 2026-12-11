const types = {
  person: 'Person',
  softwareSystem: 'Software system',
  container: 'Container',
  component: 'Component',
  element: 'Element',
};
const viewTypes = {
  systemLandscape: 'System landscape',
  systemContext: 'System context',
  container: 'Container diagram',
  component: 'Component diagram',
  custom: 'Custom diagram',
};
const scoped = new Set(['systemContext', 'container', 'component']);
const directions = { lr: 'RIGHT', rl: 'LEFT', tb: 'DOWN', bt: 'UP' };

function readStatements(source) {
  const root = [];
  const stack = [root];
  let tokens = [];
  let last;
  let line = 1;
  let statementLine = 1;
  const flush = () => {
    if (!tokens.length) return;
    last = { tokens, line: statementLine, children: [] };
    stack.at(-1).push(last);
    tokens = [];
  };

  for (const match of source.matchAll(/"(?:\\.|[^"\\\r\n])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[ \t][^\n]*|->|[{}=;\n]|(?:(?!->)[^\s{}=";])+|"/g)) {
    const token = match[0];
    if (token.startsWith('//') || token.startsWith('/*') || token.startsWith('# ')) {
      line += token.split('\n').length - 1;
    } else if (token === '\n' || token === ';') {
      flush();
      if (token === '\n') line++;
    } else if (token === '{') {
      flush();
      if (!last) throw new Error(`Line ${line}: unexpected "{".`);
      stack.push(last.children);
      last = undefined;
    } else if (token === '}') {
      flush();
      if (stack.length === 1) throw new Error(`Line ${line}: unexpected "}".`);
      stack.pop();
      last = undefined;
    } else {
      if (token === '"') throw new Error(`Line ${line}: unclosed string.`);
      if (!tokens.length) statementLine = line;
      tokens.push(token.startsWith('"') ? token.slice(1, -1).replace(/\\(["\\])/g, '$1') : token);
    }
  }
  flush();
  if (stack.length !== 1) throw new Error(`Line ${line}: missing "}".`);
  return root;
}

function fail(statement, message) {
  throw new Error(`Line ${statement.line}: ${message}`);
}

export function parseDsl(source) {
  const workspace = readStatements(source)[0];
  if (workspace?.tokens[0] !== 'workspace') throw new Error('Start with a workspace block.');
  const model = workspace.children.find(entry => entry.tokens[0] === 'model');
  if (!model) throw new Error('The workspace needs a model block.');
  const hierarchical = model.children.concat(workspace.children)
    .some(entry => entry.tokens[0] === '!identifiers' && entry.tokens[1] === 'hierarchical');
  const nodes = new Map();
  const pendingRelationships = [];
  let anonymousId = 0;

  function visit(statements, parent = null) {
    for (const entry of statements) {
      const [first, second] = entry.tokens;
      const assigned = second === '=';
      const [kind, ...values] = entry.tokens.slice(assigned ? 2 : 0);
      if (kind === '->' || values[0] === '->') {
        const relation = kind === '->' ? [parent, ...values] : [kind, ...values.slice(1)];
        if (relation[0] === null) fail(entry, 'A relationship needs a source.');
        pendingRelationships.push({ entry, relation, parent, implicitSource: kind === '->' });
      } else if (Object.hasOwn(types, kind)) {
        const [name, secondField = '', thirdField = '', fourthField = ''] = values;
        const fields = new Map(entry.children.map(child => child.tokens));
        const technologyKind = kind === 'container' || kind === 'component';
        const description = fields.get('description') ?? (kind === 'element' ? thirdField : secondField);
        const technology = fields.get('technology') ?? (kind === 'element' ? secondField : technologyKind ? thirdField : '');
        const inlineTags = technologyKind || kind === 'element' ? fourthField : thirdField;
        if (!name) fail(entry, `Give this ${types[kind].toLowerCase()} a name.`);
        const identifier = assigned ? first : `@element-${++anonymousId}`;
        const id = hierarchical && parent ? `${parent}.${identifier}` : identifier;
        if (nodes.has(id)) fail(entry, `Duplicate element identifier "${id}".`);
        const tags = [inlineTags, ...entry.children
          .filter(child => ['tag', 'tags'].includes(child.tokens[0]))
          .flatMap(child => child.tokens.slice(1))]
          .flatMap(tag => tag.split(',').map(value => value.trim())).filter(Boolean);
        nodes.set(id, { id, parent, kind, type: types[kind], name, description, technology, tags, anonymous: !assigned });
        visit(entry.children, id);
      } else if (kind === 'group' || kind === 'enterprise') {
        visit(entry.children, parent);
      } else if (!['!identifiers', 'description', 'technology', 'url', 'tag', 'tags', 'properties', 'perspectives'].includes(kind)) {
        fail(entry, `Unsupported model statement "${kind}".`);
      }
    }
  }
  visit(model.children);

  function resolve(reference, parent, entry) {
    if (reference === 'this' && parent) return parent;
    let scope = hierarchical ? parent : null;
    while (scope) {
      const candidate = `${scope}.${reference}`;
      if (nodes.has(candidate)) return candidate;
      scope = nodes.get(scope).parent;
    }
    if (nodes.has(reference)) return reference;
    fail(entry, `Unknown element "${reference}".`);
  }

  const edges = pendingRelationships.map(({ entry, relation, parent, implicitSource }, index) => {
    const [from, to, description = '', technology = ''] = relation;
    return {
      id: `r${index}`,
      from: implicitSource ? from : resolve(from, parent, entry),
      to: resolve(to, parent, entry),
      description,
      technology,
    };
  });
  const viewEntries = workspace.children.find(entry => entry.tokens[0] === 'views')?.children ?? [];
  const views = [];
  for (const entry of viewEntries) {
    const [kind, ...values] = entry.tokens;
    if (['styles', 'theme', 'themes', 'configuration', 'branding', 'terminology', 'properties'].includes(kind)) continue;
    if (!Object.hasOwn(viewTypes, kind)) fail(entry, `Unsupported view type "${kind}".`);
    const scope = scoped.has(kind) ? resolve(values.shift(), null, entry) : null;
    const requiredKind = kind === 'component' ? 'container' : 'softwareSystem';
    if (scope && nodes.get(scope).kind !== requiredKind) {
      fail(entry, `This view must be scoped to a ${types[requiredKind].toLowerCase()}.`);
    }
    const key = values[0] || `view-${views.length + 1}`;
    if (views.some(view => view.key === key)) fail(entry, `Duplicate view key "${key}".`);
    const include = [];
    const exclude = [];
    let title = viewTypes[kind];
    let direction = 'RIGHT';
    for (const rule of entry.children) {
      const [command, ...args] = rule.tokens;
      if (command === 'include' || command === 'exclude') {
        const list = command === 'include' ? include : exclude;
        for (const ref of args) list.push(ref === '*' ? ref : resolve(ref, scope, rule));
      } else if (command === 'title' && args[0]) {
        title = args[0];
      } else if (command.toLowerCase() === 'autolayout') {
        if (args[0] && !Object.hasOwn(directions, args[0])) fail(rule, `Unknown layout direction "${args[0]}".`);
        direction = directions[args[0]] ?? 'DOWN';
      }
    }
    views.push({ kind, scope, key, include, exclude, title, direction });
  }
  if (!views.length) views.push({ kind: 'all', scope: null, key: 'all', include: ['*'], exclude: [], title: 'All elements', direction: 'RIGHT' });
  return { name: workspace.tokens[1] || 'Workspace', nodes, edges, views };
}

export function hasTag(node, tag) {
  return node.tags.some(value => value.toLowerCase() === tag);
}

export function createGraph(model, view) {
  const { nodes, edges } = model;
  const { kind, scope } = view;
  const scopedSystem = kind === 'component' ? nodes.get(scope).parent : scope;
  const systemKinds = new Set(['softwareSystem', 'person']);
  function representative(id) {
    const node = nodes.get(id);
    if (kind === 'all' || kind === 'custom') return id;
    if (kind === 'container' && node.parent === scope) return id;
    if (kind === 'component' && (node.parent === scope || (node.kind === 'container' && node.id !== scope))) return id;
    if (systemKinds.has(node.kind)) {
      return node.id === scopedSystem && kind !== 'systemContext' ? null : id;
    }
    return node.parent ? representative(node.parent) : null;
  }

  const projected = edges.map(edge => ({ edge, from: representative(edge.from), to: representative(edge.to) }));
  const wildcard = new Set();
  for (const node of nodes.values()) {
    if (kind === 'all' || (kind === 'custom' && node.kind === 'element')
      || (kind === 'systemLandscape' && systemKinds.has(node.kind))
      || (node.id === scope && kind === 'systemContext')
      || node.parent === scope && (kind === 'container' || kind === 'component')) wildcard.add(node.id);
  }
  if (scope) {
    for (const { from, to } of projected) {
      if (!from || !to) continue;
      if ((kind === 'systemContext' && (from === scope || to === scope))
        || (kind !== 'systemContext' && (nodes.get(from).parent === scope || nodes.get(to).parent === scope))) {
        wildcard.add(from);
        wildcard.add(to);
      }
    }
  }
  const included = new Set(view.include.some(ref => ref === '*') || !view.include.length ? wildcard : []);
  for (const ref of view.include) if (ref !== '*') included.add(ref);
  for (const ref of view.exclude) {
    if (ref === '*') for (const id of wildcard) included.delete(id);
    else included.delete(ref);
  }

  const seen = new Set();
  const relationships = [];
  for (const { edge, from, to } of projected) {
    const source = included.has(edge.from) ? edge.from : from;
    const target = included.has(edge.to) ? edge.to : to;
    if (!included.has(source) || !included.has(target)) continue;
    const direct = source === edge.from && target === edge.to;
    if (!direct && source === target) continue;
    const key = JSON.stringify([source, target, edge.description, edge.technology]);
    if (!direct && seen.has(key)) continue;
    seen.add(key);
    relationships.push({ ...edge, from: source, to: target, implied: !direct });
  }
  const viewNodes = [...included].map(id => {
    const node = nodes.get(id);
    const external = hasTag(node, 'external') || Boolean(scopedSystem && node.kind === 'softwareSystem' && id !== scopedSystem);
    let parent = node.parent;
    while (parent && parent !== scope) parent = nodes.get(parent).parent;
    const inScope = (kind === 'container' || kind === 'component') && !external && parent === scope;
    return { ...node, external, inScope };
  });
  const scopeName = viewNodes.some(node => node.inScope) ? nodes.get(scope).name : null;
  return { nodes: viewNodes, edges: relationships, scopeName };
}
