const fs = require("node:fs");
const name = process.argv[2];
console.log(name + " ran");
if (fs.existsSync("fail-" + name)) {
  for (let i = 0; i < 100; i++) console.log("line " + i);
  process.exit(1);
}
