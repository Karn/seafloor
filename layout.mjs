import { hasTag } from './model.mjs';
import { textWidth, wrapText } from './labels.mjs';
import { changeMarks } from './diff.mjs';

const workerUrl = new URL('./vendor/elk-worker.min.js', import.meta.url);
let worker;
let request = 0;
const pending = new Map();

function send(message) {
  return new Promise((resolve, reject) => {
    const id = ++request;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...message, id });
  });
}

function initialize() {
  worker = new Worker(workerUrl);
  worker.onmessage = ({ data }) => {
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);
    if (data.error) job.reject(new Error(data.error.message || 'Layout failed.'));
    else job.resolve(data.data);
  };
  worker.onerror = event => {
    const error = new Error(event.message || 'Could not start the layout engine.');
    for (const job of pending.values()) job.reject(error);
    pending.clear();
    worker.terminate();
    worker = undefined;
  };
  return send({ cmd: 'register', algorithms: ['layered'] });
}

export async function layoutGraph(graph, direction) {
  if (!worker) await initialize();
  // Keep ELK identifiers disjoint even when DSL identifiers match its graph or edge IDs.
  const ids = new Map(graph.nodes.map((node, index) => [node.id, `n${index}`]));
  const inScope = new Set(graph.nodes.filter(node => node.inScope).map(node => node.id));
  const incoming = new Set();
  const outgoing = new Set();
  for (const { from, to } of graph.edges) {
    if (inScope.has(from) && !inScope.has(to)) outgoing.add(to);
    if (inScope.has(to) && !inScope.has(from)) incoming.add(from);
  }
  const partitions = graph.nodes.map(node => {
    const database = hasTag(node, 'database');
    if (!graph.scopeName) return node.external || database ? 1 : 0;
    if (node.inScope) return database ? 2 : 1;
    if (node.external || database) return 3;
    return node.kind === 'person' || (incoming.has(node.id) && !outgoing.has(node.id)) ? 0 : 3;
  });
  const partitioned = new Set(partitions).size > 1;
  const titles = new Map();
  const children = graph.nodes.map((node, index) => {
    const id = ids.get(node.id);
    const name = node.name ?? node.id;
    const type = { size: 14, weight: 600, maxLines: 4 };
    const shortLines = wrapText(name, { ...type, width: 117 });
    const width = shortLines.length > 2 ? 194 : 166;
    const lines = width === 166 ? shortLines : wrapText(name, { ...type, width: width - 49 });
    titles.set(id, { id: node.id, lines });
    const metadataHeight = node.technology || node.tags[0] ? 14 : 0;
    return {
      id,
      width,
      height: Math.max(52, lines.length * 16 + metadataHeight + 16),
      ...(partitioned && { layoutOptions: { 'elk.partitioning.partition': String(partitions[index]) } }),
    };
  });
  return send({
    cmd: 'layout',
    options: {},
    graph: {
      id: 'diagram',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        'elk.layered.spacing.nodeNodeBetweenLayers': '24',
        'elk.layered.spacing.edgeNodeBetweenLayers': '19',
        'elk.spacing.nodeNode': '25',
        'elk.spacing.edgeLabel': '7',
        'elk.padding': graph.scopeName ? '[top=24,left=24,bottom=24,right=24]' : '[top=18,left=18,bottom=18,right=18]',
        ...(partitioned && { 'elk.partitioning.activate': 'true', 'elk.separateConnectedComponents': 'false' }),
      },
      children,
      edges: graph.edges.map(edge => {
        const label = edge.description || edge.technology;
        const text = edge.change ? [changeMarks[edge.change], label].filter(Boolean).join(' ') : label;
        const lines = text ? wrapText(text, { width: 144, size: 10.5, maxLines: 4 }) : [];
        return {
          id: edge.id,
          sources: [ids.get(edge.from)],
          targets: [ids.get(edge.to)],
          labels: lines.length ? [{
            text: lines.join('\n'),
            width: Math.ceil(Math.max(...lines.map(line => textWidth(line, 10.5)))) + 8,
            height: lines.length * 13 + 4,
          }] : [],
        };
      }),
    },
  }).then(result => {
    for (const child of result.children) Object.assign(child, titles.get(child.id));
    return result;
  });
}
