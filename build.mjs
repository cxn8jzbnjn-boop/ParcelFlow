import { build } from "esbuild";
import fs from "node:fs";
await build({
  entryPoints: ["app.tsx"],
  outfile: "dist/app.js",
  bundle: true,
  minify: true,
  legalComments: "linked",
});
fs.copyFileSync("style.css", "dist/style.css");
fs.writeFileSync(
  "dist/index.html",
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ParcelFlow · Brisbane</title><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/app.js"></script></html>',
);
