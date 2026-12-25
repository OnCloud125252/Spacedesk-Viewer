import type { InputEvent } from '../shared/session-types.ts';

/** Knows what is pressed on the remote PC, so that nothing stays pressed when a connection ends. */
export class PressedInput {
  /** The event that releases each pressed button, key or touch, in the order of the presses. */
  readonly #releases = new Map<string, InputEvent>();

  /**
   * Call this for each event before it is sent. Returns false if the event must not be sent,
   * because it belongs to a press that the remote PC does not have or that was already released.
   */
  apply(event: InputEvent): boolean {
    switch (event.type) {
      case 'mouse-button':
        return this.#change(`button ${event.button}`, event.pressed, { ...event, pressed: false });
      case 'key':
        return this.#change(`key ${event.code}`, event.pressed, { ...event, pressed: false });
      case 'touch': {
        const isPressed =
          event.phase === 'down' || (event.phase === 'move' && this.#releases.has('touch'));
        return this.#change('touch', isPressed, { ...event, phase: 'up' });
      }
      default:
        return true;
    }
  }

  /** Returns the releases for everything that is pressed, and forgets it. */
  takeReleases(): InputEvent[] {
    // The last press comes first, so that a modifier key outlasts the keys that it modifies.
    const releases = [...this.#releases.values()].reverse();
    this.#releases.clear();
    return releases;
  }

  #change(name: string, isPressed: boolean, release: InputEvent): boolean {
    if (!isPressed) return this.#releases.delete(name);
    this.#releases.set(name, release);
    return true;
  }
}
