
import fs from "node:fs";

const file = "data/argentina-chart-test.json";

if (!fs.existsSync(file)) {
  throw new Error(`File not found: ${file}`);
}

const data = JSON.parse(fs.readFileSync(file, "utf8"));

function inspect(value: any, path = "root", depth = 0): void {
  if (depth > 3 || value === null || typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    console.log(`\n${path}: Array (${value.length} items)`);

    if (value.length > 0) {
      inspect(value[0], `${path}[0]`, depth + 1);
    }

    return;
  }

  console.log(`\n${path}: Object`);

  for (const [key, child] of Object.entries(value)) {
    if (Array.isArray(child)) {
      console.log(`  ${key}: Array (${child.length} items)`);
      if (child.length > 0) {
        inspect(child[0], `${path}.${key}[0]`, depth + 1);
      }
    } else if (child !== null && typeof child === "object") {
      console.log(`  ${key}: Object`);
      inspect(child, `${path}.${key}`, depth + 1);
    } else {
      const preview = String(child).slice(0, 100);
      console.log(`  ${key}: ${preview}`);
    }
  }
}

inspect(data);
