import { stdin, stdout } from "node:process";
import { createPasswordHash } from "../src/auth/single-user-password-auth.js";

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(new Error("Run this command in an interactive terminal."));
      return;
    }
    stdout.write(prompt);
    let value = "";
    const finish = result => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      stdout.write("\n");
      resolve(result);
    };
    const onData = chunk => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          stdout.write("\n");
          reject(new Error("Canceled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " " && character <= "~") {
          value += character;
        }
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
  });
}

try {
  const first = await readHidden("New 8-character password (input hidden): ");
  const second = await readHidden("Repeat password: ");
  if (first !== second) throw new Error("Passwords do not match.");
  const hash = await createPasswordHash(first);
  stdout.write("\nCopy this hash into the Render secret MCP_LOGIN_PASSWORD_HASH (not the password):\n");
  stdout.write(`MCP_LOGIN_PASSWORD_HASH=${hash}\n`);
} catch (error) {
  stdout.write(`Password hash was not created: ${error.message}\n`);
  process.exitCode = 1;
}
