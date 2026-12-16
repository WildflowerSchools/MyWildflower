/** A message for a failed save in the workflow editor: the server's own words when it gave any. */
export function apiErrorMessage(error, fallback = "That change was not saved.") {
  const data = error?.response?.data;
  const said = data?.error || data?.message || (Array.isArray(data?.errors) ? data.errors.join(", ") : null);
  if (said) return `${fallback} ${said}`;
  if (error?.response) return `${fallback} (The server answered ${error.response.status}.)`;
  return `${fallback} Check your connection and try again.`;
}
