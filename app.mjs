import { example } from './example.mjs';
import { createGraph, hasTag, parseDsl } from './model.mjs';
import { layoutGraph } from './layout.mjs';
import { fitText, graphFont, textWidth } from './labels.mjs';
import { changeMarks, compareViews } from './diff.mjs';
import { registerDiagramTools } from './webmcp.mjs';

const $ = id => document.getElementById(id);
const viewport = $('viewport');
const svg = $('graph');
const diagramControls = document.querySelector('.diagram-controls');
const source = $('source');
const sourceDialog = $('source-dialog');
const diffDialog = $('diff-dialog');
const baselineInput = $('baseline');
const changesOnly = $('changes-only');
const searchDialog = $('search-dialog');
const viewDialog = $('view-dialog');
const flowSelect = $('direction');
const openRelated = $('open-related-view');
const narrow = matchMedia('(max-width: 620px)');
const zoomIn = $('zoom-in');
const zoomOut = $('zoom-out');
const zoomLevel = $('zoom-level');
const fitButton = $('fit');
const maximumScale = 3;
const theme = getComputedStyle(document.documentElement);
const graphColors = {
  canvas: theme.getPropertyValue('--canvas').trim(),
  ink: theme.getPropertyValue('--ink').trim(),
  muted: theme.getPropertyValue('--muted').trim(),
  accent: theme.getPropertyValue('--accent').trim(),
  accentSurface: theme.getPropertyValue('--accent-surface').trim(),
  edge: '#727882',
  boundary: '#81868e',
};
const changeColors = Object.fromEntries(Object.keys(changeMarks).map(change => [
  change, {
    ink: theme.getPropertyValue(`--${change}`).trim(),
    fill: theme.getPropertyValue(`--${change}-surface`).trim(),
  },
]));
const neutralNode = ['#fcfcfd', '#bfc3ca', '#535862'];
const palette = {
  person: ['#eaedf8', '#adbadd', '#495c88'],
  softwareSystem: ['#e8f1f0', '#aec5c7', '#3d5b63'],
  container: neutralNode,
  component: ['#efeaf7', '#c6b9da', '#5a4b75'],
  database: ['#e5edf5', '#acbfd1', '#3b556e'],
  element: neutralNode,
};
const directions = { RIGHT: 0, DOWN: 90, LEFT: 180, UP: 270 };

const storageKey = 'seafloor:c4-workspace';
let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
let dsl = typeof saved?.dsl === 'string' ? saved.dsl : example;
let model;
let baseline;
try { model = parseDsl(dsl); } catch {
  dsl = example;
  model = parseDsl(example);
}
function viewAtLocation() {
  const key = new URLSearchParams(location.search).get('view');
  return availableViews().find(item => item.key === key);
}

function availableViews() {
  if (!baseline) return model.views;
  const keys = new Set(model.views.map(item => item.key));
  return [...model.views, ...baseline.views.filter(item => !keys.has(item.key))];
}

function modelForView(item) {
  return model.views.includes(item) ? model : baseline;
}

function storedDirection(item, state) {
  if (state?.view === item.key && Object.hasOwn(directions, state.direction)) return state.direction;
}

let view = viewAtLocation() ?? model.views.find(item => item.key === saved?.view) ?? model.views[0];
function defaultDirection(item) {
  return dsl === example && narrow.matches ? 'DOWN' : item.direction;
}

let direction = storedDirection(view, history.state) ?? storedDirection(view, saved) ?? defaultDirection(view);
let selected = dsl === example && view.key === 'containers' ? 'atlas.api' : null;
let graph;
let layout;
let positions = new Map();
let adjacency = new Map();
let nodeElements = new Map();
let edgeElements = new Map();
let highlighted = [];
let drillViews = new Map();
let stage;
let revision = 0;
let layouts = new Map();
let camera = { x: 0, y: 0, scale: 1 };
let overview;
let size = { width: 0, height: 0 };
let frame = 0;
let isFitted = true;
let drag;
let suppressClick = false;

function save() {
  const draft = source.value === dsl ? undefined : source.value;
  const current = model.views.find(item => item.key === view.key) ?? model.views[0];
  const flow = current === view ? direction : defaultDirection(current);
  try { localStorage.setItem(storageKey, JSON.stringify({ dsl, draft, view: current.key, direction: flow })); } catch {}
}

function recordView(push = false) {
  const url = new URL(location.href);
  url.searchParams.set('view', view.key);
  const state = { view: view.key, direction };
  if (push) history.pushState(state, '', url);
  else history.replaceState(state, '', url);
}

function html(name, className, content) {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (content) element.textContent = content;
  return element;
}

function graphic(name, attrs = {}, value) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, attr] of Object.entries(attrs)) element.setAttribute(key, attr);
  if (value !== undefined) element.textContent = value;
  return element;
}

function graphicText(lines, { x, y, ...attributes }, lineHeight) {
  const element = graphic('text', { x, y, ...attributes });
  lines.forEach((line, index) => element.append(graphic('tspan', { x, dy: index ? lineHeight : 0 }, line)));
  return element;
}

const displayKind = node => hasTag(node, 'database') ? 'database' : node.kind;
const glyphs = {
  person: 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 25a7 7 0 0 1 14 0',
  softwareSystem: 'M4 11h16v11H4zM9 26h6m-3-4v4',
  container: 'M5 10h14v15H5zM5 15h14',
  component: 'M12 8l8 4.5v9L12 26l-8-4.5v-9zM4 12.5l8 4.5 8-4.5M12 17v9',
  database: 'M5 12a7 3 0 1 0 14 0 7 3 0 1 0-14 0zm0 0v11a7 3 0 0 0 14 0V12M5 18a7 3 0 0 0 14 0',
  element: 'M12 9l8 8-8 8-8-8z',
};
const graphStyle = `
  text { font-family: ${graphFont}; user-select: none }
  .node { cursor: pointer; outline: none }
  .node text { pointer-events: none }
  .node:focus-visible .card, .node:hover .card { stroke: ${graphColors.accent}; stroke-width: 2 }
  .node[aria-pressed="true"] .card { stroke: ${graphColors.accent}; stroke-width: 2; fill: ${graphColors.accentSurface} }
  .drill-mark { fill: none; stroke: ${graphColors.muted}; stroke-width: 1.2; pointer-events: none }
  .scope-outline { fill: none; stroke: ${graphColors.boundary}; stroke-width: 1; stroke-dasharray: 3 3 }
  .scope-label { fill: ${graphColors.muted}; font-size: 11px; font-weight: 600; letter-spacing: .075em }
  .relationship path { stroke: ${graphColors.edge}; stroke-width: 1.3; fill: none; marker-end: url(#arrow) }
  .relationship .label-bg { fill: ${graphColors.canvas} }
  .relationship text { fill: ${graphColors.muted} }
  .relationship.related path { stroke: ${graphColors.accent}; stroke-width: 1.9; marker-end: url(#active-arrow) }
  .relationship.related text { fill: ${graphColors.accent} }
  .change-mark { font-size: 13px; font-weight: 700; text-anchor: end }
  .node.diff-removed .card, .relationship.diff-removed path { stroke-dasharray: 4 3 }
  ${Object.entries(changeColors).map(([change, { ink, fill }]) => `
    .node.diff-${change} .card { stroke: ${ink}; fill: ${fill} }
    .node.diff-${change}:focus-visible .card, .node.diff-${change}:hover .card,
    .node.diff-${change}[aria-pressed="true"] .card { stroke: ${graphColors.accent} }
    .relationship.diff-${change} path { stroke: ${ink}; marker-end: url(#${change}-arrow) }
    .relationship.diff-${change} text, .node.diff-${change} .change-mark { fill: ${ink} }
  `).join('')}
`;

const definitions = graphic('defs');
const diffArrows = Object.entries(changeColors).map(([change, { ink }]) => [`${change}-arrow`, ink]);
for (const [id, fill] of [['arrow', graphColors.edge], ['active-arrow', graphColors.accent], ...diffArrows]) {
  const marker = graphic('marker', { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto', markerUnits: 'userSpaceOnUse' });
  marker.append(graphic('path', { d: 'M 0 0 L 8 4 L 0 8 Z', fill }));
  definitions.append(marker);
}
const styles = graphic('style', {}, graphStyle);

function changeDetail({ change, changes }) {
  if (!change) return '';
  const labels = { inScope: 'Inside boundary', implied: 'Implied relationship', external: 'External', kind: 'Type' };
  const display = value => typeof value === 'boolean' ? (value ? 'yes' : 'no') : value || '∅';
  const fields = changes?.map(({ field, previous, current }) =>
    `${labels[field] ?? field[0].toUpperCase() + field.slice(1)}: ${display(previous)} → ${display(current)}`);
  return [change[0].toUpperCase() + change.slice(1), ...(fields ?? [])].join('\n');
}

function nodeGraphic(node, { x, y, width, height, lines }) {
  const kind = displayKind(node);
  const [fill, border, ink] = palette[kind];
  const drill = drillViews.get(node.id);
  const change = changeDetail(node);
  const detail = [change, node.technology, node.description, drill && `Press Enter to open ${drill.title}.`].filter(Boolean).join(' · ');
  const group = graphic('g', { class: 'node', transform: `translate(${x} ${y})`, tabindex: 0, role: 'button',
    'aria-label': `${node.name}, ${node.type}`,
    'aria-description': detail,
    'aria-pressed': 'false' });
  group.dataset.id = node.id;
  if (node.change) group.classList.add(`diff-${node.change}`);
  const glyph = glyphs[kind];
  const meta = node.technology || node.tags[0];
  const labelTop = (height - lines.length * 16 - (meta ? 14 : 0)) / 2 + 12;
  group.append(
    graphic('title', {}, [[node.name, node.type, meta, node.description].filter(Boolean).join(' · '), change].filter(Boolean).join('\n')),
    graphic('rect', { class: 'card', width, height, rx: 5, fill, stroke: border }),
    graphic('path', { d: glyph, transform: `translate(7 ${height / 2 - 14}) scale(.77)`, fill: 'none', stroke: ink, 'stroke-width': 1.5, 'stroke-linejoin': 'round', 'aria-hidden': 'true' }),
    graphicText(lines, { x: 28, y: labelTop, fill: graphColors.ink, 'font-size': 14, 'font-weight': 600 }, 16),
  );
  if (meta) group.append(graphic('text', { x: 28, y: labelTop + lines.length * 16, fill: graphColors.muted, 'font-size': 12 }, fitText(meta, width - 36, 12)));
  if (drill) group.append(graphic('path', { class: 'drill-mark', d: 'M0 0h8v6H0z M2.5 8.5h8v-6',
    transform: `translate(${width - 19} 8)`, 'aria-hidden': 'true' }));
  if (node.change) group.append(graphic('text', { class: 'change-mark', x: width - 8, y: drill ? 29 : 16 }, changeMarks[node.change]));
  return group;
}

function relationshipGraphic(route, edge) {
  const group = graphic('g', { class: 'relationship', 'aria-hidden': 'true' });
  if (edge.change) group.classList.add(`diff-${edge.change}`);
  for (const section of route.sections ?? []) {
    const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
    group.append(graphic('path', { d: points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ') }));
  }
  for (const { x, y, width, height, text } of route.labels ?? []) {
    group.append(
      graphic('rect', { class: 'label-bg', x, y, width, height, rx: 3 }),
      graphicText(text.split('\n'), { x: x + width / 2, y: y + 11.7, 'font-size': 10.5, 'text-anchor': 'middle' }, 13),
    );
  }
  group.append(graphic('title', {}, [[edge.description, edge.technology].filter(Boolean).join(' · '), changeDetail(edge)].filter(Boolean).join('\n')));
  return group;
}

function scopeGraphic() {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const node of graph.nodes) {
    if (!node.inScope) continue;
    const { x, y, width, height } = positions.get(node.id);
    left = Math.min(left, x - 9);
    top = Math.min(top, y - 12);
    right = Math.max(right, x + width + 9);
    bottom = Math.max(bottom, y + height + 16);
  }
  const group = graphic('g', { class: 'scope-boundary', 'aria-label': `${graph.scopeName} boundary` });
  const name = fitText(graph.scopeName.toUpperCase(), (right - left - 30) * .85, 11, 600);
  const labelWidth = textWidth(name, 11, 600) + name.length * .825 + 8;
  group.append(
    graphic('rect', { class: 'scope-outline', x: left, y: top, width: right - left, height: bottom - top, rx: 3 }),
    graphic('rect', { x: left + 7, y: top - 7, width: Math.min(labelWidth, right - left - 14), height: 14, fill: graphColors.canvas }),
    graphic('text', { class: 'scope-label', x: left + 11, y: top + 4 }, name),
  );
  return group;
}

function paintGraph(result) {
  layout = result;
  positions = new Map(result.children.map(node => [node.id, node]));
  stage = graphic('g');
  if (graph.scopeName) stage.append(scopeGraphic());
  const connections = new Map(graph.edges.map(edge => [edge.id, edge]));
  edgeElements = new Map();
  for (const route of result.edges ?? []) {
    const element = relationshipGraphic(route, connections.get(route.id));
    edgeElements.set(route.id, element);
    stage.append(element);
  }
  nodeElements = new Map();
  for (const node of graph.nodes) {
    const element = nodeGraphic(node, positions.get(node.id));
    nodeElements.set(node.id, element);
    stage.append(element);
  }
  svg.replaceChildren(definitions, styles, stage);
  highlighted = [];
  updateSelection();
  overview = calculateOverview();
  if (!narrow.matches && overview.scale < .55) {
    const axis = direction === 'LEFT' || direction === 'RIGHT' ? 'x' : 'y';
    const sign = direction === 'LEFT' || direction === 'UP' ? -1 : 1;
    const entry = layout.children.reduce((first, node) => sign * node[axis] < sign * first[axis] ? node : first);
    const inset = 36;
    const x = axis === 'x' ? (sign === 1 ? inset : size.width - inset - entry.width) : (size.width - entry.width) / 2;
    const y = axis === 'y' ? (sign === 1 ? inset : size.height - inset - entry.height) : (size.height - entry.height) / 2;
    isFitted = false;
    setCamera(x - entry.x, y - entry.y, 1);
  } else fitDiagram();
}

function minimumScale() {
  return Math.min(.08, overview.scale, camera.scale);
}

function updateCameraControls() {
  zoomIn.disabled = !layout || camera.scale >= maximumScale;
  zoomOut.disabled = !layout || camera.scale <= minimumScale();
  fitButton.disabled = !layout;
  const percentage = camera.scale < .01 ? (camera.scale * 100).toPrecision(1) : Math.round(camera.scale * 100);
  zoomLevel.value = layout ? `${percentage}%` : '—';
}

function paintCamera() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    stage?.setAttribute('transform', `translate(${camera.x} ${camera.y}) scale(${camera.scale})`);
    updateCameraControls();
  });
}

function setCamera(x, y, scale) {
  camera = { x, y, scale };
  paintCamera();
}

function canvasOverlays() {
  const viewportBounds = viewport.getBoundingClientRect();
  const controls = openRelated.hidden ? [diagramControls] : [diagramControls, openRelated];
  return controls.map(control => {
    const { left, right, top, bottom } = control.getBoundingClientRect();
    return {
      left: left - viewportBounds.left,
      right: right - viewportBounds.left,
      top: top - viewportBounds.top,
      bottom: bottom - viewportBounds.top,
    };
  });
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function calculateOverview() {
  const { width, height } = size;
  const overlays = canvasOverlays();
  function fit(left, right, bottom) {
    const availableWidth = right - left;
    const scale = Math.min(1.25, Math.max(Number.EPSILON, Math.min((availableWidth - 22) / layout.width, (bottom - 20) / layout.height)));
    return { x: left + (availableWidth - layout.width * scale) / 2, y: (bottom - layout.height * scale) / 2, scale };
  }
  function fits({ x, y, scale }) {
    const bounds = { left: x, top: y, right: x + layout.width * scale, bottom: y + layout.height * scale };
    return !overlays.some(overlay => overlaps(bounds, overlay));
  }
  const full = fit(0, width, height);
  if (fits(full)) return full;

  // Try the open areas beside and above the floating controls without cropping the viewport.
  const [toolbar, drillAction] = overlays;
  const leftEdges = drillAction ? [0, drillAction.right] : [0];
  const rightEdges = [width, toolbar.left];
  const bottomEdges = [height, ...overlays.map(overlay => overlay.top)];
  let best;
  for (const left of leftEdges) {
    for (const right of rightEdges) {
      if (right <= left) continue;
      for (const bottom of bottomEdges) {
        if (bottom <= 0) continue;
        const candidate = fit(left, right, bottom);
        if ((!best || candidate.scale > best.scale) && fits(candidate)) best = candidate;
      }
    }
  }
  return best ?? full;
}

function fitDiagram() {
  if (!layout) return;
  isFitted = true;
  setCamera(overview.x, overview.y, overview.scale);
}

new ResizeObserver(([entry]) => {
  const previous = size;
  size = entry.contentRect;
  if (!layout) return;
  overview = calculateOverview();
  if (isFitted) fitDiagram();
  else setCamera(camera.x + (size.width - previous.width) / 2, camera.y + (size.height - previous.height) / 2, camera.scale);
}).observe(viewport);

function zoomAt(factor, x = size.width / 2, y = size.height / 2) {
  if (!layout) return;
  const scale = Math.max(minimumScale(), Math.min(maximumScale, camera.scale * factor));
  if (scale === camera.scale) return;
  isFitted = false;
  const ratio = scale / camera.scale;
  setCamera(x - (x - camera.x) * ratio, y - (y - camera.y) * ratio, scale);
}

function centerOn(id) {
  const node = positions.get(id);
  if (!node) return;
  isFitted = false;
  const scale = Math.min(Math.max(1, camera.scale), size.width / (node.width + 20), size.height / (node.height + 20));
  setCamera(size.width / 2 - (node.x + node.width / 2) * scale, size.height / 2 - (node.y + node.height / 2) * scale, scale);
}

function updateSelection(previous) {
  nodeElements.get(previous)?.setAttribute('aria-pressed', 'false');
  nodeElements.get(selected)?.setAttribute('aria-pressed', 'true');
  for (const element of highlighted) element.classList.remove('related');
  highlighted = (adjacency.get(selected) ?? []).map(edge => edgeElements.get(edge.id)).filter(Boolean);
  for (const element of highlighted) element.classList.add('related');
  const drill = positions.has(selected) ? drillViews.get(selected) : null;
  const wasHidden = openRelated.hidden;
  openRelated.hidden = !drill;
  if (drill) openRelated.textContent = drill.kind === 'container' ? 'Open containers ↳' : 'Open components ↳';
  if (overview && wasHidden !== openRelated.hidden) {
    overview = calculateOverview();
    if (isFitted) fitDiagram();
  }
}

function selectNode(id) {
  const previous = selected;
  selected = id;
  updateSelection(previous);
}

function parentView(item) {
  const { views, nodes } = modelForView(item);
  const landscape = () => views.find(other => other.kind === 'systemLandscape');
  const context = system => views.find(other => other.kind === 'systemContext' && other.scope === system);
  if (item.kind === 'component') {
    const system = nodes.get(item.scope).parent;
    return views.find(other => other.kind === 'container' && other.scope === system) ?? context(system) ?? landscape();
  }
  if (item.kind === 'container') return context(item.scope) ?? landscape();
  if (item.kind === 'systemContext') return landscape();
}

function crumbLabel(item, parent, scope) {
  if (item.kind === 'systemContext' && item.title === 'System context') return scope;
  if (item.kind === 'systemLandscape' && item.title === 'System landscape') return 'Landscape';
  if (item.kind === 'container' && item.title === 'Container diagram') {
    return parent?.scope === item.scope ? 'Containers' : `${scope} / Containers`;
  }
  if (item.kind === 'component' && item.title === 'Component diagram') return `${scope} / Components`;
  return item.title;
}

function renderBreadcrumbs() {
  const trail = [];
  for (let item = view; item; item = parentView(item)) trail.unshift(item);
  const crumbs = $('breadcrumbs');
  crumbs.replaceChildren();
  const views = availableViews();
  if (views.length > 1) {
    const root = html('li');
    const browse = html('button', '', 'Views');
    browse.type = 'button';
    browse.setAttribute('aria-haspopup', 'dialog');
    browse.addEventListener('click', () => openViewIndex(views, 'Views'));
    root.append(browse);
    crumbs.append(root);
  }
  if (trail.length > 1) {
    const overflow = html('li', 'crumb-overflow');
    const separator = html('span', 'crumb-separator', '/');
    separator.setAttribute('aria-hidden', 'true');
    const browse = html('button', '', '…');
    browse.type = 'button';
    browse.title = 'Parent diagrams';
    browse.setAttribute('aria-label', 'Show parent diagrams');
    browse.setAttribute('aria-haspopup', 'dialog');
    browse.addEventListener('click', () => openViewIndex(trail.slice(0, -1), 'Parent diagrams'));
    overflow.append(separator, browse);
    crumbs.append(overflow);
  }
  for (let index = 0; index < trail.length; index++) {
    const item = trail[index];
    const parent = trail[index - 1];
    const scope = modelForView(item).nodes.get(item.scope)?.name;
    const label = crumbLabel(item, parent, scope);
    const current = item === view;
    const row = html('li', current ? 'crumb-current' : 'crumb-ancestor');
    if (crumbs.childElementCount) {
      const separator = html('span', 'crumb-separator', '/');
      separator.setAttribute('aria-hidden', 'true');
      row.append(separator);
    }
    const crumb = html(current ? 'span' : 'button', '', label);
    crumb.title = scope ? `${scope} · ${item.title}` : item.title;
    if (current) {
      crumb.setAttribute('aria-current', 'page');
      crumb.tabIndex = -1;
    } else {
      crumb.type = 'button';
      crumb.addEventListener('click', () => changeView(item));
    }
    row.append(crumb);
    crumbs.append(row);
  }
}

function openViewIndex(items, title) {
  $('view-heading').textContent = title;
  $('view-index').replaceChildren(...items.map(item => {
    const row = html('li');
    const choice = html('button', '', item.title);
    const scope = modelForView(item).nodes.get(item.scope);
    const change = baseline && (!model.views.includes(item) ? 'Removed' : !baseline.views.some(old => old.key === item.key) ? 'Added' : '');
    const detail = [scope?.name, change].filter(Boolean).join(' · ');
    if (detail) choice.append(html('small', '', detail));
    if (item === view) choice.setAttribute('aria-current', 'page');
    choice.addEventListener('click', () => {
      viewDialog.close();
      changeView(item);
    });
    row.append(choice);
    return row;
  }));
  viewDialog.showModal();
  (viewDialog.querySelector('[aria-current]') ?? $('view-index').querySelector('button'))?.focus();
}

function comparisonGraph() {
  const result = compareViews(baseline, model, view.key, changesOnly.checked);
  const counts = Object.entries(result.counts);
  const legend = counts.some(([, count]) => count) ? counts.map(([change, count]) =>
    html('span', `diff-${change}`, `${changeMarks[change]} ${count} ${change}`)) : ['No diagram changes'];
  $('diff-counts').replaceChildren(...legend);
  return result;
}

async function render() {
  const token = ++revision;
  const status = $('canvas-status');
  const message = $('canvas-message');
  $('workspace-name').textContent = model.name;
  $('workspace-name').title = model.name;
  flowSelect.value = direction;
  flowSelect.title = `Flow direction · ${flowSelect.selectedOptions[0].textContent}`;
  $('direction-icon').style.transform = `rotate(${directions[direction]}deg)`;
  graph = baseline ? comparisonGraph() : createGraph(model, view);
  const empty = graph.nodes.length === 0;
  flowSelect.disabled = empty;
  adjacency = new Map(graph.nodes.map(node => [node.id, []]));
  for (const edge of graph.edges) {
    adjacency.get(edge.from).push(edge);
    if (edge.to !== edge.from) adjacency.get(edge.to).push(edge);
  }
  if (!adjacency.has(selected)) selected = null;
  drillViews = new Map();
  for (const item of availableViews()) {
    if (item !== view && (item.kind === 'container' || item.kind === 'component') && !drillViews.has(item.scope)) {
      drillViews.set(item.scope, item);
    }
  }
  svg.setAttribute('aria-label', `${view.title}${baseline ? ' comparison' : ''}, ${graph.nodes.length} nodes, ${graph.edges.length} relationships`);
  layout = null;
  overview = null;
  stage = null;
  positions.clear();
  nodeElements.clear();
  edgeElements.clear();
  svg.replaceChildren();
  openRelated.hidden = true;
  $('export').disabled = true;
  updateCameraControls();
  status.hidden = false;
  $('edit-empty-source').hidden = !empty || Boolean(baseline);
  message.textContent = empty ? (baseline && changesOnly.checked ? 'No changes in this view.' : 'No nodes in this view.') : 'Laying out…';
  if (empty) return;
  try {
    const key = JSON.stringify([view.key, direction, Boolean(baseline && changesOnly.checked)]);
    if (!layouts.has(key)) {
      if (layouts.size >= 12) layouts.delete(layouts.keys().next().value);
      const cache = layouts;
      cache.set(key, layoutGraph(graph, direction).catch(error => {
        cache.delete(key);
        throw error;
      }));
    }
    const result = await layouts.get(key);
    if (token !== revision) return;
    paintGraph(result);
    status.hidden = true;
    $('export').disabled = false;
  } catch (error) {
    if (token === revision) message.textContent = error.message;
  }
}

function changeView(next, { push = true, flow = defaultDirection(next) } = {}) {
  next = availableViews().find(item => item.key === next.key) ?? next;
  if (push && next === view) return;
  view = next;
  direction = flow;
  recordView(push);
  save();
  renderBreadcrumbs();
  $('breadcrumbs').querySelector('[aria-current]').focus();
  return render();
}

window.addEventListener('popstate', event => {
  const next = viewAtLocation() ?? model.views[0];
  if (searchDialog.open) searchDialog.close();
  if (viewDialog.open) viewDialog.close();
  changeView(next, { push: false, flow: storedDirection(next, event.state) ?? defaultDirection(next) });
});

flowSelect.addEventListener('change', () => {
  direction = flowSelect.value;
  recordView();
  save();
  render();
});
openRelated.addEventListener('click', () => changeView(drillViews.get(selected)));

viewport.addEventListener('wheel', event => {
  if (!layout) return;
  event.preventDefault();
  const rect = viewport.getBoundingClientRect();
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1);
  zoomAt(Math.exp(-Math.max(-180, Math.min(delta, 180)) * .004), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });

viewport.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || !layout) return;
  suppressClick = false;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: camera };
});
viewport.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!suppressClick && Math.hypot(dx, dy) < 4) return;
  if (!suppressClick) {
    suppressClick = true;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('dragging');
  }
  isFitted = false;
  setCamera(drag.origin.x + dx, drag.origin.y + dy, camera.scale);
});
function endDrag() {
  drag = null;
  viewport.classList.remove('dragging');
}
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(name, endDrag);
viewport.addEventListener('pointerleave', () => { if (!suppressClick) endDrag(); });
viewport.addEventListener('click', event => {
  if (suppressClick) return;
  selectNode(event.target.closest('.node')?.dataset.id ?? null);
});
viewport.addEventListener('dblclick', event => {
  const id = event.target.closest('.node')?.dataset.id;
  const target = drillViews.get(id);
  if (target) changeView(target);
  else if (id) centerOn(id);
});
viewport.addEventListener('focusin', event => {
  const id = event.target.closest('.node')?.dataset.id;
  const node = positions.get(id);
  if (!node) return;
  const { x, y, scale } = camera;
  const left = x + node.x * scale;
  const top = y + node.y * scale;
  const bounds = { left, top, right: left + node.width * scale, bottom: top + node.height * scale };
  if (left < 0 || bounds.right > size.width || top < 0 || bounds.bottom > size.height
    || canvasOverlays().some(overlay => overlaps(bounds, overlay))) centerOn(id);
});
viewport.addEventListener('keydown', event => {
  const id = event.target.closest('.node')?.dataset.id;
  const pan = { ArrowLeft: [45, 0], ArrowRight: [-45, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] }[event.key];
  const target = event.key === 'Enter' && drillViews.get(id);
  if (target) changeView(target);
  else if (id && (event.key === 'Enter' || event.key === ' ')) selectNode(id);
  else if (pan && layout) {
    isFitted = false;
    setCamera(camera.x + pan[0], camera.y + pan[1], camera.scale);
  } else return;
  event.preventDefault();
});
fitButton.addEventListener('click', fitDiagram);
zoomIn.addEventListener('click', () => zoomAt(1.2));
zoomOut.addEventListener('click', () => zoomAt(1 / 1.2));

function download(name, contents, mime) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = html('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('export').addEventListener('click', () => {
  if (!stage || !layout) return;
  const exportSvg = svg.cloneNode(true);
  exportSvg.removeAttribute('id');
  exportSvg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  exportSvg.setAttribute('width', Math.ceil(layout.width));
  exportSvg.setAttribute('height', Math.ceil(layout.height));
  for (const mark of exportSvg.querySelectorAll('.drill-mark')) mark.remove();
  for (const edge of exportSvg.querySelectorAll('.related')) edge.classList.remove('related');
  for (const node of exportSvg.querySelectorAll('.node')) {
    for (const attr of ['tabindex', 'role', 'aria-pressed', 'aria-description']) node.removeAttribute(attr);
  }
  exportSvg.lastElementChild.removeAttribute('transform');
  exportSvg.lastElementChild.before(graphic('rect', { width: '100%', height: '100%', fill: graphColors.canvas }));
  exportSvg.prepend(graphic('title', {}, `${model.name} — ${view.title}${baseline ? ' comparison' : ''}`));
  download(`${view.key.replace(/[^a-z0-9_-]/gi, '-')}${baseline ? '-diff' : ''}.svg`, new XMLSerializer().serializeToString(exportSvg), 'image/svg+xml');
});

function updateDraftStatus() {
  $('source-draft').hidden = source.value === dsl;
}

function onDraftChange() {
  $('source-error').textContent = '';
  updateDraftStatus();
}

source.value = typeof saved?.draft === 'string' ? saved.draft : dsl;
source.addEventListener('input', onDraftChange);
sourceDialog.addEventListener('close', save);
window.addEventListener('pagehide', () => { if (sourceDialog.open) save(); });
function openSource() {
  updateDraftStatus();
  if (!sourceDialog.open) sourceDialog.showModal();
  source.focus();
}
$('open-source').addEventListener('click', openSource);
$('edit-empty-source').addEventListener('click', openSource);
function applySource(value) {
  model = parseDsl(value);
  const next = availableViews().find(item => item.key === view.key) ?? model.views[0];
  dsl = value;
  source.value = value;
  layouts = new Map();
  onDraftChange();
  sourceDialog.close();
  return changeView(next, { push: false });
}
$('source-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    applySource(source.value);
  } catch (error) {
    $('source-error').textContent = error.message;
  }
});
$('open-diff').addEventListener('click', () => {
  diffDialog.showModal();
  baselineInput.focus();
});
function showComparison(value) {
  baseline = parseDsl(value);
  baselineInput.value = value;
  $('diff-error').textContent = '';
  diffDialog.close();
  $('diff-bar').hidden = false;
  layouts = new Map();
  const next = availableViews().find(item => item.key === view.key) ?? model.views[0];
  return changeView(next, { push: false, flow: next === view ? direction : defaultDirection(next) });
}
$('diff-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    showComparison(baselineInput.value);
  } catch (error) {
    $('diff-error').textContent = error.message;
  }
});
function exitComparison() {
  baseline = undefined;
  $('diff-bar').hidden = true;
  layouts = new Map();
  const next = model.views.find(item => item.key === view.key) ?? model.views[0];
  return changeView(next, { push: false, flow: next === view ? direction : defaultDirection(next) });
}
$('exit-diff').addEventListener('click', exitComparison);
changesOnly.addEventListener('change', render);

function isFileDrag(event) {
  return event.dataTransfer?.types.includes('Files');
}

function bindDslImport(dialog, input, picker, open, error) {
  let loadRevision = 0;
  const clearFileDrag = () => dialog.classList.remove('file-drag');
  input.addEventListener('input', () => {
    loadRevision++;
    error.textContent = '';
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) loadRevision++;
    clearFileDrag();
  });

  async function load(files) {
    const revision = ++loadRevision;
    const [file] = files;
    if (files.length !== 1 || !file || (!/\.(dsl|txt)$/i.test(file.name) && file.type !== 'text/plain')) {
      error.textContent = 'Choose one .dsl or text file.';
      return;
    }
    error.textContent = '';
    try {
      const contents = await file.text();
      if (revision !== loadRevision || !dialog.open) return;
      input.value = contents;
      input.dispatchEvent(new Event('input'));
      input.focus();
    } catch {
      if (revision === loadRevision && dialog.open) error.textContent = 'Could not read this file.';
    }
  }

  open.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    if (picker.files.length) load(picker.files);
    picker.value = '';
  });
  for (const name of ['dragenter', 'dragover']) {
    dialog.addEventListener(name, event => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      dialog.classList.add('file-drag');
    });
  }
  dialog.addEventListener('dragleave', event => {
    if (!(event.relatedTarget instanceof Node) || !dialog.contains(event.relatedTarget)) clearFileDrag();
  });
  dialog.addEventListener('drop', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    clearFileDrag();
    load(event.dataTransfer.files);
  });
  document.addEventListener('dragend', clearFileDrag);
}
bindDslImport(sourceDialog, source, $('file'), $('load-file'), $('source-error'));
bindDslImport(diffDialog, baselineInput, $('baseline-file'), $('load-baseline'), $('diff-error'));
document.addEventListener('dragover', event => {
  if (!event.defaultPrevented && isFileDrag(event)) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  }
});
document.addEventListener('drop', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  sourceDialog.classList.remove('file-drag');
  diffDialog.classList.remove('file-drag');
});
$('download-source').addEventListener('click', () => download('workspace.dsl', source.value, 'text/plain'));
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => $(button.dataset.close).close());
}

function showResults() {
  const query = $('query').value.trim().toLowerCase();
  const results = $('results');
  const matches = [];
  for (const node of graph.nodes) {
    if ([node.name, node.type, node.technology, node.id].some(value => value.toLowerCase().includes(query))) matches.push(node);
    if (matches.length >= 60) break;
  }
  const rows = matches.map(node => {
    const row = html('li');
    const button = html('button', '', node.name);
    button.append(html('small', '', node.type));
    button.addEventListener('click', () => {
      searchDialog.close();
      selectNode(node.id);
      centerOn(node.id);
      nodeElements.get(node.id)?.focus({ preventScroll: true });
    });
    row.append(button);
    return row;
  });
  results.replaceChildren(...(rows.length ? rows : [html('li', '', 'No matching nodes in this view.')]));
}

function openSearch() {
  $('query').value = '';
  showResults();
  searchDialog.showModal();
  $('query').focus();
}

$('search').addEventListener('click', openSearch);
$('query').addEventListener('input', showResults);
searchDialog.addEventListener('keydown', event => {
  const buttons = [...$('results').querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
  else if (event.key === 'ArrowUp' && index >= 0) (buttons[index - 1] ?? $('query')).focus();
  else if (event.key === 'Enter' && event.target === $('query')) buttons[0]?.click();
  else return;
  event.preventDefault();
});
document.addEventListener('keydown', event => {
  if ((sourceDialog.open || diffDialog.open) && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    $(sourceDialog.open ? 'source-form' : 'diff-form').requestSubmit();
  }
  if (sourceDialog.open || diffDialog.open || searchDialog.open || viewDialog.open || event.target.matches('input, select, textarea')) return;
  if (event.key === '/' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) openSearch();
  else if (event.key === '+' || event.key === '=') zoomAt(1.2);
  else if (event.key === '-') zoomAt(1 / 1.2);
  else if (event.key === '0' && !event.metaKey && !event.ctrlKey) fitDiagram();
  else if (event.key === 'Escape') selectNode(null);
  else return;
  event.preventDefault();
});

recordView();
renderBreadcrumbs();
render();

registerDiagramTools({
  inspect: () => ({
    workspace: model.name,
    view: view.key,
    views: availableViews().map(({ key, title, kind }) => ({ key, title, kind })),
    direction,
    selected,
    comparison: baseline ? { changesOnly: changesOnly.checked, counts: graph.counts } : null,
    nodes: graph.nodes.map(({ id, name, type, description, technology, change, changes }) =>
      ({ id, name, type, description, technology, change, changes })),
    relationships: graph.edges.map(({ id, from, to, description, technology, change, changes }) =>
      ({ id, from, to, description, technology, change, changes })),
  }),
  openView: async key => {
    const next = availableViews().find(item => item.key === key);
    if (!next) throw new Error('Unknown view key. Inspect the diagram for available views.');
    await changeView(next);
    return { view: view.key };
  },
  focusNode: id => {
    if (!adjacency.has(id)) throw new Error('Node is outside the current diagram. Inspect the diagram for visible node IDs.');
    if (!nodeElements.has(id)) throw new Error('Diagram layout is unavailable. Wait for the canvas to finish loading.');
    selectNode(id);
    centerOn(id);
    return { selected: id };
  },
  applySource: async value => {
    if (source.value !== dsl && source.value !== value) throw new Error('Apply or clear the unapplied Source draft before replacing the workspace.');
    await applySource(value);
    return { workspace: model.name, view: view.key };
  },
  compare: async value => {
    await showComparison(value);
    return { view: view.key, counts: graph.counts };
  },
  filterChanges: async enabled => {
    if (!baseline) throw new Error('Load a comparison before filtering changes.');
    changesOnly.checked = enabled;
    await render();
    return { changesOnly: changesOnly.checked };
  },
  exitComparison: async () => {
    if (baseline) await exitComparison();
    return { comparison: null, view: view.key };
  },
});
