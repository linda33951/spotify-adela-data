
import { chromium } from "playwright";
import path from "node:path";

const ARTIST_ID = "2qanRMyA5bNuTvz1dK45OP";
const ARTIST_URL = `https://open.spotify.com/artist/${ARTIST_ID}`;

async function main() {
  console.log("==================================");
  console.log("ADÉLA AUDIENCE INSPECTOR");
  console.log("==================================\n");

  const browser = await chromium.launch({
    headless: false
  });

  try {
    const context = await browser.newContext({
      storageState: path.resolve("auth/spotify-state.json")
    });

    const page = await context.newPage();

    const operations = new Set<string>();
    let matchingResponses = 0;

    page.on("request", request => {
  if (request.method() !== "POST") return;

  try {
    const body = JSON.parse(request.postData() || "{}");

    if (body.operationName === "queryArtistOverview") {
      console.log("\n==================================");
      console.log("ARTIST OVERVIEW REQUEST");
      console.log("==================================");
      console.log(JSON.stringify(body, null, 2));
      console.log("==================================\n");
    }
  } catch {
    // Ignore non-JSON requests.
  }
});

    page.on("response", async response => {
      if (response.request().method() !== "POST") return;

      try {
        const body = await response.text();
        let parsed: any;

try {
  parsed = JSON.parse(body);
} catch {
  return;
}

function findStats(
  value: any,
  currentPath = "root"
): { path: string; value: any } | null {
  if (!value || typeof value !== "object") return null;

  if (
    typeof value.monthlyListeners === "number" &&
    typeof value.followers === "number"
  ) {
    return {
      path: currentPath,
      value
    };
  }

  for (const [key, child] of Object.entries(value)) {
    const result = findStats(child, `${currentPath}.${key}`);

    if (result) return result;
  }

  return null;
}

const result = findStats(parsed);

if (result) {
  console.log("\nFOUND EXACT STATS LOCATION:");
  console.log("Path:", result.path);
  console.log(JSON.stringify(result.value, null, 2));
}

        const terms = [
          "monthlyListeners",
          "monthlylisteners",
          "followers",
          "followerCount"
        ];

        const matches = terms.filter(term =>
          body.toLowerCase().includes(term.toLowerCase())
        );

        if (matches.length === 0) return;

        matchingResponses++;

        console.log("\n==================================");
        console.log("AUDIENCE DATA FOUND!");
        console.log("Matching fields:", matches.join(", "));
        console.log("URL:", response.url());

        try {
          const requestBody = JSON.parse(
            response.request().postData() || "{}"
          );
          console.log("Operation:", requestBody.operationName);
        } catch {}

        for (const term of matches) {
          const index = body.toLowerCase().indexOf(term.toLowerCase());
          console.log(
            `\n${term} context:\n`,
            body.slice(
              Math.max(0, index - 300),
              Math.min(body.length, index + 700)
            )
          );
        }

        console.log("==================================\n");
      } catch {
        // Ignore responses that cannot be read.
      }
    });

    console.log("Opening ADÉLA's Spotify artist page...\n");

    await page.goto(ARTIST_URL, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });

    await page.waitForTimeout(15000);

    console.log("\n==================================");
    console.log("INSPECTION COMPLETE");
    console.log("==================================");
    console.log("GraphQL operations:", [...operations]);
    console.log("Responses containing audience fields:", matchingResponses);

    if (matchingResponses === 0) {
      console.log(
        "No audience fields detected. Check the browser page and session."
      );
    }

    console.log("\nPress Ctrl+C after reviewing the results.");
    await page.waitForTimeout(120000);

  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error("\nINSPECTION FAILED:");
  console.error(error);
  process.exitCode = 1;
});
