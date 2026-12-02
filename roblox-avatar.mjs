const avatarRequests = new Map();
const cacheDuration = 10 * 60 * 1000;

async function getJson(url) {
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Roblox lookup failed: ${response.status}`);
  return response.json();
}

async function lookupAvatar(username) {
  const search = new URL("https://users.roproxy.com/v1/users/search");
  search.search = new URLSearchParams({ keyword: username, limit: "10" });
  const users = await getJson(search);
  const match = users.data?.find(user => user.name?.toLowerCase() === username);
  if (!Number.isSafeInteger(match?.id) || match.id <= 0) return null;

  const thumbnails = new URL("https://thumbnails.roproxy.com/v1/users/avatar-headshot");
  thumbnails.search = new URLSearchParams({
    userIds: String(match.id), size: "150x150", format: "Png", isCircular: "false",
  });
  const result = await getJson(thumbnails);
  const thumbnail = result.data?.find(item => item.targetId === match.id && item.state === "Completed");
  if (!thumbnail?.imageUrl) return null;
  const image = new URL(thumbnail.imageUrl);
  return image.protocol === "https:" && image.hostname.endsWith(".rbxcdn.com") ? image.href : null;
}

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
