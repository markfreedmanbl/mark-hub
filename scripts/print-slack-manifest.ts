/** Prints the Slack app manifest (YAML). Also embedded in docs/SETUP.md. */
import { slackManifestYaml } from "../src/slack/manifest";

console.log(slackManifestYaml(process.env.APP_URL ?? "https://YOUR-DEPLOYMENT.vercel.app"));
