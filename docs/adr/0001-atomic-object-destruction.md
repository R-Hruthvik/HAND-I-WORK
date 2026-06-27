# ADR 0001: Atomic Sandbox Object Destruction and Event Dispatch

## Status
Accepted

## Context
In previous sessions, removing an object was handled in a distributed fashion. If a removal operation failed halfway or did not clean up the physics simulation, the rigid body remained in the Cannon-es physics world. This resulted in "ghost collisions," where newly spawned objects would bounce off invisible boundaries, and stale hand-interaction references would cause runtime exceptions.

## Decision
1. We will enforce **atomic destruction** of `Sandbox Objects` within the primary interaction API.
2. The removal sequence must strictly perform:
   * Disposal of WebGL visual resources (`geometry` and `material` of the Three.js mesh).
   * Removal of the mesh from the Three.js scene graph.
   * Complete removal of the physical body from the Cannon-es simulation world.
   * Synchronous cleanup of all active references (active grabs, pointer targets, selection states).
3. We will introduce a lightweight event-dispatch hook so other modules (such as the UI, HUD, or loggers) can listen to and react to the object's destruction without coupling the core interaction loop to UI updates.

## Consequences
* **Positive**: Eliminates ghost collisions entirely and prevents memory leaks from undisposed materials/geometries.
* **Positive**: Ensures hand state invariants (e.g. `isGrabbing`) are always kept in sync.
* **Neutral**: Modifies the `removeObject` interface to handle complete, synchronous cleanup.
