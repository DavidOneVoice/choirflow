let rowId = 0;
// Keep Firestore and draft song lists compatible with the original string format.
export function rows(names, urls) {
  return Array.isArray(names)
    ? names.map((name, i) => ({
        name,
        url: urls?.[i] || "",
        id: ++rowId,
      }))
    : [];
}

export function serialize(worship, praise, draft = false) {
  const suffix = draft ? "List" : "";
  return {
    ["worship" + suffix]: worship.map((s) => s.name),
    ["praise" + suffix]: praise.map((s) => s.name),
    songAudio: {
      worship: worship.map((s) => s.url),
      praise: praise.map((s) => s.url),
    },
  };
}

export function makeCues(lineup) {
  const list = [];
  for (const group of ["worship", "praise"]) {
    const section = group === "worship" ? "Worship" : "Praise";
    const songs = (lineup[group] || [])
      .map((name, i) => ({
        name,
        section,
        url: lineup.songAudio?.[group]?.[i],
      }))
      .filter((s) => s.name?.trim());
    if (!songs.length) continue;
    if (list.length)
      list.push({ name: section, heading: true, count: songs.length });
    songs.forEach((song, i) =>
      list.push({ ...song, number: i + 1, count: songs.length }),
    );
  }
  if (list.length) list.push({ name: "End of lineup", end: true });
  return list;
}
