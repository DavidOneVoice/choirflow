import test from "node:test";
import assert from "node:assert/strict";
import { rows, serialize, makeCues } from "../src/Components/lineup/cues.js";

test("older lineups and transitions", () => {
  const items = makeCues({ worship: ["A", "B", "C", "D"], praise: ["E", "F"] });
  assert.deepEqual(
    items.map((x) => x.name),
    ["A", "B", "C", "D", "Praise", "E", "F", "End of lineup"],
  );
  assert.ok(items[4].heading);
  assert.ok(items.at(-1).end);
  assert.equal(makeCues({ praise: ["E"] })[0].name, "E");
  assert.deepEqual(makeCues({ worship: [" "] }), []);
});

test("duplicate names, reorder, rename, draft restore and removal", () => {
  const songs = rows(["A", "A"], ["one", "two"]);
  songs.reverse();
  songs[0].name = "B";
  const draft = serialize(songs, [], true);
  const copy = rows(draft.worshipList, draft.songAudio.worship);
  assert.equal(makeCues(serialize(copy, []))[0].url, "two");
  copy.shift();
  const saved = serialize(copy, rows(["C"]));
  assert.deepEqual(saved.worship, ["A"]);
  assert.deepEqual(saved.songAudio.worship, ["one"]);
  assert.equal(makeCues(saved)[2].url, "");
});
