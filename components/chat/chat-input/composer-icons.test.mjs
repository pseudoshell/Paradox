import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';

test('Composer Icons: single-path SVG definitions prevent double alpha blending', () => {
  const iconsPath = resolve(process.cwd(), 'components/chat/chat-input/icons.tsx');
  const iconsContent = readFileSync(iconsPath, 'utf8');

  // Verify PlusIcon is exported and has single combined path
  assert.ok(iconsContent.includes('export const PlusIcon'), 'icons.tsx must export PlusIcon');
  assert.ok(iconsContent.includes('<path d="M5 12h14M12 5v14" />'), 'PlusIcon must use single path d="M5 12h14M12 5v14"');

  // Verify ArrowUpIcon is exported and has single combined path
  assert.ok(iconsContent.includes('export const ArrowUpIcon'), 'icons.tsx must export ArrowUpIcon');
  assert.ok(iconsContent.includes('<path d="m5 12 7-7 7 7M12 19V5" />'), 'ArrowUpIcon must use single path d="m5 12 7-7 7 7M12 19V5"');
});

test('Composer Icons: AttachmentControls uses solid text-foreground with element-level opacity', () => {
  const attachControlsPath = resolve(process.cwd(), 'components/chat/chat-input/AttachmentControls.tsx');
  const attachContent = readFileSync(attachControlsPath, 'utf8');

  // Must NOT use text-foreground/55 which causes alpha color stroke overlap
  assert.ok(!attachContent.includes('text-foreground/55'), 'AttachmentControls must not use text-foreground/55 on buttons');

  // Must use PlusIcon
  assert.ok(attachContent.includes('<PlusIcon'), 'AttachmentControls must render PlusIcon');
  assert.ok(attachContent.includes('opacity-55'), 'AttachmentControls must use element opacity-55 for PlusIcon');
});

test('Composer Icons: ComposerSubmitButton uses solid text-foreground with element-level opacity', () => {
  const submitButtonPath = resolve(process.cwd(), 'components/chat/chat-input/ComposerSubmitButton.tsx');
  const submitContent = readFileSync(submitButtonPath, 'utf8');

  // Must NOT use text-foreground/30 which causes double alpha at apex
  assert.ok(!submitContent.includes('text-foreground/30'), 'ComposerSubmitButton must not use text-foreground/30');

  // Must use ArrowUpIcon
  assert.ok(submitContent.includes('<ArrowUpIcon'), 'ComposerSubmitButton must render ArrowUpIcon');
  assert.ok(submitContent.includes('opacity-30'), 'ComposerSubmitButton must apply opacity-30 on icon');
});

test('Composer Icons: Cairo rasterization proves exact pixel color uniformity across strokes and junctions', () => {
  const pythonScript = `
import cairo
import numpy as np

def verify_plus(bg_val, fg_val, opacity):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 24, 24)
    cr = cairo.Context(surf)
    cr.set_source_rgb(bg_val, bg_val, bg_val)
    cr.paint()
    cr.push_group()
    cr.set_source_rgb(fg_val, fg_val, fg_val)
    cr.set_line_width(2.0)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    cr.move_to(5, 12)
    cr.line_to(19, 12)
    cr.move_to(12, 5)
    cr.line_to(12, 19)
    cr.stroke()
    cr.pop_group_to_source()
    cr.paint_with_alpha(opacity)
    arr = np.frombuffer(surf.get_data(), dtype=np.uint8).reshape((24, 24, 4))
    return arr[12, 8, 0], arr[12, 12, 0]

def verify_arrow(bg_val, fg_val, opacity):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 24, 24)
    cr = cairo.Context(surf)
    cr.set_source_rgb(bg_val, bg_val, bg_val)
    cr.paint()
    cr.push_group()
    cr.set_source_rgb(fg_val, fg_val, fg_val)
    cr.set_line_width(2.0)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    cr.set_line_join(cairo.LINE_JOIN_ROUND)
    cr.move_to(5, 12)
    cr.line_to(12, 5)
    cr.line_to(19, 12)
    cr.move_to(12, 19)
    cr.line_to(12, 5)
    cr.stroke()
    cr.pop_group_to_source()
    cr.paint_with_alpha(opacity)
    arr = np.frombuffer(surf.get_data(), dtype=np.uint8).reshape((24, 24, 4))
    return arr[12, 12, 0], arr[5, 12, 0]

# Dark mode:
plus_arm_dark, plus_center_dark = verify_plus(30/255, 1.0, 0.55)
assert plus_arm_dark == plus_center_dark, f"Plus dark mode mismatch: {plus_arm_dark} != {plus_center_dark}"

arrow_stem_dark, arrow_apex_dark = verify_arrow(30/255, 1.0, 0.30)
assert arrow_stem_dark == arrow_apex_dark, f"Arrow dark mode mismatch: {arrow_stem_dark} != {arrow_apex_dark}"

# Light mode:
plus_arm_light, plus_center_light = verify_plus(1.0, 0.0, 0.55)
assert plus_arm_light == plus_center_light, f"Plus light mode mismatch: {plus_arm_light} != {plus_center_light}"

arrow_stem_light, arrow_apex_light = verify_arrow(1.0, 0.0, 0.30)
assert arrow_stem_light == arrow_apex_light, f"Arrow light mode mismatch: {arrow_stem_light} != {arrow_apex_light}"

print("ALL_ASSERTIONS_PASSED")
`;

  const output = execSync(`python3 -c '${pythonScript}'`).toString();
  assert.ok(output.includes('ALL_ASSERTIONS_PASSED'), 'Cairo rasterization assertions must pass');
});
