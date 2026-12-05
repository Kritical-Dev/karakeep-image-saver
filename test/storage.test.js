import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hasGmStorage,
  readSecret,
  readStorage,
  writeSecret,
  writeStorage,
} from "../src/core/storage.js";

function withGmStorage(stub, run) {
  const previous = {
    get: globalThis.GM_getValue,
    set: globalThis.GM_setValue,
  };
  globalThis.GM_getValue = stub.get;
  globalThis.GM_setValue = stub.set;
  try {
    return run();
  } finally {
    if (previous.get === undefined) delete globalThis.GM_getValue;
    else globalThis.GM_getValue = previous.get;
    if (previous.set === undefined) delete globalThis.GM_setValue;
    else globalThis.GM_setValue = previous.set;
  }
}

function withLocalStorage(entries, run) {
  const previous = globalThis.window;
  const store = new Map(Object.entries(entries));
  globalThis.window = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, value),
    },
  };
  try {
    return run(store);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

test("credentials never fall back to localStorage", () => {
  withLocalStorage(
    { "karakeep:karakeep.config": '{"server":"x","apiKey":"y"}' },
    () => {
      // No GM storage: a secret read must not see the page-visible copy.
      assert.equal(readSecret("karakeep.config", null), null);
      // And a secret write must not create one.
      assert.equal(
        writeSecret("karakeep.config", { server: "x", apiKey: "y" }),
        false,
      );
    },
  );
});

test("non-secret data still uses localStorage when grants are missing", () => {
  withLocalStorage({ "karakeep:karakeep.saved": '{"key":{"id":"b1"}}' }, () => {
    assert.deepEqual(readStorage("karakeep.saved", {}), { key: { id: "b1" } });
  });
});

test("credentials are written through GM storage", () => {
  const written = new Map();
  withGmStorage(
    {
      get: (key, fallback) => (written.has(key) ? written.get(key) : fallback),
      set: (key, value) => written.set(key, value),
    },
    () => {
      assert.equal(hasGmStorage(), true);
      assert.equal(writeSecret("karakeep.config", { apiKey: "k" }), true);
      assert.deepEqual(readSecret("karakeep.config", null), { apiKey: "k" });

      // GM storage wins over localStorage for shared, non-secret data too.
      withLocalStorage({ "karakeep:karakeep.saved": '{"wrong":true}' }, () => {
        writeStorage("karakeep.saved", { key: { id: "b2" } });
        assert.deepEqual(readStorage("karakeep.saved", {}), {
          key: { id: "b2" },
        });
      });
    },
  );
});

test("manager storage wins even when the key is missing", () => {
  withGmStorage({ get: (_key, fallback) => fallback, set: () => {} }, () => {
    withLocalStorage({ "karakeep:karakeep.saved": '{"stale":true}' }, () => {
      // A stale page-visible copy must not resurface once grants exist.
      assert.deepEqual(readStorage("karakeep.saved", {}), {});
    });
  });
});

test("hasGmStorage requires both read and write", () => {
  withGmStorage({ get: () => undefined, set: undefined }, () => {
    assert.equal(hasGmStorage(), false);
  });
});
