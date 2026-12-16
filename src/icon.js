// All sizes use the same 24-unit drawing, including Firefox's toolbar icon.
export const glyphs = {
  ready: "M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4",
  busy: "M20 12a8 8 0 1 1-8-8",
  done: "m4 12 5 5L20 6",
  error: "M12 4v10m0 5v1",
};

export function icon(state = "ready") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  for (const [key, value] of Object.entries({
    d: glyphs[state],
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }))
    path.setAttribute(key, value);
  svg.append(path);
  return svg;
}
