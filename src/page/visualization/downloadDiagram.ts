import Viz from 'viz.js';
const { Module, render } = require('viz.js/full.render.js');

/**
 * Renders a DOT graph to a PNG and triggers a browser download. Uses viz.js's
 * own renderImageElement (SVG -> canvas -> PNG blob internally) rather than
 * VizWrapper's renderSVGElement, since we want a raster image file, not a
 * DOM node to display inline.
 */
export async function downloadDiagramPng(dot: string, filename: string): Promise<void> {
    const viz = new Viz({ Module, render });
    const image = await viz.renderImageElement(dot);
    const link = document.createElement('a');
    link.href = image.src;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(image.src);
}
