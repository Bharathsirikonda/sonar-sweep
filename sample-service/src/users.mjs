const MAX_NAME = 40;

export function displayName(user) {
  return user.name.slice(0, MAX_NAME).trim();
}

// TODO: avatar fallback
export function initials(user) {
  var parts = user.name.split(" ");
  return parts.map((p) => p[0]).join("").toUpperCase();
}
