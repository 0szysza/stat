const avatarRequests = new Map();
const cacheDuration = 10 * 60 * 1000;
const corsProxy = "https://proxy.cors.dev/";

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error(`Roblox lookup failed: ${response.status}`);
  return response.json();
}

function getPublicRobloxJson(service, path, query) {
  const suffix = `${path}?${new URLSearchParams(query)}`;
  return getJson(`https://${service}.roproxy.com${suffix}`)
    .catch(() => getJson(`${corsProxy}https://${service}.roblox.com${suffix}`));
}

async function lookupAvatar(username) {
  const users = await getJson("https://users.roproxy.com/v1/usernames/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  }).catch(() => getPublicRobloxJson("users", "/v1/users/search", { keyword: username, limit: "10" }));
  const match = users.data?.find(user => user.name?.toLowerCase() === username);
  if (!Number.isSafeInteger(match?.id) || match.id <= 0) return null;

  const result = await getPublicRobloxJson("thumbnails", "/v1/users/avatar-headshot", {
    userIds: String(match.id), size: "150x150", format: "Png", isCircular: "false",
  });
  const thumbnail = result.data?.find(item => item.targetId === match.id && item.state === "Completed");
  if (!thumbnail?.imageUrl) return null;
  const image = new URL(thumbnail.imageUrl);
  return image.protocol === "https:" && image.hostname.endsWith(".rbxcdn.com") ? image.href : null;
}

export const proxiedAvatarImage = url => `${corsProxy}${url}`;

export function getRobloxAvatar(name) {
  const username = name.replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,20}$/.test(username)) return Promise.resolve(null);
  const now = Date.now();
  const cached = avatarRequests.get(username);
  if (cached?.expires > now) return cached.result;

  const entry = { expires: now + cacheDuration };
  entry.result = lookupAvatar(username).then(url => {
    if (!url) entry.expires = Date.now() + 60 * 1000;
    return url;
  }).catch(() => {
    entry.expires = Date.now() + 15 * 1000;
    return null;
  });
  avatarRequests.set(username, entry);
  return entry.result;
}
