/**
 * Firefox `wrappedJSObject`-safe React fiber and props traversal helpers.
 *
 * Uses only plain indexed reads and `try/catch` property access so page-realm
 * objects never trigger Xray permission errors or mutate the host page.
 */

export const MAX_FIBER_HOPS = 80;
export const MAX_ARRAY_LENGTH = 200;
export const MAX_HOOK_NODES = 24;

export function safeIsArray(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

export function safeArrayLength(arr, maxLength = MAX_ARRAY_LENGTH) {
  try {
    const len = Number(arr.length);
    if (!Number.isFinite(len) || len <= 0) return 0;
    return Math.min(Math.floor(len), maxLength);
  } catch {
    return 0;
  }
}

export function isDomOrWindowObject(value) {
  try {
    if (!value || typeof value !== "object") return false;
    if (typeof value.nodeType === "number") return true;
    if (value.window === value) return true;
    return false;
  } catch {
    return true;
  }
}

export function isReactElement(value) {
  try {
    return Boolean(
      value && typeof value === "object" && value.$$typeof != null,
    );
  } catch {
    return true;
  }
}

function inspectMemoizedState(state, extractFromObject) {
  let cursor = state;
  for (
    let i = 0;
    i < MAX_HOOK_NODES && cursor && typeof cursor === "object";
    i += 1
  ) {
    let hasHookShape = false;
    let value;
    let next;
    try {
      hasHookShape = "memoizedState" in cursor || "next" in cursor;
      value = hasHookShape ? cursor.memoizedState : cursor;
      next = hasHookShape ? cursor.next : null;
    } catch {
      break;
    }
    if (value && typeof value === "object") {
      const result = extractFromObject(value);
      if (result && result.length > 0) return result;
    }
    if (!hasHookShape) break;
    cursor = next;
  }
  return [];
}

/**
 * Walk `__reactProps$` and `__reactFiber$` / `__reactInternalInstance$` parent
 * hops attached to a DOM node, returning the first non-empty array produced by
 * `extractFromObject(node)`.
 */
export function extractFromReactElement(element, extractFromObject) {
  if (!element || typeof element !== "object") return [];

  try {
    const raw = element.wrappedJSObject || element;
    const keys = Object.keys(raw);

    const propsKey = keys.find((key) => key.startsWith("__reactProps$"));
    if (propsKey) {
      try {
        const fromProps = extractFromObject(raw[propsKey]);
        if (fromProps && fromProps.length > 0) return fromProps;
      } catch {
        // Continue to fiber traversal.
      }
    }

    const fiberKey = keys.find(
      (key) =>
        key.startsWith("__reactFiber$") ||
        key.startsWith("__reactInternalInstance$"),
    );
    if (!fiberKey) return [];

    let cursor;
    try {
      cursor = raw[fiberKey];
    } catch {
      return [];
    }

    for (let hop = 0; hop < MAX_FIBER_HOPS && cursor; hop += 1) {
      let memoizedProps;
      let pendingProps;
      let memoizedState;
      try {
        memoizedProps = cursor.memoizedProps;
        pendingProps = cursor.pendingProps;
        memoizedState = cursor.memoizedState;
      } catch {
        break;
      }

      const fromMemoized = extractFromObject(memoizedProps);
      if (fromMemoized && fromMemoized.length > 0) return fromMemoized;

      if (pendingProps && pendingProps !== memoizedProps) {
        const fromPending = extractFromObject(pendingProps);
        if (fromPending && fromPending.length > 0) return fromPending;
      }

      if (memoizedState && typeof memoizedState === "object") {
        const fromState = inspectMemoizedState(
          memoizedState,
          extractFromObject,
        );
        if (fromState.length > 0) return fromState;
      }

      try {
        cursor = cursor.return;
      } catch {
        break;
      }
    }
  } catch {
    return [];
  }

  return [];
}
