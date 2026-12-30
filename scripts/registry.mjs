// The files of this registry.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const read = (dir, name) => {
  try {
    return JSON.parse(readFileSync(join(dir, name), "utf8"));
  } catch (error) {
    throw new Error(`${name} can't be read: ${error.message}`);
  }
};

export const load = (dir) => ({
  list: read(dir, "community-plugins.json"),
  reviews: read(dir, "reviewed-releases.json"),
  delisted: read(dir, "delisted-plugins.json"),
});

export const saveReviews = (dir, reviews) =>
  writeFileSync(join(dir, "reviewed-releases.json"), `${JSON.stringify(reviews, null, 2)}\n`);

// Text from a submission is printed in a log that GitHub reads commands from.
export const say = (text) =>
  console.log(String(text).replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replaceAll("::", ": :"));
