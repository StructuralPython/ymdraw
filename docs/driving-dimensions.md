# Plan: driving dimensions (type a length, the drawing changes)

Status: plan only, not built. 2026-12-17.

## The feature

Double-click a dimension's text, type a length ("4.5 m", "4500", "14'-9 1/2\""),
press Enter: the drawing changes so the two points the dimension measures are
that far apart, and everything connected to them stays connected.

It rests on what is now built: dimensions know what their points are on
(anchors), and the node index knows what meets at each point (incidence and
roles). Without those two there is no way to say what should move.

## Recommended design (phase 1)

A typed value is an **action**, not a lasting constraint: it changes the
geometry once, as one undo step. The dimension then goes on following its
points like any other. (A lasting constraint, where the length stays put while
other things change, needs a geometric solver: see phase 2.)

The move is CAD's **stretch**, limited to what is connected:

1. Parse the input in the drawing's units into a world length, then into scene
   length `L*` (scale.ts `sceneLength`).
2. The dimension measures along `u` (A→B for aligned, x or y for linear). Now
   `d = (B − A)·u`; the target is `sign(d)·L*`; the move is `Δ = (sign(d)·L* − d)·u`.
3. One side moves: by default **B**, the second point picked. Tab in the edit
   box swaps to A; Alt splits Δ between both sides.
4. **What moves:** the elements connected to the moving point through joints
   (the node index's connected component), and only the parts of them at or
   beyond the moving point along `u`:
   - an element entirely at or beyond it **moves** by Δ;
   - an element that straddles it **stretches**: only its vertices beyond move;
   - anything not connected, or behind the point, stays.

   That is how a designer thinks: "make this bay 4.5 m; everything on the right
   moves over; the beams across the bay get longer."
5. A preview before Enter: the moved geometry in ghost lines, and a list of
   other dimensions whose values would change.
6. Apply as one undo step; the node index and every dimension follow as now.

Roughly 500–700 lines with tests, and probably one small hook in the fork (see
"Excalidraw specifics").

## Edge cases: where it gets hard or ambiguous

### Which side moves

1. **Nothing says which side is fixed.** Both points are usually equally free.
   Default B, Tab to swap, Alt for both. The preview makes the choice visible
   before it happens. Later: elements marked fixed (Excalidraw's lock, or a
   ymdraw "support" flag) decide it.
2. **Both sides fixed** (both locked): refuse, saying which elements hold it.
3. **A free point** (clicked on empty space, not on anything): moving it moves
   nothing in the drawing, only the dimension itself. Allow, but say so.

### What the point is on

4. **A line's end or vertex**: clean. Move the vertex and the line stretches.
5. **A box's corner**: a rectangle can't move one corner and stay a rectangle.
   Along its own axes, resize it (opposite corner fixed). Along any other
   direction (a diagonal, or a rotated box), refuse or move the whole box.
   Diamonds have the same problem.
6. **A midpoint**: moving a midpoint means moving the whole segment, so both
   ends, which is a translation, not a stretch. Treat as "move the element",
   or refuse.
7. **An ellipse's centre** moves the ellipse. **A quadrant** resizes it, but
   about its centre or its opposite quadrant? Ambiguous: pick one (opposite
   quadrant fixed, like a box corner) and preview it.
8. **A point along a segment** (a T: the post standing on the beam, or a
   "nearest" pick):
   - across the segment, the segment itself has to move (the beam), which
     drags whatever else is on it;
   - along the segment, the segment doesn't change at all: what moves is the
     element that *ends* there (the post), found from the node index's
     incidence. With nothing ending there, only the anchor's fraction `t`
     changes, and nothing visible moves.
9. **An intersection** is where two lines' extensions cross. Making it move
   means moving one line or both, with endless ways to do it. Refuse and make
   it a **reference dimension**, shown in parentheses, as CAD does: it
   measures but can't drive.

### Connectivity

10. **A joint where several members meet**: the members that *end* there
    stretch with it. A member that *passes through* (role "on") would be left
    behind and the joint broken. Either move the through member too (it is
    connected, and the stretch rule covers it), or slide the joint along it
    when Δ is along it. Show it in the preview rather than guessing quietly.
11. **Unrelated drawing beyond the point** (a title block, a separate detail
    to the right): a plain CAD stretch moves everything in the window. Limiting
    the move to the connected component is what keeps unrelated drawing still,
    and it needs the node index. It also means two members that only look
    connected (they overlap but don't share a node) won't move together:
    Show nodes is how the user checks.
12. **The fixed point is connected to the moving one by a path** (one frame):
    a rigid move of the component would move A too, and the length would not
    change. That is why the rule is stretch (split by position along `u`), not
    "move everything connected".
13. **Closed loops** (a portal frame: two columns and a beam, a slab outline):
    fine under stretch: the members crossing the split stretch, the rest moves.
14. **Members crossing the split that can't stretch**: a rotated box, an
    ellipse, text, a freehand line. Move them whole, leave them, or refuse.
    Each choice surprises someone; the preview must show which happened.
15. **Shortening past zero**: a member straddling the split gets shorter by Δ.
    If Δ is larger than its length behind the point, it would turn inside out.
    Refuse, naming the member.
16. **New accidental joints**: after the move, a point can land within
    tolerance of another element and silently become a joint. Highlight new
    joints in the preview; it may be intended ("close the gap") or not.

### Other dimensions

17. **Side effects**: dimensions with one point on each side of the split
    change value. That is the point of the preview list.
18. **Conflicts**: if those other values matter (a dimension the user typed
    earlier), this edit silently undoes them. With one-shot values there is no
    record that they mattered. Making typed values lasting turns this into
    constraint solving (phase 2).
19. **Chains and baselines** (a string of bay dimensions, or an overall plus
    its parts): changing one bay should move the rest along. The stretch does
    that, but the overall then changes too, when the designer may have meant to
    keep the overall and shrink the next bay. Ambiguous by nature; a later
    "keep overall" option could pick the neighbouring dimension to absorb Δ.

### Direction and values

20. **An aligned dimension on a diagonal**: the split is perpendicular to the
    diagonal, so axis-aligned members crossing it stretch diagonally (they
    skew). Correct by the rule, but often not what's meant. Maybe offer
    "stretch along A→B only for the measured element".
21. **A linear dimension between offset points** (horizontal distance between
    two points at different heights): only x changes. Correct, but the
    measured element, if diagonal, changes angle.
22. **Zero**: the two points would merge into one node. Refuse.
    **Negative**: refuse (or read it as flipping the side; too clever).
23. **Rounding**: the dimension shows "4.20 m" at 2 decimal places, but the
    real length is 4.2034 m. Typing "4.20" moves the point 3.4 mm, which is
    right (it makes the length exact), but it surprises someone who typed the
    number they saw. Show the full value in the edit box.
24. **Units in the input**: a bare number is in the drawing's units; accept
    "4200 mm", "4.2 m", "13'-9 1/4\"", and maybe "=3*1.2". With feet and
    inches drawings, "12" could mean 12 feet or 12 inches: decide (CAD: inches)
    and show the parsed value as the user types.
25. **Not a number** ("EQ", "TYP", "VARIES"): in CAD that is a **text
    override**: the label changes, the geometry doesn't. Decide: allow it
    (marked overridden, shown in another colour) or refuse. Either way it must
    be explicit, never a failed parse that does nothing.
26. **No scale set**: lengths are paper millimetres. Works, but rarely what
    anyone means; prompt to set a scale.

### Excalidraw specifics

27. **Double-clicking text opens Excalidraw's own text editor**, which would
    let the user type "4500" as plain text: the label changes and nothing
    moves, until the next rebuild puts the measured value back. ymdraw needs to
    take that double-click for dimension text: a small fork hook (for example
    `onDoubleClickElement` that can cancel), or blocking it by element type
    from outside, which is fragile.
28. **Arrows bound to boxes** follow a box only when Excalidraw moves it. When
    ymdraw moves elements with `updateScene`, bound arrows and text in
    containers must be updated too: through the fork's binding update, or by
    including them in the move.
29. **Rotated elements**: a line's points are stored unrotated, with an angle.
    Moving one vertex in scene coordinates means undoing the rotation, and
    Excalidraw then renormalises the line (first point at 0,0, a new x and y).
    That's doable, but it's where off-by-a-hair bugs live. The jitter test
    should cover it.
30. **Groups, frames, locked elements**: moving part of a group is fine. An
    element moved out of its frame stays in it unless told otherwise. Locked
    means fixed (see 1).
31. **Undo**: the move and every dimension's rebuild must be one undo step
    (today followDimensions records nothing by itself, which is right for
    following but not for this action).

## Phase 2 (not recommended yet): lasting constraints

Typed values that stay true while other things change: a parametric sketch, as
in Fusion, Onshape or FreeCAD. It needs a geometric constraint solver (FreeCAD's
planegcs is LGPL and has been compiled to WebAssembly; a small Newton solver for
lengths only is possible), plus a UI for over-constrained and under-constrained
states. That is a different product feature. The node index and anchors would
carry over: they are the solver's variables and constraints.

## Tests the build would need

- Every edge case above as a unit test on plain element data (no editor).
- The jitter test from the node index, run on the moved drawing: topology after
  the move must be the same when inputs are nudged.
- Repeat test: typing the value the dimension already shows changes nothing.
- A browser test: frame with two bays, set the first bay, check the second bay
  moved, the beams stretched, the unrelated detail stayed, and undo restores it.
