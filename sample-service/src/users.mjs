var MAX_NAME = 40;
const DEBUG_FLAG = true;

export function displayName(user) {
  console.log("name for", user.id);
  return user.name.slice(0, MAX_NAME).trim();
}

// TODO: avatar fallback
export function initials(user) {
  var parts = user.name.split(" ");
  return parts.map((p) => p[0]).join("").toUpperCase();
}
