const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const storage = values => ({ getItem: key => JSON.stringify(values[key] ?? null) });

test("legacy calculator links redirect to their sections on the account dashboard", () => {
  const root = fs.readFileSync("index.html", "utf8");
  assert.doesNotMatch(root, /http-equiv="refresh"|class="stat-nav"/);
  assert.match(root, /id="metric-inputs"[\s\S]+id="metric-results"/);
  for (const [page, anchor] of [["hatches", "hatches"], ["bubble", "bubble"], ["rebirth", "rebirth"], ["restock", "shop-restock"]]) {
    const html = fs.readFileSync(page + "/index.html", "utf8");
    assert.ok(html.includes('url=../#' + anchor));
    assert.match(html, /location.search \+ \(location.hash \|\|/);
    assert.doesNotMatch(html, /og:image|twitter:image|summary_large_image/);
  }
});

test("migration combines named accounts and preserves independent goal and interval inputs", async () => {
  const { loadProfiles } = await import("./profile-state.mjs");
  const snapshot = "2026-11-29T12:15:00.000Z";
  const sample = storage({
    "hatches-calculator:v1": {
      accountCount: 2, calculatorMode: "interval",
      accounts: { main: { name: "Main" }, alt: { name: "Alt" } },
      modes: {
        goal: { snapshot, accounts: { main: { current: "1M", target: "2M", rebirths: "22K", minutes: "10" } } },
        interval: { snapshot, durationMode: "until", end: "2026-11-29T15:15:00.000Z", accounts: { main: { current: "1.5M", rebirths: "24K", minutes: "10" } } },
      },
    },
    "bubble-calculator:v1": {
      accountCount: 2,
      accounts: { main: { name: "Alt", current: "300B" }, alt: { name: "Main", current: "1T", rebirths: "650B" } },
    },
    "rebirth-calculator:v1": {
      accountCount: 1,
      accounts: { main: { name: "Different account", current: "1000" }, alt: { name: "Account 2", current: "9000" }, alt2: { name: "Account 3" } },
    },
    "restock-calculator:v1": { mode: "time", selectedStart: snapshot, hours: "1" },
  });
  const result = loadProfiles(sample);
  assert.deepEqual(result.profiles.map(profile => profile.name), ["Main", "Alt", "Different account"]);
  const [main, alt, other] = result.profiles;
  assert.equal(result.activeId, main.id);
  assert.equal(main.stats.hatches.option, "until");
  assert.equal(main.stats.hatches.goal.target, "2M");
  assert.equal(main.stats.hatches.interval.amount, "24K");
  assert.equal(main.stats.hatches.interval.snapshot, snapshot);
  assert.equal(main.stats.bubble.goal.amount, "650B");
  assert.equal(alt.stats.bubble.goal.current, "300B");
  assert.equal(alt.stats.rebirth.goal.current, "9000");
  assert.equal(other.stats.rebirth.goal.current, "1000");
  assert.equal(main.restock.selectedStart, snapshot);
  assert.deepEqual(alt.restock, {});
});

test("an intentionally empty saved account list is not repopulated from old state", async () => {
  const { loadProfiles, profileStorageKey, addProfile } = await import("./profile-state.mjs");
  const saved = { nextId: 7, activeId: null, profiles: [] };
  const state = loadProfiles(storage({ [profileStorageKey]: saved, "restock-calculator:v1": { days: "1" } }));
  assert.deepEqual(state, saved);
  assert.equal(addProfile(state, "New alt").id, 7);
  assert.equal(state.activeId, 7);
  assert.deepEqual(state.profiles[0].restock, {});
});

test("re-adding an archived name after reload restores all stats and its restock", async () => {
  const { loadProfiles, profileStorageKey, addProfile, archiveProfile } = await import("./profile-state.mjs");
  const state = { activeId: null, nextId: 1, profiles: [] };
  const profile = addProfile(state, "0Szysza");
  profile.stats = { bubble: { option: "duration", interval: { amount: "650B", minutes: "10" } } };
  profile.restock = { minutes: "30", cycle: { hours: "2" } };
  profile.darkMarketRestock = { minutes: "15", cycle: { hours: "1" } };
  profile.hiddenMetrics = ["rebirth"];
  assert.equal(archiveProfile(state, profile), true);
  assert.equal(archiveProfile(state, profile), false);
  assert.equal(state.profiles.length, 0);
  assert.equal(state.activeId, null);
  const reloaded = loadProfiles(storage({ [profileStorageKey]: state }));
  const restored = addProfile(reloaded, "0szysza");
  assert.equal(restored.id, profile.id);
  assert.deepEqual(restored.stats, profile.stats);
  assert.deepEqual(restored.restock, profile.restock);
  assert.deepEqual(restored.darkMarketRestock, profile.darkMarketRestock);
  assert.deepEqual(restored.hiddenMetrics, ["rebirth"]);
  assert.equal(reloaded.activeId, profile.id);
  assert.equal(reloaded.archivedProfiles.length, 0);
});

test("previous global calculator visibility becomes an independent setting for each account", async () => {
  const { loadProfiles, profileStorageKey, addProfile } = await import("./profile-state.mjs");
  const previous = {
    nextId: 4, activeId: 1, hiddenMetrics: ["rebirth"],
    profiles: [{ id: 1, name: "Main" }, { id: 2, name: "Alt" }],
    archivedProfiles: [{ id: 3, name: "Archived", hiddenMetrics: ["hatches"] }],
  };
  const loaded = loadProfiles(storage({ [profileStorageKey]: previous }));
  loaded.profiles[0].hiddenMetrics.push("bubble");
  assert.deepEqual(loaded.profiles[1].hiddenMetrics, ["rebirth"]);
  assert.deepEqual(loaded.archivedProfiles[0].hiddenMetrics, ["hatches"]);
  assert.equal(loaded.hiddenMetrics, undefined);
  assert.equal(addProfile(loaded, "New alt").hiddenMetrics, undefined);
});

test("sorting keeps addition order for ties and lists missing data last in both directions", async () => {
  const { orderAccounts } = await import("./profile-state.mjs");
  const sample = [
    { name: "No stats", sortValues: {} },
    { name: "First", sortValues: { bubble: { value: 10, group: 0 }, restock: { value: 200, group: 0 } } },
    { name: "Same pace", sortValues: { bubble: { value: 10, group: 0 } } },
    { name: "Total only", sortValues: { bubble: { value: 500, group: 1 } } },
    { name: "Higher pace", sortValues: { bubble: { value: 20, group: 0 }, restock: { value: 100, group: 0 } } },
  ];
  const names = sort => orderAccounts(sample, sort).map(account => account.name);
  assert.deepEqual(names("bubble:desc"), ["Higher pace", "First", "Same pace", "Total only", "No stats"]);
  assert.deepEqual(names("bubble:asc"), ["First", "Same pace", "Higher pace", "Total only", "No stats"]);
  assert.deepEqual(names("restock:asc"), ["Higher pace", "First", "No stats", "Same pace", "Total only"]);
  assert.deepEqual(names("restock:desc"), ["First", "Higher pace", "No stats", "Same pace", "Total only"]);
  assert.deepEqual(names("default"), ["No stats", "First", "Same pace", "Total only", "Higher pace"]);
});

test("the avatar image survives reload without another request to Roblox", async t => {
  const images = new Map();
  const originalCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: { open: async () => ({
      match: async key => images.get(key)?.clone(),
      put: async (key, response) => { images.set(key, response.clone()); },
    }) },
  });
  t.after(() => {
    if (originalCaches) Object.defineProperty(globalThis, "caches", originalCaches);
    else delete globalThis.caches;
  });

  const fetchBlob = globalThis.fetch;
  const imageUrl = "https://tr.rbxcdn.com/avatar.png";
  const image = Uint8Array.of(137, 80, 78, 71);
  const requests = t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("/v1/usernames/users")) return Response.json({ data: [{ id: 45, name: "0Szysza" }] });
    if (url.includes("/v1/users/avatar-headshot")) return Response.json({ data: [{ targetId: 45, state: "Completed", imageUrl }] });
    assert.equal(url, imageUrl);
    return new Response(image, { headers: { "Content-Type": "image/png" } });
  });

  const first = await import("./roblox-avatar.mjs?first");
  const before = await first.getRobloxAvatar("0Szysza");
  t.after(() => URL.revokeObjectURL(before));
  assert.match(before, /^blob:/);
  assert.equal(requests.mock.callCount(), 3);

  const reloaded = await import("./roblox-avatar.mjs?reloaded");
  const after = await reloaded.getRobloxAvatar("0szysza");
  t.after(() => URL.revokeObjectURL(after));
  assert.match(after, /^blob:/);
  assert.equal(requests.mock.callCount(), 3);
  assert.deepEqual(new Uint8Array(await (await fetchBlob(after)).arrayBuffer()), image);
});
