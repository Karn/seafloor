import { createGraph } from './model.mjs';

const nodeFields = ['name', 'kind', 'description', 'technology', 'parent', 'tags', 'external', 'inScope'];
const edgeFields = ['description', 'technology', 'implied'];

export const changeMarks = { added: '+', removed: '−', modified: '~' };

function fieldValue(item, field) {
  return field === 'tags' ? [...new Set(item.tags)].sort().join(', ') : item[field];
}

function compare(before, after, fields) {
  if (!before) return { ...after, change: 'added' };
  if (!after) return { ...before, change: 'removed' };
  const changes = fields.flatMap(field => {
    const previous = fieldValue(before, field);
    const current = fieldValue(after, field);
    return previous === current ? [] : [{ field, previous, current }];
  });
  return changes.length ? { ...after, change: 'modified', changes } : after;
}

function edgeGroups(edges) {
  const groups = new Map();
  for (const edge of edges) {
    const key = JSON.stringify([edge.from, edge.to]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  return groups;
}

function compareEdges(before, after) {
  const previous = edgeGroups(before);
  const current = edgeGroups(after);
  const edges = [];
  for (const key of new Set([...current.keys(), ...previous.keys()])) {
    const candidates = new Map();
    const signature = edge => JSON.stringify(edgeFields.map(field => edge[field]));
    for (const edge of previous.get(key) ?? []) {
      const value = signature(edge);
      if (!candidates.has(value)) candidates.set(value, []);
      candidates.get(value).push(edge);
    }
    const unmatched = [];
    for (const edge of current.get(key) ?? []) {
      const match = candidates.get(signature(edge))?.pop();
      if (match) edges.push(edge);
      else unmatched.push(edge);
    }
    const remaining = [...candidates.values()].flat().values();
    for (const edge of unmatched) edges.push(compare(remaining.next().value, edge, edgeFields));
    for (const edge of remaining) edges.push(compare(edge, null, edgeFields));
  }
  // Relationship IDs are local to each parsed snapshot.
  return edges.map((edge, index) => ({ ...edge, id: `diff-${index}` }));
}

function graphForComparison(model, view) {
  if (!view) return { nodes: [], edges: [], scopeName: null };
  const graph = createGraph(model, view);
  const ids = new Map();
  const occurrences = new Map();
  for (const node of model.nodes.values()) {
    if (!node.anonymous) continue;
    const key = JSON.stringify([ids.get(node.parent) ?? node.parent, node.kind, node.name]);
    const index = occurrences.get(key) ?? 0;
    occurrences.set(key, index + 1);
    ids.set(node.id, `@anonymous:${key}:${index}`);
  }
  if (!ids.size) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map(node => ({
      ...node,
      id: ids.get(node.id) ?? node.id,
      parent: ids.get(node.parent) ?? node.parent,
    })),
    edges: graph.edges.map(edge => ({ ...edge, from: ids.get(edge.from) ?? edge.from, to: ids.get(edge.to) ?? edge.to })),
  };
}

export function compareViews(baseline, current, key, changesOnly) {
  const before = graphForComparison(baseline, baseline.views.find(view => view.key === key));
  const after = graphForComparison(current, current.views.find(view => view.key === key));
  const previous = new Map(before.nodes.map(node => [node.id, node]));
  const nodes = after.nodes.map(node => {
    const old = previous.get(node.id);
    previous.delete(node.id);
    return compare(old, node, nodeFields);
  });
  for (const node of previous.values()) nodes.push(compare(node, null, nodeFields));
  const edges = compareEdges(before.edges, after.edges);
  const counts = { added: 0, removed: 0, modified: 0 };
  for (const items of [nodes, edges]) {
    for (const { change } of items) if (change) counts[change]++;
  }

  const visibleEdges = changesOnly ? edges.filter(edge => edge.change) : edges;
  const endpoints = new Set(visibleEdges.flatMap(edge => [edge.from, edge.to]));
  const visibleNodes = changesOnly ? nodes.filter(node => node.change || endpoints.has(node.id)) : nodes;
  return {
    nodes: visibleNodes,
    edges: visibleEdges,
    scopeName: visibleNodes.some(node => node.inScope) ? after.scopeName ?? before.scopeName : null,
    counts,
  };
}
