# F-008 — Image Editor: gaps and decisions

Implemented: Basic (crop with presets and numeric fields, rotate 90 and free, flip, resize, adjust, filters), **Meme & GIF** (outlined Impact captions, white header caption bars, one-click color themes, social crop shortcuts, multi-photo Animated GIF builder via `gifenc`), Advanced (layers with order, visibility, lock, opacity, blend; adjustment layers with exposure, levels, curves, auto levels; text with outline + uppercase + RTL toggle; box, oval, line, arrow, pen, marker, step numbers; eraser; solid, pixelate and blur redaction; history panel; project save and open), Annotate mode, PNG/JPG/WebP export with quality and scale, copy PNG.

Not implemented or different from the spec:
- **Project format** is a single JSON `.uuproj` (layer model plus PNG data URLs), not a ZIP. Undo history is not stored in the file.
- **AVIF export**: not offered in Image Editor (use F-007 Bulk Resizer & Converter for AVIF).
- **Keep metadata toggle**: exports always drop EXIF because pixels are re-encoded from a canvas.
- **HEIC input**: refused with a message that points to the converter tool.
- **Crop handles**: the crop area is drawn by dragging, social aspect shortcuts, or typed numerically.
- **Geometry ops flatten**: crop, rotate, flip and resize merge all layers (and adjustments) into one image first.
- **Workers / Cancel**: photo canvas operations run synchronously on the main thread; animated GIF frame encoding runs quickly in memory for web-sized GIFs (200–800px).
- **Preview proxy**: the on-screen canvas is rendered at up to 2048 px on the long side. Exports render at full resolution. Images above 50 MP (or 16384 px per side) are downscaled on open.
- **Fonts**: system font stacks (`System sans`, `Impact (Meme)`, `Serif`, `Monospace`). No bundled fonts, so missing glyphs on a device fall back to boxes.
- **Autosave to IndexedDB, edge-case tabs for multiple dropped files, Space-to-pan, touch pinch zoom, ShortcutHint popover**: not implemented.
- **History memory**: each redact or erase stores a full copy of the affected layer bitmap; the 50-step cap bounds it.
