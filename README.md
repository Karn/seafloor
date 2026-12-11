# Seafloor · C4 Playground

Run `python3 -m http.server 8000` from this directory and open `http://localhost:8000/`. The playground needs no build step or external services.

- Open **Source** and drop a `.dsl` or `.txt` file onto the dialog, or use **Open DSL…**. **Apply source** validates the draft and updates the diagram. The editor keeps an unapplied draft when you close it.
- Open **Compare** and paste or drop an earlier workspace DSL to see additions, removals, and edits against the applied source. Views match by key. Keep element identifiers stable across versions to track renames. Use **Changes only** to hide unchanged items while keeping the endpoints of changed relationships. Hover over a changed item for details.
- Drag to pan and scroll to zoom. Large diagrams can open at the start of the flow at a readable zoom. Use **Fit** or press **0** for the full overview. Use **Flow** to change direction.
- Press **/** or **Ctrl/⌘ K** to find a node in the current view. Select a node to highlight its relationships. A corner mark indicates a deeper view. Select the node and use the action below the canvas, or focus the node and press **Enter**. Use the breadcrumbs to open ancestors, **…** for collapsed ancestors, or **Views** to browse all diagrams. Your browser's Back and Forward buttons retrace diagram changes.
- **Export** downloads an SVG of the full current view. **Save DSL** in the source editor downloads the workspace.
- Tag dependencies `External` or `Database` to put them at the downstream end of the diagram. Container and component views outline the scope, with owned databases inside and external dependencies beyond it.

## Chrome WebMCP

Seafloor exposes browser-native tools to inspect the diagram, open views, focus nodes, apply workspace DSL, and control comparisons. Open the app over HTTPS or on localhost in a Chrome version that supports WebMCP. Enable `chrome://flags/#enable-webmcp-testing` if your version requires it, then reload the app. Use the WebMCP tab in Chrome DevTools under Application to inspect and test the tools. [Chrome WebMCP documentation](https://developer.chrome.com/docs/devtools/application/webmcp)

The parser covers people, software systems, containers, components, custom elements, relationships, and the system landscape, system context, container, component, and custom views. It supports explicit identifiers, hierarchical identifiers, wildcard and identifier-based view selection, and autolayout direction. It uses the playground palette for all diagrams. Structurizr styles, themes, deployment views, dynamic views, expression-based filters, includes, and scripts are outside this subset.

[ELK Layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html) runs in a Web Worker and uses layer-sweep crossing minimization with orthogonal routing. The locally hosted worker is from [elkjs 0.11.1](https://github.com/kieler/elkjs/tree/v0.11.1) under the [Eclipse Public License 2.0](vendor/elk-LICENSE.md).

The Fit and flow direction controls use [Microsoft Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) under the [MIT License](vendor/fluent/LICENSE).
