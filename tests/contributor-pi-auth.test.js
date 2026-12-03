"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "assets", "contributor-apply.js"), "utf8");
const HTML = fs.readFileSync(path.join(ROOT, "contributor-apply.html"), "utf8");

class FakeElement {
  constructor() {
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.listeners = new Map();
    this.classes = new Set();
    this.classList = {
      toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name),
      add: (name) => this.classes.add(name),
      remove: (name) => this.classes.delete(name)
    };
  }

  addEventListener(type, callback) {
    const list = this.listeners.get(type) || [];
    list.push(callback);
    this.listeners.set(type, list);
  }

  async dispatch(type, event = {}) {
    const list = this.listeners.get(type) || [];
    for (const callback of list) {
      await callback({ preventDefault() {}, currentTarget: this, ...event });
    }
  }
}

function makePi({ init, authenticate } = {}) {
  return {
    init: init || (() => Promise.resolve()),
    authenticate: authenticate || (() => Promise.resolve({
      accessToken: "pi-access-token-test",
      user: { uid: "pi-app-uid", username: "mainnet-pioneer" }
    }))
  };
}

function boot({ pi, fetchImpl, onAppendScript } = {}) {
  const elements = new Map();
  const document = {
    head: {
      appendChild(script) {
        if (onAppendScript) onAppendScript(script, window);
        else if (script.onload) script.onload();
      }
    },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new FakeElement());
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    createElement() {
      return { src: "", async: false, onload: null, onerror: null };
    }
  };
  const window = { Pi: pi };
  const requests = [];
  const fetch = fetchImpl || (async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        network: "mainnet",
        pi_uid: "verified-mainnet-pi-uid",
        username: "mainnet-pioneer"
      })
    };
  });
  const quietConsole = { warn() {}, error() {}, log() {} };

  vm.runInNewContext(SOURCE, {
    window,
    document,
    fetch,
    console: quietConsole,
    URLSearchParams,
    Promise,
    Set,
    Array,
    String,
    Boolean,
    Error
  }, { filename: "assets/contributor-apply.js" });

  return { window, document, elements, requests, fetch };
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
}

test("initializes Pi SDK at page load and invokes authenticate directly from the button click", async () => {
  let initCount = 0;
  let authenticateCalledInsideClick = false;
  let clickIsActive = false;
  const pi = makePi({
    init(config) {
      initCount += 1;
      assert.equal(config.version, "2.0");
      assert.equal(config.sandbox, false);
      return Promise.resolve();
    },
    authenticate(scopes, onIncompletePaymentFound) {
      authenticateCalledInsideClick = clickIsActive;
      assert.deepEqual(Array.from(scopes), ["username"]);
      assert.equal(typeof onIncompletePaymentFound, "function");
      return Promise.resolve({
        accessToken: "pi-access-token-test",
        user: { uid: "pi-app-uid", username: "mainnet-pioneer" }
      });
    }
  });

  const app = boot({ pi });
  await flush();

  assert.equal(initCount, 1, "Pi.init should run once during page startup");
  const button = app.elements.get("connectPiButton");
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "Connect Pi");

  const handler = button.listeners.get("click")[0];
  clickIsActive = true;
  const clickPromise = handler({ preventDefault() {}, currentTarget: button });
  clickIsActive = false;
  await clickPromise;

  assert.equal(authenticateCalledInsideClick, true, "Pi.authenticate must be invoked in the click task before an await");
  assert.equal(app.elements.get("identityState").textContent, "Pi identity connected · @mainnet-pioneer");
  assert.equal(app.elements.get("checkStatusButton").disabled, false);
  assert.equal(app.requests.length, 1);
  assert.match(app.requests[0].url, /\/api\/identity\/login$/);
  assert.equal(app.requests[0].options.headers.Authorization, "Bearer pi-access-token-test");
});

test("shows an actionable error when Pi authentication is cancelled or rejected", async () => {
  const pi = makePi({
    authenticate: () => Promise.reject(new Error("Pi sign-in was cancelled by the user."))
  });
  const app = boot({ pi });
  await flush();

  const button = app.elements.get("connectPiButton");
  await button.dispatch("click");

  assert.equal(app.elements.get("identityState").textContent, "Pi identity not connected");
  assert.match(app.elements.get("applicationStatus").textContent, /cancelled by the user/i);
  assert.equal(button.disabled, false);
});

test("can retry loading the Pi SDK and asks for a second tap before authentication", async () => {
  let authenticateCount = 0;
  const pi = makePi({ authenticate: () => {
    authenticateCount += 1;
    return Promise.resolve({ accessToken: "token", user: { username: "pioneer" } });
  } });
  const app = boot({
    pi: undefined,
    onAppendScript(script, window) {
      window.Pi = pi;
      script.onload();
    }
  });
  await flush();

  const button = app.elements.get("connectPiButton");
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "Retry Pi SDK");
  assert.match(app.elements.get("applicationStatus").textContent, /Pi SDK did not load/i);

  await button.dispatch("click");
  assert.equal(authenticateCount, 0, "retrying script load must not authenticate without a fresh user tap");
  assert.equal(button.textContent, "Connect Pi");
  assert.match(app.elements.get("applicationStatus").textContent, /Tap Connect Pi again/i);
});

test("rejects an identity response that is not Mainnet", async () => {
  const pi = makePi();
  const app = boot({
    pi,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, network: "testnet", pi_uid: "not-mainnet" })
    })
  });
  await flush();

  await app.elements.get("connectPiButton").dispatch("click");
  assert.equal(app.elements.get("identityState").textContent, "Pi identity not connected");
  assert.match(app.elements.get("applicationStatus").textContent, /Mainnet/i);
});


test("HTML loads the Pi SDK before the versioned controller and keeps Contribution areas collapsed", () => {
  const sdkIndex = HTML.indexOf('src="https://sdk.minepi.com/pi-sdk.js" defer');
  const controllerIndex = HTML.indexOf('src="assets/contributor-apply.js?v=20261203-pi-auth-init" defer');
  assert.ok(sdkIndex >= 0 && controllerIndex > sdkIndex, "deferred Pi SDK must load before the controller");
  assert.match(HTML, /<button id="connectPiButton" class="button button-quiet" type="button" disabled>Preparing Pi…<\/button>/);
  assert.match(HTML, /<details id="contributionAreas" class="field field-wide areas-field">/);
  assert.equal((HTML.match(/name="areas" value=/g) || []).length, 10);
  assert.match(SOURCE, /areas\.length < 1 \|\| areas\.length > 5/);
});
