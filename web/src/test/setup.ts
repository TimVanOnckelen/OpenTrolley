import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { resetApiClient } from "../api/client.js";

beforeEach(() => {
  // A fresh IndexedDB per test: no replica leaks between tests.
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  resetApiClient();
});
