const avatarRequests = new Map();
const avatarCacheName = "stat-roblox-avatars-v1";
const corsProxy = "https://proxy.cors.dev/";

async function getResponse(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error(`Roblox request failed: ${response.status}`);
  return response;
}

const getJson = async (url, options) => (await getResponse(url, options)).json();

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

async function getImageBlob(url) {
  const image = await (await getResponse(url)).blob();
  if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(image.type) || image.size === 0 || image.size > 512 * 1024) {
    throw new Error("Invalid avatar image");
  }
  return image;
}

async function openAvatarCache() {
  try {
    return await globalThis.caches?.open(avatarCacheName);
  } catch {
    return undefined;
  }
}

async function loadAvatar(username) {
  const cache = await openAvatarCache();
  const key = new URL(`./avatar-cache/${username}`, import.meta.url).href;
  let saved;
  try {
    const response = await cache?.match(key);
    if (response) saved = await response.blob();
  } catch {
    // Continue with the live lookup if cached storage is inaccessible.
  }
  if (saved?.size) return URL.createObjectURL(saved);

  const url = await lookupAvatar(username);
  if (!url) return null;
  const image = await getImageBlob(url)
    .catch(() => getImageBlob(proxiedAvatarImage(url)))
    .catch(() => null);
  if (!image) return url;

  try {
    await cache?.put(key, new Response(image));
  } catch {
    // The image can still be displayed if it cannot be saved.
  }
  return URL.createObjectURL(image);
}

export function getRobloxAvatar(name) {
  const username = name.replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,20}$/.test(username)) return Promise.resolve(null);
  const now = Date.now();
  const cached = avatarRequests.get(username);
  if (cached?.expires > now) return cached.result;

  const entry = { expires: Infinity };
  entry.result = loadAvatar(username).then(url => {
    if (!url || !url.startsWith("blob:")) entry.expires = Date.now() + 60 * 1000;
    return url;
  }).catch(() => {
    entry.expires = Date.now() + 15 * 1000;
    return null;
  });
  avatarRequests.set(username, entry);
  return entry.result;
}
