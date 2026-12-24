import type { ConnectionStatus } from '../shared/session-types';
import { requireElement } from './elements';
import { describeStatus } from './status-text';

/** Shows the progress and the failures of a connection. */
export class StatusPanel {
  readonly #overlay = requireElement('#status-overlay', HTMLElement);
  readonly #title = requireElement('#status-title', HTMLElement);
  readonly #detail = requireElement('#status-detail', HTMLElement);
  readonly #spinner = requireElement('#status-spinner', HTMLElement);
  readonly #pendingActions = requireElement('#pending-actions', HTMLElement);
  readonly #failedActions = requireElement('#failed-actions', HTMLElement);

  show(status: ConnectionStatus): void {
    const text = describeStatus(status);
    const isFailed = status.state === 'failed';
    const wasActive = 'active' in this.#overlay.dataset;
    this.#overlay.toggleAttribute('data-active', text !== undefined);
    this.#title.textContent = text?.title ?? '';
    this.#detail.textContent = text?.detail ?? '';
    this.#spinner.hidden = !text || isFailed;
    this.#pendingActions.hidden = !text || isFailed;
    this.#failedActions.hidden = !isFailed;
    // The panel gets the focus, not a button: a key that is still held must not press it.
    if (text && (!wasActive || isFailed)) this.#overlay.focus();
  }
}
