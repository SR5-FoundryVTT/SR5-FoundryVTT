/**
 * DOM helpers that work across browser windows.
 */

type ElementConstructor = abstract new (...args: any[]) => HTMLElement;

/**
 * Test whether a value is an instance of an HTMLElement class, regardless of the window it was created in.
 *
 * Applications rendered into a detached window own elements built from that window's globals, so a plain
 * `instanceof` against the main window's classes fails for them.
 *
 * @param value The value to test, typically an event target.
 * @param cls The HTMLElement class to test against.
 */
export function isElementInstance<T extends ElementConstructor>(value: unknown, cls: T): value is InstanceType<T> {
    if (value instanceof cls) return true;
    if (!value || typeof value !== 'object') return false;
    return foundry.utils.isElementInstanceOf(value as HTMLElement, cls);
}

/** Give non-button controls native-style Enter and Space activation. */
export function activateOnKey(element: HTMLElement) {
    element.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        element.click();
    });
}

/**
 * Call back when Escape is pressed in the main window or any open detached window. The key press is consumed
 * before Foundry's configurable dismiss handling sees it, so it does not also close dialogs or open the main menu.
 *
 * Foundry binds its keyboard handling per window, so a dialog living in a detached window never reports its key
 * presses to the main window.
 *
 * @param callback Invoked on Escape.
 * @returns A function removing the listeners.
 */
export function onEscapeKey(callback: () => void): () => void {
    const listener = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        callback();
    };
    const windows = [window, ...foundry.applications.detached.windows.values().map(({ window: win }) => win)];
    for (const win of windows) win.addEventListener('keydown', listener, { capture: true });
    return () => {
        for (const win of windows) win.removeEventListener('keydown', listener, { capture: true });
    };
}

/** Call back on Escape for as long as the given promise is pending. */
export function onEscapeKeyWhilePending(pending: Promise<unknown>, callback: () => void) {
    const stop = onEscapeKey(callback);
    void pending.finally(stop);
}
