export function registerDiagramTools(actions) {
  const context = document.modelContext ?? navigator.modelContext;
  if (typeof context?.registerTool !== 'function') return;

  const tools = [
    ['inspect_diagram', 'Read the current Seafloor view, available views, visible nodes and relationships, selection, and comparison state.', actions.inspect],
    ['open_diagram_view', 'Open a Seafloor diagram by its view key.', actions.openView, 'key', 'string', 'View key from inspect_diagram.'],
    ['focus_diagram_node', 'Select a visible node, highlight its relationships, and center the canvas on it.', actions.focusNode, 'id', 'string', 'Node ID from inspect_diagram.'],
    ['apply_workspace_source', 'Replace the applied workspace with Structurizr DSL and save it in this browser.', actions.applySource, 'dsl', 'string', 'Complete Structurizr workspace DSL.'],
    ['compare_workspace_source', 'Compare an earlier Structurizr workspace with the applied workspace and mark changes on the canvas.', actions.compare, 'dsl', 'string', 'Complete baseline workspace DSL.'],
    ['filter_diagram_changes', 'Show only changed items and their endpoints in the active comparison, or restore the full diagram.', actions.filterChanges, 'enabled', 'boolean', 'True to show changes only.'],
    ['exit_diagram_comparison', 'Exit comparison mode and show the applied workspace.', actions.exitComparison],
  ];

  const registration = Promise.allSettled(tools.map(async ([name, description, action, field, type, fieldDescription]) => {
    await context.registerTool({
      name,
      description,
      inputSchema: {
        type: 'object',
        properties: field ? { [field]: { type, description: fieldDescription } } : {},
        required: field ? [field] : [],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: action === actions.inspect, untrustedContentHint: true },
      async execute(input) {
        const value = input?.[field];
        if (field && typeof value !== type) return { error: `Provide "${field}" as a ${type}.` };
        try {
          return await action(value);
        } catch (error) {
          return { error: error.message };
        }
      },
    });
  })).then(results => {
    for (const result of results) {
      if (result.status === 'rejected') console.warn('Seafloor WebMCP tool registration failed', result.reason);
    }
  });
  context.waitForToolsUntil?.(registration);
}
