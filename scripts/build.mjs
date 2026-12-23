import { execSync } from "node:child_process";

execSync("next build", { stdio: "inherit" });
