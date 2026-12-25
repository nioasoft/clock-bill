/** Registration is closed by default, on every path that can create a user. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { signupsOpen } from "../../lib/signups";

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf8");
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

delete process.env.SIGNUPS_OPEN;
assert(!signupsOpen(), "a missing setting must mean closed");
for (const value of ["", "false", "0", "1", "TRUE", "yes", " true"]) {
  assert(!signupsOpen(value), `"${value}" must mean closed`);
}
assert(signupsOpen("true"), "only the exact value opens registration");

const auth = read("lib", "auth", "better-auth.ts");
const emailBlock = auth.slice(auth.indexOf("emailAndPassword: {"), auth.indexOf("emailVerification: {"));
const googleBlock = auth.slice(auth.indexOf("google: {"), auth.indexOf("account: {\n    // Encrypt"));
const userHooks = auth.slice(auth.indexOf("databaseHooks: {"));
assert(emailBlock.includes("disableSignUp: !signupsOpen()"), "email sign-up must be closed on the server");
assert(googleBlock.includes("disableSignUp: !signupsOpen()"), "Google must not create accounts while closed");
assert(
  /create: \{\s*before: async/.test(userHooks) && userHooks.includes("if (!signupsOpen())"),
  "no other path may insert a user while closed"
);
assert(
  read("app", "[locale]", "register", "page.tsx").includes("signupsOpen()"),
  "the register page must not show a form that always fails"
);
console.log("✅ signups-closed: closed by default on email, Google and direct inserts");
