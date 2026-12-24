/** "upgrade_six_geese" as "Six Geese"; a real name stays as it is. */
export function readableName(name: string): string {
  if (!/^upgrade_\w+$/.test(name)) return name;
  return name
    .slice("upgrade_".length)
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
