// The model the server's agent runs (GET /api/agent), as its vendor names
// it: «Claude Sonnet 5.5», «GPT-5»; other names (a gateway's) as they are.
export function modelName(model: string | undefined): string {
  if (!model) return "";
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(model);
  if (claude) {
    const [, family = "", major, minor] = claude;
    const name = family.charAt(0).toUpperCase() + family.slice(1);
    return `Claude ${name} ${major}${minor ? `.${minor}` : ""}`;
  }
  const gpt = /^gpt-([^-]+)((?:-[a-z]+)*)$/.exec(model);
  if (gpt) {
    const [, version, rest = ""] = gpt;
    return `GPT-${version}${rest.replaceAll("-", " ")}`;
  }
  return model;
}
