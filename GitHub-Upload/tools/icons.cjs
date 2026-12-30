const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const dir = path.join(__dirname, "../PangWen/icons");
fs.mkdirSync(dir, {recursive: true});
Promise.all([16, 32, 48, 128].map(size =>
  sharp(path.join(__dirname, "icon.svg"), {density: 288})
    .resize(size, size).png().toFile(path.join(dir, size + ".png"))
)).catch(e => { console.error(e); process.exitCode = 1; });
